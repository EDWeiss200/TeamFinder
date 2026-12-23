# Файл: backend/tests/test_organizer_services.py
"""Модульные тесты сервисов панели организатора и сабмитов (SPEC 6.5)."""

import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO

import pytest
from openpyxl import load_workbook

from models.enums import EventStatus, UserRole
from models.submission import Submission
from schemas.event import EventCreate, EventUpdate
from schemas.organizer import BroadcastRequest, ForceAssignRequest
from schemas.submission import SubmissionCreate
from services.organizer_services import OrganizerServices
from services.submission_services import SubmissionServices
from tests.conftest import (
    FakeUnitOfWork,
    make_event,
    make_registration,
    make_team,
    make_user,
)
from utils.exceptions import (
    ConflictError,
    DeadlinePassedError,
    EntityNotFoundError,
    IncompleteTeamError,
    InvalidStateError,
    PermissionDeniedError,
    UnprocessableEntityError,
)


def _event_create_payload() -> dict:
    now = datetime.now(timezone.utc)
    return {
        "title": "Новый хакатон",
        "short_description": "Краткое описание",
        "description_md": "# Описание",
        "organizer_name": "СФУ",
        "min_team_size": 3,
        "max_team_size": 5,
        "registration_start": now - timedelta(days=1),
        "registration_end": now + timedelta(days=2),
        "event_start": now + timedelta(days=3),
        "submission_deadline": now + timedelta(days=4),
        "event_end": now + timedelta(days=5),
    }


# ------------------------------------------------------------------
# Создание и редактирование мероприятия
# ------------------------------------------------------------------


async def test_create_event_sets_organizer_id_and_invite_code(
    fake_uow: FakeUnitOfWork,
):
    """Создание мероприятия заполняет organizer_id из пользователя и генерирует invite_code."""
    organizer = make_user(role=UserRole.ORGANIZER)
    fake_uow.events.find_one_or_none.return_value = None

    captured = {}

    async def fake_add_one(payload):
        captured.update(payload)
        return make_event(**payload)

    fake_uow.events.add_one.side_effect = fake_add_one

    service = OrganizerServices(fake_uow)
    event = await service.create_event(
        actor_user=organizer,
        data=EventCreate(**_event_create_payload()),
    )

    assert event.organizer_id == organizer.id
    assert captured["organizer_id"] == organizer.id
    assert isinstance(captured["invite_code"], str)
    assert 1 <= len(captured["invite_code"]) <= 32
    assert fake_uow.committed is True


async def test_update_event_to_team_lock_cancels_pending_requests(
    fake_uow: FakeUnitOfWork,
):
    """PATCH со сменой статуса на TEAM_LOCK отменяет все активные заявки мероприятия."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.REGISTRATION)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    updated = await service.update_event(
        event_id=event.id,
        actor_user=organizer,
        data=EventUpdate(status=EventStatus.TEAM_LOCK),
    )

    assert updated.status == EventStatus.TEAM_LOCK
    fake_uow.events.update.assert_awaited_once_with(
        event.id, {"status": EventStatus.TEAM_LOCK}
    )
    fake_uow.requests.cancel_all_event_pending_requests.assert_awaited_once_with(
        event.id
    )
    assert fake_uow.committed is True


async def test_update_event_rejects_foreign_organizer(fake_uow: FakeUnitOfWork):
    """Чужой организатор получает PermissionDeniedError."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    with pytest.raises(PermissionDeniedError):
        await service.update_event(
            event_id=event.id,
            actor_user=stranger,
            data=EventUpdate(title="Захват"),
        )
    assert fake_uow.committed is False


async def test_update_event_allows_superuser(fake_uow: FakeUnitOfWork):
    """Супер-администратор может редактировать чужое мероприятие."""
    owner = make_user(role=UserRole.ORGANIZER)
    superuser = make_user(role=UserRole.PARTICIPANT, is_superuser=True)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    updated = await service.update_event(
        event_id=event.id,
        actor_user=superuser,
        data=EventUpdate(title="Новое название"),
    )

    assert updated.title == "Новое название"
    assert fake_uow.committed is True


async def test_update_event_validates_team_size_consistency(
    fake_uow: FakeUnitOfWork,
):
    """Нельзя сделать min_team_size больше max_team_size."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, min_team_size=3, max_team_size=5)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    with pytest.raises(UnprocessableEntityError):
        await service.update_event(
            event_id=event.id,
            actor_user=organizer,
            data=EventUpdate(min_team_size=6),
        )


async def test_update_event_not_found(fake_uow: FakeUnitOfWork):
    """Несуществующее мероприятие даёт EntityNotFoundError."""
    fake_uow.events.find_one_or_none.return_value = None
    organizer = make_user(role=UserRole.ORGANIZER)

    service = OrganizerServices(fake_uow)
    with pytest.raises(EntityNotFoundError):
        await service.update_event(
            event_id=uuid.uuid4(),
            actor_user=organizer,
            data=EventUpdate(title="X"),
        )


# ------------------------------------------------------------------
# Auto-match
# ------------------------------------------------------------------


async def test_auto_match_checks_ownership_and_runs_matching(
    fake_uow: FakeUnitOfWork,
):
    """Auto-match проверяет владельца и делегирует алгоритму матчинга."""
    owner = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id, status=EventStatus.TEAM_LOCK)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = []
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = []

    service = OrganizerServices(fake_uow)
    result = await service.auto_match(event_id=event.id, actor_user=owner)

    assert result == {
        "distributed_to_existing": 0,
        "new_teams_created": 0,
        "unmatched_solos_count": 0,
    }
    assert fake_uow.committed is True


async def test_auto_match_forbidden_for_foreign_organizer(
    fake_uow: FakeUnitOfWork,
):
    """Чужой организатор не может запустить auto-match."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    with pytest.raises(PermissionDeniedError):
        await service.auto_match(event_id=event.id, actor_user=stranger)
    fake_uow.registrations.get_solo_participants.assert_not_awaited()


# ------------------------------------------------------------------
# God Mode: force-assign
# ------------------------------------------------------------------


async def test_force_assign_moves_participant_to_full_team_bypassing_limits(
    fake_uow: FakeUnitOfWork,
):
    """God Mode перемещает участника в команду даже при заполненном составе."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.SUBMISSION)
    participant = make_user()
    captain = make_user()
    team = make_team(event, captain, max_members=1)
    registration = make_registration(participant, event)

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user_for_update.return_value = registration
    fake_uow.teams.find_one_or_none.return_value = team

    service = OrganizerServices(fake_uow)
    await service.force_assign(
        event_id=event.id,
        actor_user=organizer,
        data=ForceAssignRequest(user_id=participant.id, team_id=team.id),
    )

    update_args = fake_uow.registrations.update.await_args
    assert update_args.args[0] == registration.id
    assert update_args.args[1]["team_id"] == team.id
    assert update_args.args[1]["joined_team_at"] is not None
    assert fake_uow.committed is True


async def test_force_assign_to_solo_clears_team(fake_uow: FakeUnitOfWork):
    """team_id=null переводит участника в одиночки."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.TEAM_LOCK)
    participant = make_user()
    captain = make_user()
    team = make_team(event, captain)
    registration = make_registration(participant, event, team_id=team.id)

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user_for_update.return_value = registration

    service = OrganizerServices(fake_uow)
    await service.force_assign(
        event_id=event.id,
        actor_user=organizer,
        data=ForceAssignRequest(user_id=participant.id, team_id=None),
    )

    update_args = fake_uow.registrations.update.await_args
    assert update_args.args[1] == {"team_id": None, "joined_team_at": None}
    assert registration.team_id is None
    assert fake_uow.committed is True


async def test_force_assign_forbidden_for_finished_event(fake_uow: FakeUnitOfWork):
    """Для завершённого мероприятия God Mode возвращает конфликт (409)."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.FINISHED)
    participant = make_user()
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    with pytest.raises(ConflictError, match="завершённого мероприятия"):
        await service.force_assign(
            event_id=event.id,
            actor_user=organizer,
            data=ForceAssignRequest(user_id=participant.id),
        )
    fake_uow.registrations.update.assert_not_awaited()
    assert fake_uow.committed is False


async def test_force_assign_rejects_foreign_team(fake_uow: FakeUnitOfWork):
    """Нельзя переместить участника в команду другого мероприятия."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    other_event = make_event()
    participant = make_user()
    captain = make_user()
    foreign_team = make_team(other_event, captain)
    registration = make_registration(participant, event)

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user_for_update.return_value = registration
    fake_uow.teams.find_one_or_none.return_value = foreign_team

    service = OrganizerServices(fake_uow)
    with pytest.raises(InvalidStateError):
        await service.force_assign(
            event_id=event.id,
            actor_user=organizer,
            data=ForceAssignRequest(user_id=participant.id, team_id=foreign_team.id),
        )


async def test_force_assign_unknown_registration(fake_uow: FakeUnitOfWork):
    """God Mode требует зарегистрированного участника."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user_for_update.return_value = None
    fake_uow.registrations.get_by_event_and_user.return_value = None

    service = OrganizerServices(fake_uow)
    with pytest.raises(EntityNotFoundError):
        await service.force_assign(
            event_id=event.id,
            actor_user=organizer,
            data=ForceAssignRequest(user_id=uuid.uuid4()),
        )


# ------------------------------------------------------------------
# Рассылка
# ------------------------------------------------------------------


async def test_broadcast_filters_audiences(fake_uow: FakeUnitOfWork):
    """Фильтры all / captains_only / solos_only корректно отбирают получателей."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    captain = make_user(full_name="Капитан", telegram_id=1001, is_bot_active=True)
    member = make_user(full_name="Участник", telegram_id=1002, is_bot_active=True)
    solo = make_user(full_name="Одиночка", telegram_id=1003, is_bot_active=True)
    team = make_team(event, captain)

    captain_reg = make_registration(captain, event, team_id=team.id)
    member_reg = make_registration(member, event, team_id=team.id)
    solo_reg = make_registration(solo, event, team_id=None)

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_id.return_value = [
        captain_reg,
        member_reg,
        solo_reg,
    ]
    fake_uow.teams.get_by_event_id.return_value = [team]

    service = OrganizerServices(fake_uow)

    all_users = await service.broadcast(
        event_id=event.id,
        actor_user=organizer,
        data=BroadcastRequest(audience="all", message_text="Всем привет"),
    )
    assert {u.id for u in all_users} == {captain.id, member.id, solo.id}

    captains = await service.broadcast(
        event_id=event.id,
        actor_user=organizer,
        data=BroadcastRequest(audience="captains_only", message_text="Капитанам"),
    )
    assert [u.id for u in captains] == [captain.id]

    solos = await service.broadcast(
        event_id=event.id,
        actor_user=organizer,
        data=BroadcastRequest(audience="solos_only", message_text="Одиночкам"),
    )
    assert [u.id for u in solos] == [solo.id]


async def test_broadcast_skips_users_without_telegram_or_active_bot(
    fake_uow: FakeUnitOfWork,
):
    """В очередь рассылки не попадают пользователи без Telegram и с заблокированным ботом."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    linked = make_user(full_name="С Telegram", telegram_id=2001, is_bot_active=True)
    no_telegram = make_user(full_name="Без Telegram", telegram_id=None)
    inactive = make_user(
        full_name="Заблокировал бота", telegram_id=2002, is_bot_active=False
    )
    team = make_team(event, linked)
    linked_reg = make_registration(linked, event, team_id=team.id)
    no_telegram_reg = make_registration(no_telegram, event, team_id=None)
    inactive_reg = make_registration(inactive, event, team_id=None)

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_id.return_value = [
        linked_reg,
        no_telegram_reg,
        inactive_reg,
    ]
    fake_uow.teams.get_by_event_id.return_value = [team]

    recipients = await OrganizerServices(fake_uow).broadcast(
        event_id=event.id,
        actor_user=organizer,
        data=BroadcastRequest(audience="all", message_text="Новости"),
    )

    assert [user.id for user in recipients] == [linked.id]


async def test_broadcast_forbidden_for_foreign_organizer(fake_uow: FakeUnitOfWork):
    """Чужой организатор не может запустить рассылку."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    with pytest.raises(PermissionDeniedError):
        await service.broadcast(
            event_id=event.id,
            actor_user=stranger,
            data=BroadcastRequest(audience="all", message_text="Текст"),
        )


# ------------------------------------------------------------------
# Список сабмитов и Excel-экспорт
# ------------------------------------------------------------------


async def test_get_event_submissions_paginates_and_checks_ownership(
    fake_uow: FakeUnitOfWork,
):
    """Список сабмитов доступен владельцу и возвращает PaginatedResponse."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    now = datetime.now(timezone.utc)
    submission = Submission(
        id=uuid.uuid4(),
        event_id=event.id,
        team_id=uuid.uuid4(),
        submitted_by_user_id=organizer.id,
        github_url="https://github.com/team/project",
        submitted_at=now,
    )
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.submissions.get_by_event_id.return_value = [submission]
    fake_uow.submissions.count_by_event.return_value = 21

    service = OrganizerServices(fake_uow)
    result = await service.get_event_submissions(
        event_id=event.id,
        actor_user=organizer,
        page=2,
        size=20,
    )

    assert result.total == 21
    assert result.page == 2
    assert result.pages == 2
    assert result.items == [submission]
    fake_uow.submissions.get_by_event_id.assert_awaited_once_with(
        event_id=event.id, limit=20, offset=20
    )

    stranger = make_user(role=UserRole.ORGANIZER)
    with pytest.raises(PermissionDeniedError):
        await service.get_event_submissions(event_id=event.id, actor_user=stranger)


async def test_export_event_excel_returns_valid_workbook(
    fake_uow: FakeUnitOfWork,
):
    """Экспорт формирует корректный .xlsx и проверяет владение."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, title="Экспорт Хакатон")
    solo = make_user(full_name="Иванов Иван")
    solo_reg = make_registration(solo, event)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.teams.get_by_event_id.return_value = []
    fake_uow.submissions.get_by_event_id.return_value = []
    fake_uow.registrations.get_solo_participants.return_value = [solo_reg]

    service = OrganizerServices(fake_uow)
    content = await service.export_event_excel(event_id=event.id, actor_user=organizer)

    assert content[:2] == b"PK"
    workbook = load_workbook(BytesIO(content))
    assert workbook.active.title == "Экспорт Хакатон"

    stranger = make_user(role=UserRole.ORGANIZER)
    with pytest.raises(PermissionDeniedError):
        await service.export_event_excel(event_id=event.id, actor_user=stranger)


# ------------------------------------------------------------------
# Сдача проектов (SubmissionServices)
# ------------------------------------------------------------------


async def _prepare_submission_context(
    fake_uow: FakeUnitOfWork,
    *,
    event_status: EventStatus = EventStatus.TEAM_LOCK,
    deadline_delta: timedelta = timedelta(days=1),
    members_count: int = 3,
):
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(
        organizer_id=organizer.id,
        status=event_status,
        min_team_size=2,
        max_team_size=5,
        submission_deadline=datetime.now(timezone.utc) + deadline_delta,
    )
    captain = make_user()
    team = make_team(event, captain, max_members=5)
    members = [make_registration(captain, event, team_id=team.id)]
    for _ in range(max(members_count - 1, 0)):
        member = make_user()
        members.append(make_registration(member, event, team_id=team.id))
    team.members = members

    participant = members[-1].user
    participant_reg = members[-1]

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user.return_value = participant_reg
    fake_uow.teams.get_by_id_with_members.return_value = team
    fake_uow.submissions.get_by_team_id_for_update.return_value = None
    fake_uow.submissions.get_by_team_id.return_value = None
    return organizer, event, participant, team


async def test_save_submission_creates_new_submission(fake_uow: FakeUnitOfWork):
    """Подтверждённый участник укомплектованной команды в TEAM_LOCK сдаёт проект."""
    _, event, participant, team = await _prepare_submission_context(fake_uow)

    created_payload = {}

    async def fake_add_one(payload):
        created_payload.update(payload)
        return Submission(id=uuid.uuid4(), **payload)

    fake_uow.submissions.add_one.side_effect = fake_add_one

    service = SubmissionServices(fake_uow)
    submission = await service.save_submission(
        event_id=event.id,
        user_id=participant.id,
        data=SubmissionCreate(
            github_url="https://github.com/team/project",
            presentation_url="https://example.com/slides",
            demo_url="https://example.com/demo",
            comment="Готово",
        ),
    )

    assert submission.github_url == "https://github.com/team/project"
    assert created_payload["event_id"] == event.id
    assert created_payload["team_id"] == team.id
    assert created_payload["submitted_by_user_id"] == participant.id
    assert isinstance(created_payload["submitted_at"], datetime)
    assert fake_uow.committed is True


async def test_save_submission_updates_existing(fake_uow: FakeUnitOfWork):
    """Повторная сдача обновляет существующий Submission команды."""
    organizer, event, participant, team = await _prepare_submission_context(fake_uow)
    existing = Submission(
        id=uuid.uuid4(),
        event_id=event.id,
        team_id=team.id,
        submitted_by_user_id=participant.id,
        github_url="https://github.com/team/old",
        submitted_at=datetime.now(timezone.utc) - timedelta(hours=1),
    )
    fake_uow.submissions.get_by_team_id_for_update.return_value = existing

    service = SubmissionServices(fake_uow)
    updated = await service.save_submission(
        event_id=event.id,
        user_id=participant.id,
        data=SubmissionCreate(github_url="https://github.com/team/new"),
    )

    assert updated.id == existing.id
    assert updated.github_url == "https://github.com/team/new"
    update_args = fake_uow.submissions.update.await_args
    assert update_args.args[0] == existing.id
    assert update_args.args[1]["submitted_by_user_id"] == participant.id
    fake_uow.submissions.add_one.assert_not_awaited()
    assert fake_uow.committed is True


async def test_save_submission_deadline_passed(fake_uow: FakeUnitOfWork):
    """После дедлайна участник получает DeadlinePassedError (403)."""
    _, event, participant, _ = await _prepare_submission_context(
        fake_uow, deadline_delta=timedelta(minutes=-5)
    )

    service = SubmissionServices(fake_uow)
    with pytest.raises(DeadlinePassedError, match="Дедлайн загрузки решений истек"):
        await service.save_submission(
            event_id=event.id,
            user_id=participant.id,
            data=SubmissionCreate(github_url="https://github.com/team/project"),
        )


async def test_save_submission_incomplete_team(fake_uow: FakeUnitOfWork):
    """Неукомплектованная команда не может сдать проект."""
    _, event, participant, _ = await _prepare_submission_context(
        fake_uow, members_count=1
    )

    service = SubmissionServices(fake_uow)
    with pytest.raises(IncompleteTeamError):
        await service.save_submission(
            event_id=event.id,
            user_id=participant.id,
            data=SubmissionCreate(github_url="https://github.com/team/project"),
        )


async def test_save_submission_wrong_status(fake_uow: FakeUnitOfWork):
    """В фазе REGISTRATION сдача проекта запрещена."""
    _, event, participant, _ = await _prepare_submission_context(
        fake_uow, event_status=EventStatus.REGISTRATION
    )

    service = SubmissionServices(fake_uow)
    with pytest.raises(InvalidStateError):
        await service.save_submission(
            event_id=event.id,
            user_id=participant.id,
            data=SubmissionCreate(github_url="https://github.com/team/project"),
        )


async def test_save_submission_organizer_override_after_deadline(
    fake_uow: FakeUnitOfWork,
):
    """Организатор может обновить решение выбранной команды после дедлайна."""
    organizer, event, participant, team = await _prepare_submission_context(
        fake_uow, deadline_delta=timedelta(minutes=-5)
    )
    fake_uow.events.find_one_or_none.return_value = event

    async def fake_add_one(payload):
        return Submission(id=uuid.uuid4(), **payload)

    fake_uow.submissions.add_one.side_effect = fake_add_one

    service = SubmissionServices(fake_uow)
    submission = await service.save_submission(
        event_id=event.id,
        user_id=organizer.id,
        data=SubmissionCreate(github_url="https://github.com/team/late"),
        actor_user=organizer,
        team_id=team.id,
    )

    assert submission.github_url == "https://github.com/team/late"
    assert fake_uow.committed is True


# ------------------------------------------------------------------
# Список мероприятий организатора и участники
# ------------------------------------------------------------------


async def test_list_events_filters_by_current_organizer(fake_uow: FakeUnitOfWork):
    """Список мероприятий организатора запрашивает только его события."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    fake_uow.events.get_by_organizer.return_value = [event]
    fake_uow.events.count_by_organizer.return_value = 1

    service = OrganizerServices(fake_uow)
    page = await service.list_events(actor_user=organizer, page=1, size=20)

    assert page.total == 1
    assert page.items == [event]
    fake_uow.events.get_by_organizer.assert_awaited_once_with(
        organizer_id=organizer.id,
        status=None,
        limit=20,
        offset=0,
    )


async def test_list_events_superuser_sees_all(fake_uow: FakeUnitOfWork):
    """Супер-администратор получает мероприятия всех организаторов."""
    superuser = make_user(role=UserRole.ADMIN, is_superuser=True)
    event = make_event()
    fake_uow.events.get_by_organizer.return_value = [event]
    fake_uow.events.count_by_organizer.return_value = 1

    service = OrganizerServices(fake_uow)
    await service.list_events(actor_user=superuser)

    fake_uow.events.get_by_organizer.assert_awaited_once_with(
        organizer_id=None,
        status=None,
        limit=20,
        offset=0,
    )


async def test_get_event_participants_returns_team_context(fake_uow: FakeUnitOfWork):
    """Список участников содержит профиль и название команды."""
    organizer = make_user(role=UserRole.ORGANIZER)
    participant = make_user(full_name="Анна Смирнова")
    event = make_event(organizer_id=organizer.id)
    team = make_team(event, participant, name="Drill Flex")
    registration = make_registration(
        participant,
        event,
        team_id=team.id,
        custom_answers={"role": "design"},
    )
    registration.team = team

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_id.return_value = [registration]
    fake_uow.registrations.count_by_event.return_value = 1

    service = OrganizerServices(fake_uow)
    page = await service.get_event_participants(
        event_id=event.id,
        actor_user=organizer,
        page=1,
        size=20,
    )

    assert page.total == 1
    assert page.items[0]["team_name"] == "Drill Flex"
    assert page.items[0]["user"] is participant
    assert page.items[0]["custom_answers"] == {"role": "design"}


async def test_get_event_participants_forbids_foreign_organizer(
    fake_uow: FakeUnitOfWork,
):
    """Чужой организатор не может смотреть участников мероприятия."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    service = OrganizerServices(fake_uow)
    with pytest.raises(PermissionDeniedError):
        await service.get_event_participants(
            event_id=event.id,
            actor_user=stranger,
        )
