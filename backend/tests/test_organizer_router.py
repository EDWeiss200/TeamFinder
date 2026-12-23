# Файл: backend/tests/test_organizer_router.py
"""API-тесты роутера панели организатора, God Mode, рассылок и сабмитов."""

import uuid
from datetime import datetime, timedelta, timezone

from httpx import AsyncClient

from api.dependencies import get_uow, task_dispatcher
from auth.auth import current_user
from main import app
from models.enums import EventStatus, UserRole
from models.submission import Submission
from tests.conftest import (
    FakeUnitOfWork,
    make_event,
    make_registration,
    make_team,
    make_user,
)


class _FakeTaskDispatcher:
    """Заглушка диспетчера фоновых задач для проверки рассылки."""

    def __init__(self) -> None:
        self.broadcasts: list[tuple[list, str, str | None]] = []

    def on_broadcast(self, users, text, event_title=None) -> None:
        self.broadcasts.append((list(users), text, event_title))


def _event_create_json() -> dict:
    now = datetime.now(timezone.utc)
    return {
        "title": "Хакатон API",
        "short_description": "Краткое описание",
        "description_md": "# Описание",
        "organizer_name": "СФУ",
        "format": "hybrid",
        "tags": ["Хакатон"],
        "min_team_size": 3,
        "max_team_size": 5,
        "registration_start": (now - timedelta(days=1)).isoformat(),
        "registration_end": (now + timedelta(days=2)).isoformat(),
        "event_start": (now + timedelta(days=3)).isoformat(),
        "submission_deadline": (now + timedelta(days=4)).isoformat(),
        "event_end": (now + timedelta(days=5)).isoformat(),
        "custom_fields_schema": [],
        "status": "registration",
    }


# ------------------------------------------------------------------
# Доступ и создание мероприятия
# ------------------------------------------------------------------


async def test_organizer_endpoints_forbid_regular_participant(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """Обычный участник получает 403 на панель организатора."""
    participant = make_user(role=UserRole.PARTICIPANT)
    app.dependency_overrides[current_user] = lambda: participant
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.post(
        "/api/v1/organizer/events",
        json=_event_create_json(),
    )

    assert response.status_code == 403


async def test_create_event_returns_201_and_assigns_organizer(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """POST /organizer/events создаёт событие с organizer_id текущего организатора."""
    organizer = make_user(role=UserRole.ORGANIZER)
    captured = {}

    async def fake_add_one(payload):
        captured.update(payload)
        return make_event(**payload)

    fake_uow.events.find_one_or_none.return_value = None
    fake_uow.events.add_one.side_effect = fake_add_one

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.post(
        "/api/v1/organizer/events",
        json=_event_create_json(),
    )

    assert response.status_code == 201
    data = response.json()
    assert data["title"] == "Хакатон API"
    assert data["organizer_id"] == str(organizer.id)
    assert captured["organizer_id"] == organizer.id
    assert captured["invite_code"]
    assert fake_uow.committed is True


# ------------------------------------------------------------------
# PATCH мероприятия и владение
# ------------------------------------------------------------------


async def test_patch_event_to_team_lock_cancels_requests(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """PATCH статуса на team_lock отменяет висящие заявки и возвращает 200."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.REGISTRATION)
    fake_uow.events.find_one_or_none.return_value = event

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.patch(
        f"/api/v1/organizer/events/{event.id}",
        json={"status": "team_lock"},
    )

    assert response.status_code == 200
    assert response.json()["status"] == "team_lock"
    fake_uow.requests.cancel_all_event_pending_requests.assert_awaited_once_with(
        event.id
    )
    assert fake_uow.committed is True


async def test_patch_foreign_event_returns_403(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """Чужой организатор получает 403 при редактировании мероприятия."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    app.dependency_overrides[current_user] = lambda: stranger
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.patch(
        f"/api/v1/organizer/events/{event.id}",
        json={"title": "Чужой хакатон"},
    )

    assert response.status_code == 403


# ------------------------------------------------------------------
# Auto-match
# ------------------------------------------------------------------


async def test_auto_match_endpoint_returns_counts(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """POST /auto-match возвращает сводку распределения одиночек."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.TEAM_LOCK)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_solo_participants.return_value = []
    fake_uow.teams.get_incomplete_teams_for_matching.return_value = []
    fake_uow.teams.get_by_event_id.return_value = []

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.post(
        f"/api/v1/organizer/events/{event.id}/auto-match"
    )

    assert response.status_code == 200
    assert response.json() == {
        "distributed_to_existing": 0,
        "new_teams_created": 0,
        "unmatched_solos_count": 0,
    }


# ------------------------------------------------------------------
# God Mode: force-assign
# ------------------------------------------------------------------


async def test_force_assign_success(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """God Mode перемещает участника и возвращает detail."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.TEAM_LOCK)
    participant = make_user()
    captain = make_user()
    team = make_team(event, captain)
    registration = make_registration(participant, event)

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user_for_update.return_value = registration
    fake_uow.teams.find_one_or_none.return_value = team

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.post(
        f"/api/v1/organizer/events/{event.id}/force-assign",
        json={"user_id": str(participant.id), "team_id": str(team.id)},
    )

    assert response.status_code == 200
    assert response.json() == {"detail": "Участник успешно перемещен"}


async def test_force_assign_finished_event_returns_409(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """God Mode в статусе FINISHED возвращает 409 Conflict с текстом из SPEC."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id, status=EventStatus.FINISHED)
    participant = make_user()
    fake_uow.events.find_one_or_none.return_value = event

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.post(
        f"/api/v1/organizer/events/{event.id}/force-assign",
        json={"user_id": str(participant.id), "team_id": None},
    )

    assert response.status_code == 409
    assert (
        response.json()["detail"] == "Нельзя изменять составы завершённого мероприятия"
    )


# ------------------------------------------------------------------
# Broadcast
# ------------------------------------------------------------------


async def test_broadcast_queues_recipients_and_returns_count(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """POST /broadcast ставит рассылку в фон и возвращает queued_count."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    solo = make_user(telegram_id=123456, is_bot_active=True)
    unlinked = make_user(telegram_id=None, is_bot_active=False)
    solo_reg = make_registration(solo, event)
    unlinked_reg = make_registration(unlinked, event)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_id.return_value = [solo_reg, unlinked_reg]

    dispatcher = _FakeTaskDispatcher()
    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow
    app.dependency_overrides[task_dispatcher] = lambda: dispatcher

    response = await async_client.post(
        f"/api/v1/organizer/events/{event.id}/broadcast",
        json={"audience": "solos_only", "message_text": "Старт через 15 минут"},
    )

    assert response.status_code == 200
    assert response.json() == {"queued_count": 1}
    assert len(dispatcher.broadcasts) == 1
    users, text, event_title = dispatcher.broadcasts[0]
    assert [u.id for u in users] == [solo.id]
    assert text == "Старт через 15 минут"
    assert event_title == event.title


# ------------------------------------------------------------------
# Экспорт Excel
# ------------------------------------------------------------------


async def test_export_excel_returns_xlsx_response(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """GET /export-excel возвращает xlsx с корректными заголовками."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.teams.get_by_event_id.return_value = []
    fake_uow.submissions.get_by_event_id.return_value = []
    fake_uow.registrations.get_solo_participants.return_value = []

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.get(
        f"/api/v1/organizer/events/{event.id}/export-excel"
    )

    assert response.status_code == 200
    assert response.content[:2] == b"PK"
    assert (
        response.headers["content-type"]
        == "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    )
    assert (
        response.headers["content-disposition"]
        == 'attachment; filename="event_report.xlsx"'
    )


async def test_export_excel_foreign_event_returns_403(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """Чужой организатор не может скачать Excel-отчет."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    app.dependency_overrides[current_user] = lambda: stranger
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.get(
        f"/api/v1/organizer/events/{event.id}/export-excel"
    )

    assert response.status_code == 403


# ------------------------------------------------------------------
# Список сабмитов для жюри
# ------------------------------------------------------------------


async def test_get_submissions_returns_paginated_response(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """GET /submissions возвращает PaginatedResponse[SubmissionRead]."""
    organizer = make_user(role=UserRole.ORGANIZER)
    captain = make_user(full_name="Капитан Команды")
    event = make_event(organizer_id=organizer.id)
    team = make_team(event, captain, name="Drill Flex")
    team.captain = captain
    captain_reg = make_registration(captain, event, team_id=team.id)
    team.members = [captain_reg]
    submission = Submission(
        id=uuid.uuid4(),
        event_id=event.id,
        team_id=team.id,
        submitted_by_user_id=captain.id,
        github_url="https://github.com/drill-flex/project",
        presentation_url="https://example.com/slides",
        demo_url="https://example.com/demo",
        comment="Отличный проект",
        submitted_at=datetime.now(timezone.utc),
    )
    submission.team = team

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.submissions.get_by_event_id.return_value = [submission]
    fake_uow.submissions.count_by_event.return_value = 1

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.get(
        f"/api/v1/organizer/events/{event.id}/submissions",
        params={"page": 1, "size": 20},
    )

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["page"] == 1
    assert data["size"] == 20
    assert data["pages"] == 1
    item = data["items"][0]
    assert item["team_name"] == "Drill Flex"
    assert item["captain"]["full_name"] == "Капитан Команды"
    assert item["github_url"] == "https://github.com/drill-flex/project"
    assert item["members"][0]["user_id"] == str(captain.id)


async def test_get_submissions_foreign_event_returns_403(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """Чужой организатор не может просматривать сабмиты мероприятия."""
    owner = make_user(role=UserRole.ORGANIZER)
    stranger = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=owner.id)
    fake_uow.events.find_one_or_none.return_value = event

    app.dependency_overrides[current_user] = lambda: stranger
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.get(
        f"/api/v1/organizer/events/{event.id}/submissions"
    )

    assert response.status_code == 403


# ------------------------------------------------------------------
# PUT /events/{event_id}/submission
# ------------------------------------------------------------------


async def test_put_submission_deadline_passed_returns_403(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """После дедлайна PUT /events/{id}/submission возвращает 403."""
    participant = make_user()
    event = make_event(
        status=EventStatus.TEAM_LOCK,
        submission_deadline=datetime.now(timezone.utc) - timedelta(minutes=5),
    )
    fake_uow.events.find_one_or_none.return_value = event

    app.dependency_overrides[current_user] = lambda: participant
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.put(
        f"/api/v1/events/{event.id}/submission",
        json={"github_url": "https://github.com/team/project"},
    )

    assert response.status_code == 403
    assert response.json()["detail"] == "Дедлайн загрузки решений истек"


async def test_put_submission_success_returns_submission(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """Участник укомплектованной команды успешно сдаёт проект."""
    participant = make_user()
    captain = make_user()
    event = make_event(
        status=EventStatus.TEAM_LOCK,
        min_team_size=2,
        max_team_size=5,
        submission_deadline=datetime.now(timezone.utc) + timedelta(days=1),
    )
    team = make_team(event, captain, max_members=5)
    captain_reg = make_registration(captain, event, team_id=team.id)
    participant_reg = make_registration(participant, event, team_id=team.id)
    team.members = [captain_reg, participant_reg]

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_and_user.return_value = participant_reg
    fake_uow.teams.get_by_id_with_members.return_value = team
    fake_uow.submissions.get_by_team_id_for_update.return_value = None
    fake_uow.submissions.get_by_team_id.return_value = None

    async def fake_add_one(payload):
        return Submission(id=uuid.uuid4(), **payload)

    fake_uow.submissions.add_one.side_effect = fake_add_one

    app.dependency_overrides[current_user] = lambda: participant
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.put(
        f"/api/v1/events/{event.id}/submission",
        json={
            "github_url": "https://github.com/team/project",
            "comment": "Готово",
        },
    )

    assert response.status_code == 200
    data = response.json()
    assert data["github_url"] == "https://github.com/team/project"
    assert data["submitted_by_user_id"] == str(participant.id)
    assert fake_uow.committed is True


# ------------------------------------------------------------------
# GET /organizer/events и /organizer/events/{id}/participants
# ------------------------------------------------------------------


async def test_list_organizer_events_returns_owned_events(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """GET /organizer/events возвращает пагинированный список событий организатора."""
    organizer = make_user(role=UserRole.ORGANIZER)
    event = make_event(organizer_id=organizer.id)
    fake_uow.events.get_by_organizer.return_value = [event]
    fake_uow.events.count_by_organizer.return_value = 1

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.get("/api/v1/organizer/events")

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    assert data["items"][0]["id"] == str(event.id)


async def test_get_event_participants_returns_paginated_users(
    async_client: AsyncClient,
    fake_uow: FakeUnitOfWork,
):
    """GET /organizer/events/{id}/participants отдаёт участников с командой."""
    organizer = make_user(role=UserRole.ORGANIZER)
    participant = make_user(full_name="Иван Петров")
    event = make_event(organizer_id=organizer.id)
    team = make_team(event, participant, name="Team Alpha")
    registration = make_registration(participant, event, team_id=team.id)
    registration.team = team

    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.registrations.get_by_event_id.return_value = [registration]
    fake_uow.registrations.count_by_event.return_value = 1

    app.dependency_overrides[current_user] = lambda: organizer
    app.dependency_overrides[get_uow] = lambda: fake_uow

    response = await async_client.get(
        f"/api/v1/organizer/events/{event.id}/participants"
    )

    assert response.status_code == 200
    data = response.json()
    assert data["total"] == 1
    item = data["items"][0]
    assert item["team_name"] == "Team Alpha"
    assert item["user"]["full_name"] == "Иван Петров"
