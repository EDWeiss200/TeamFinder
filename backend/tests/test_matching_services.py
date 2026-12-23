# Файл: backend/tests/test_matching_services.py
"""Модульные тесты для MatchingServices (SPEC 5.3)."""

import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest

from models.enums import EventStatus, ParticipantSpecialization
from services.matching_services import MatchingServices
from tests.conftest import (
    FakeUnitOfWork,
    make_event,
    make_registration,
    make_team,
    make_user,
)
from utils.exceptions import EntityNotFoundError, InvalidStateError


def _solo(
    event,
    specialization_values,
    registered_at,
    *,
    skills=None,
    registration_id=None,
):
    """Создать одиночку с заданными специализациями и временем регистрации."""
    user = make_user(
        specializations=list(specialization_values),
        skills=skills if skills is not None else [],
    )
    overrides = {"registered_at": registered_at}
    if registration_id is not None:
        overrides["id"] = registration_id
    return make_registration(user, event, **overrides)


def _capture_created_teams(fake_uow: FakeUnitOfWork):
    """Настроить teams.add_one так, чтобы вернуть объект с UUID и сохранить payload."""
    payloads = []
    created_ids = []

    async def fake_add_one(payload):
        payloads.append(payload)
        team_id = uuid.uuid4()
        created_ids.append(team_id)
        return SimpleNamespace(id=team_id, name=payload["name"])

    fake_uow.teams.add_one.side_effect = fake_add_one
    return payloads, created_ids


async def test_auto_match_greedy_ranks_by_intersection_and_closes_one_role(
    fake_uow: FakeUnitOfWork,
):
    """Этап 1 жадно выбирает кандидата с максимальным W и закрывает одну роль за раз."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=2, max_team_size=3)

    captain = make_user(specializations=[ParticipantSpecialization.BACKEND.value])
    team = make_team(
        event,
        captain,
        max_members=3,
        needed_roles=["backend", "design"],
        created_at=now - timedelta(days=1),
    )
    team.members = [
        make_registration(
            captain,
            event,
            team_id=team.id,
            joined_team_at=now - timedelta(hours=1),
        )
    ]

    frontend_solo = _solo(event, ["frontend"], now - timedelta(minutes=4))
    backend_solo = _solo(event, ["backend"], now - timedelta(minutes=3))
    design_solo = _solo(event, ["design"], now - timedelta(minutes=2))
    backend_design_solo = _solo(
        event,
        ["backend", "design"],
        now - timedelta(minutes=1),
    )

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = [
        frontend_solo,
        backend_solo,
        design_solo,
        backend_design_solo,
    ]
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = [team]
    fake_uow.teams.get_by_event_id.return_value = []
    payloads, created_ids = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 2,
        "new_teams_created": 1,
        "unmatched_solos_count": 0,
    }
    assert team.needed_roles == []
    needed_roles_updates = [
        call.args[1]["needed_roles"] for call in fake_uow.teams.update.await_args_list
    ]
    assert needed_roles_updates == [["design"], []]

    registration_updates = {
        call.args[0]: call.args[1]
        for call in fake_uow.registrations.update.await_args_list
    }
    assert registration_updates[backend_design_solo.id]["team_id"] == team.id
    assert registration_updates[design_solo.id]["team_id"] == team.id
    assert registration_updates[backend_solo.id]["team_id"] == created_ids[0]
    assert registration_updates[frontend_solo.id]["team_id"] == created_ids[0]

    assert len(payloads) == 1
    assert payloads[0]["name"] == "AutoTeam #1"
    assert payloads[0]["captain_id"] == frontend_solo.user_id
    assert payloads[0]["max_members"] == event.max_team_size
    assert fake_uow.committed is True


async def test_auto_match_stage_one_ignores_zero_intersection_and_skills(
    fake_uow: FakeUnitOfWork,
):
    """Этап 1 не добавляет в команду одиночек с W=0 даже при совпадении skills."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=3, max_team_size=5)

    captain = make_user()
    team = make_team(
        event,
        captain,
        max_members=5,
        needed_roles=["backend"],
        created_at=now - timedelta(days=1),
    )
    team.members = [make_registration(captain, event, team_id=team.id)]

    solos = [
        _solo(
            event,
            ["frontend"],
            now - timedelta(minutes=3 - index),
            skills=["backend", "Python"],
        )
        for index in range(3)
    ]

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = solos
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = [team]
    fake_uow.teams.get_by_event_id.return_value = []
    payloads, created_ids = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 1,
        "unmatched_solos_count": 0,
    }
    assert team.needed_roles == ["backend"]
    assert fake_uow.teams.update.await_count == 0
    assert len(payloads) == 1
    assigned_team_ids = [
        call.args[1]["team_id"]
        for call in fake_uow.registrations.update.await_args_list
    ]
    assert assigned_team_ids == [created_ids[0]] * 3
    assert fake_uow.committed is True


async def test_auto_match_round_robin_balances_buckets_and_sets_captains(
    fake_uow: FakeUnitOfWork,
):
    """Этап 2 Round-Robin набирает по одному участнику из корзин и выбирает капитана по registered_at."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=2, max_team_size=4)

    backend_1 = _solo(event, ["backend"], now - timedelta(minutes=6))
    frontend_1 = _solo(event, ["frontend"], now - timedelta(minutes=5))
    design_1 = _solo(event, ["design"], now - timedelta(minutes=4))
    backend_2 = _solo(event, ["backend"], now - timedelta(minutes=3))
    frontend_2 = _solo(event, ["frontend"], now - timedelta(minutes=2))
    design_2 = _solo(event, ["design"], now - timedelta(minutes=1))

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = [
        frontend_2,
        backend_1,
        design_2,
        backend_2,
        frontend_1,
        design_1,
    ]
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = []
    payloads, created_ids = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 2,
        "unmatched_solos_count": 0,
    }
    assert [payload["name"] for payload in payloads] == [
        "AutoTeam #1",
        "AutoTeam #2",
    ]
    assert payloads[0]["captain_id"] == backend_1.user_id
    assert payloads[1]["captain_id"] == backend_2.user_id

    assigned_team = {
        call.args[0]: call.args[1]["team_id"]
        for call in fake_uow.registrations.update.await_args_list
    }
    assert assigned_team[backend_1.id] == created_ids[0]
    assert assigned_team[frontend_1.id] == created_ids[0]
    assert assigned_team[design_1.id] == created_ids[0]
    assert assigned_team[backend_2.id] == created_ids[1]
    assert assigned_team[frontend_2.id] == created_ids[1]
    assert assigned_team[design_2.id] == created_ids[1]
    assert fake_uow.committed is True


async def test_auto_match_uses_general_bucket_for_empty_specializations(
    fake_uow: FakeUnitOfWork,
):
    """Одиночка без специализаций попадает в корзину general и не ломает Round-Robin."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=2, max_team_size=4)

    backend_solo = _solo(event, ["backend"], now - timedelta(minutes=2))
    general_solo = _solo(event, [], now - timedelta(minutes=1))

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = [
        general_solo,
        backend_solo,
    ]
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = []
    payloads, created_ids = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 1,
        "unmatched_solos_count": 0,
    }
    assert payloads[0]["captain_id"] == backend_solo.user_id
    assigned_team = {
        call.args[0]: call.args[1]["team_id"]
        for call in fake_uow.registrations.update.await_args_list
    }
    assert assigned_team[backend_solo.id] == created_ids[0]
    assert assigned_team[general_solo.id] == created_ids[0]


async def test_auto_match_leftover_distributes_to_incomplete_team_even_with_w_zero(
    fake_uow: FakeUnitOfWork,
):
    """Остаток меньше min_team_size заполняет неполную allow_auto_match-команду даже при W=0."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=3, max_team_size=5)

    captain = make_user()
    team = make_team(
        event,
        captain,
        max_members=5,
        needed_roles=["backend"],
        allow_auto_match=True,
        created_at=now - timedelta(days=1),
    )
    team.members = [make_registration(captain, event, team_id=team.id)]
    solo = _solo(event, ["frontend"], now - timedelta(minutes=1))

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = [solo]
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = [team]
    fake_uow.teams.get_by_event_id.return_value = []
    payloads, _ = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 1,
        "new_teams_created": 0,
        "unmatched_solos_count": 0,
    }
    assert solo.team_id == team.id
    assert solo in team.members
    fake_uow.registrations.update.assert_awaited_once()
    assert payloads == []
    assert fake_uow.committed is True


async def test_auto_match_ignores_team_with_allow_auto_match_disabled(
    fake_uow: FakeUnitOfWork,
):
    """Команда с allow_auto_match=False не получает даже неделимый остаток."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=3, max_team_size=5)

    captain = make_user()
    team = make_team(
        event,
        captain,
        max_members=5,
        allow_auto_match=False,
        created_at=now - timedelta(days=1),
    )
    team.members = [make_registration(captain, event, team_id=team.id)]
    solo = _solo(event, ["frontend"], now - timedelta(minutes=1))

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = [solo]
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = [team]
    fake_uow.teams.get_by_event_id.return_value = []

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 0,
        "unmatched_solos_count": 1,
    }
    fake_uow.registrations.update.assert_not_awaited()
    fake_uow.teams.add_one.assert_not_awaited()
    assert solo.team_id is None
    assert fake_uow.committed is True


async def test_auto_match_leaves_remainder_unmatched_when_no_free_slots(
    fake_uow: FakeUnitOfWork,
):
    """Если свободных слотов нет, остаток меньше min_team_size остаётся одиночками."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=3, max_team_size=5)

    captain = make_user()
    full_team = make_team(event, captain, max_members=3, allow_auto_match=True)
    full_team.members = [
        make_registration(captain, event, team_id=full_team.id),
        make_registration(make_user(), event, team_id=full_team.id),
        make_registration(make_user(), event, team_id=full_team.id),
    ]

    solos = [
        _solo(event, ["backend"], now - timedelta(minutes=2)),
        _solo(event, ["frontend"], now - timedelta(minutes=1)),
    ]

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = solos
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = [full_team]
    fake_uow.teams.get_by_event_id.return_value = []

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 0,
        "unmatched_solos_count": 2,
    }
    fake_uow.registrations.update.assert_not_awaited()
    fake_uow.teams.add_one.assert_not_awaited()
    assert fake_uow.committed is True


async def test_auto_match_continues_auto_team_numbering(fake_uow: FakeUnitOfWork):
    """Новая автокоманда получает следующий номер после существующих AutoTeam #N."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=2, max_team_size=4)

    existing_captain = make_user()
    existing_auto_team = make_team(
        event,
        existing_captain,
        name="AutoTeam #1",
        max_members=4,
    )
    solos = [
        _solo(event, ["backend"], now - timedelta(minutes=2)),
        _solo(event, ["frontend"], now - timedelta(minutes=1)),
    ]

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = solos
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = [existing_auto_team]
    payloads, _ = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    result = await service.run_auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 1,
        "unmatched_solos_count": 0,
    }
    assert payloads[0]["name"] == "AutoTeam #2"
    assert fake_uow.committed is True


async def test_auto_match_round_robin_deterministic_tie_break_by_registration_id(
    fake_uow: FakeUnitOfWork,
):
    """При равном registered_at порядок и капитан определяются стабильно по ID регистрации."""
    now = datetime.now(timezone.utc)
    event = make_event(min_team_size=2, max_team_size=4)

    first_id = uuid.UUID(int=1)
    second_id = uuid.UUID(int=2)
    second = _solo(
        event,
        ["backend"],
        now - timedelta(minutes=1),
        registration_id=second_id,
    )
    first = _solo(
        event,
        ["backend"],
        now - timedelta(minutes=1),
        registration_id=first_id,
    )

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = [second, first]
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = []
    payloads, _ = _capture_created_teams(fake_uow)

    service = MatchingServices(fake_uow)
    await service.auto_match(event.id)

    assert payloads[0]["captain_id"] == first.user_id


async def test_auto_match_allows_team_lock_and_is_idempotent_when_no_solos(
    fake_uow: FakeUnitOfWork,
):
    """Повторный запуск без одиночек безопасен; статус TEAM_LOCK допустим."""
    event = make_event(status=EventStatus.TEAM_LOCK, min_team_size=2, max_team_size=4)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = []
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = []

    service = MatchingServices(fake_uow)
    result = await service.auto_match(event.id)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 0,
        "unmatched_solos_count": 0,
    }
    fake_uow.teams.add_one.assert_not_awaited()
    assert fake_uow.committed is True


async def test_auto_match_event_not_found(fake_uow: FakeUnitOfWork):
    """Для несуществующего мероприятия выбрасывается EntityNotFoundError."""
    fake_uow.events.find_one_or_none.return_value = None

    service = MatchingServices(fake_uow)

    with pytest.raises(EntityNotFoundError):
        await service.auto_match(uuid.uuid4())
    assert fake_uow.committed is False


@pytest.mark.parametrize(
    "status",
    [EventStatus.DRAFT, EventStatus.SUBMISSION, EventStatus.FINISHED],
)
async def test_auto_match_rejects_disallowed_event_status(
    fake_uow: FakeUnitOfWork,
    status: EventStatus,
):
    """Алгоритм запускается только в статусах REGISTRATION или TEAM_LOCK."""
    event = make_event(status=status)
    fake_uow.events.find_one_or_none.return_value = event

    service = MatchingServices(fake_uow)

    with pytest.raises(InvalidStateError, match="REGISTRATION"):
        await service.auto_match(event.id)
    assert fake_uow.committed is False
