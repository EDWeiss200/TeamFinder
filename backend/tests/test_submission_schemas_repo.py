# Файл: backend/tests/test_submission_schemas_repo.py
"""Модульные тесты схем Submission и репозитория SubmissionRepository."""

import uuid
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock

import pytest
from pydantic import ValidationError

from models.enums import ParticipantSpecialization
from models.submission import Submission
from repositories.submission_repo import SubmissionRepository
from schemas.submission import SubmissionCreate, SubmissionRead
from tests.conftest import (
    make_event,
    make_registration,
    make_team,
    make_user,
)
from utils.uow import UnitOfWork


# ------------------------------------------------------------------
# Тесты схемы SubmissionCreate
# ------------------------------------------------------------------


def test_submission_create_strips_urls_and_normalizes_optional_fields():
    """Валидные ссылки очищаются от пробелов, пустые опциональные поля становятся None."""
    data = SubmissionCreate(
        github_url="  https://github.com/drill-flex/team-finder  ",
        presentation_url=" https://disk.yandex.ru/d/presentation2026 ",
        demo_url="   ",
        comment="  Стек: FastAPI, React  ",
    )

    assert data.github_url == "https://github.com/drill-flex/team-finder"
    assert data.presentation_url == "https://disk.yandex.ru/d/presentation2026"
    assert data.demo_url is None
    assert data.comment == "Стек: FastAPI, React"


@pytest.mark.parametrize(
    "payload",
    [
        {},
        {"github_url": ""},
        {"github_url": "   "},
        {"github_url": "github.com/team/repo"},
        {"github_url": "ftp://github.com/team/repo"},
        {"github_url": "https://" + "a" * 510},
        {"github_url": "https://github.com/a/b", "presentation_url": "not-a-url"},
        {"github_url": "https://github.com/a/b", "demo_url": "javascript:alert(1)"},
    ],
)
def test_submission_create_rejects_invalid_links(payload: dict):
    """Схема отклоняет отсутствие/пустоту GitHub-ссылки, невалидные URL и превышение длины."""
    with pytest.raises(ValidationError):
        SubmissionCreate(**payload)


def test_submission_create_has_only_required_github_url():
    """Обязательным является только github_url; остальные поля опциональны."""
    data = SubmissionCreate(github_url="https://github.com/team/project")

    assert data.presentation_url is None
    assert data.demo_url is None
    assert data.comment is None


# ------------------------------------------------------------------
# Тесты схемы SubmissionRead
# ------------------------------------------------------------------


def test_submission_read_validates_orm_with_team_captain_and_members():
    """SubmissionRead извлекает данные команды, капитана и участников из ORM-объекта."""
    event = make_event()
    captain = make_user(
        full_name="Капитан Команды",
        specializations=[ParticipantSpecialization.BACKEND.value],
    )
    member = make_user(
        full_name="Участник Команды",
        specializations=[ParticipantSpecialization.DESIGN.value],
        skills=["Figma"],
    )
    team = make_team(event, captain, name="Drill Flex")
    now = datetime.now(timezone.utc)
    captain_reg = make_registration(captain, event, team_id=team.id, joined_team_at=now)
    member_reg = make_registration(member, event, team_id=team.id, joined_team_at=now)
    team.members = [captain_reg, member_reg]

    submission = Submission(
        id=uuid.uuid4(),
        event_id=event.id,
        team_id=team.id,
        submitted_by_user_id=captain.id,
        github_url="https://github.com/drill-flex/team-finder",
        presentation_url="https://disk.yandex.ru/d/presentation2026",
        demo_url="https://teamfinder.ru",
        comment="Готовый проект",
        submitted_at=now,
    )
    submission.team = team

    dto = SubmissionRead.model_validate(submission)

    assert dto.id == submission.id
    assert dto.event_id == event.id
    assert dto.team_id == team.id
    assert dto.submitted_by_user_id == captain.id
    assert dto.github_url == "https://github.com/drill-flex/team-finder"
    assert dto.presentation_url == "https://disk.yandex.ru/d/presentation2026"
    assert dto.demo_url == "https://teamfinder.ru"
    assert dto.comment == "Готовый проект"
    assert dto.submitted_at == now

    assert dto.team_name == "Drill Flex"
    assert dto.captain_id == captain.id
    assert dto.captain is not None
    assert dto.captain.user_id == captain.id
    assert dto.captain.full_name == "Капитан Команды"
    assert dto.captain.is_captain is True

    assert len(dto.members) == 2
    captain_member = next(m for m in dto.members if m.user_id == captain.id)
    regular_member = next(m for m in dto.members if m.user_id == member.id)
    assert captain_member.is_captain is True
    assert regular_member.is_captain is False
    assert regular_member.skills == ["Figma"]


def test_submission_read_accepts_dict_payload_with_defaults():
    """Схема читается и из словаря; поля данных команды имеют безопасные значения по умолчанию."""
    payload = {
        "id": str(uuid.uuid4()),
        "event_id": str(uuid.uuid4()),
        "team_id": str(uuid.uuid4()),
        "submitted_by_user_id": str(uuid.uuid4()),
        "github_url": "https://github.com/team/project",
        "submitted_at": datetime.now(timezone.utc).isoformat(),
    }

    dto = SubmissionRead.model_validate(payload)

    assert dto.team_name is None
    assert dto.captain is None
    assert dto.members == []


def test_submission_read_safe_when_team_is_missing():
    """Валидация ORM-объекта без загруженной команды не падает."""
    submission = Submission(
        id=uuid.uuid4(),
        event_id=uuid.uuid4(),
        team_id=uuid.uuid4(),
        submitted_by_user_id=uuid.uuid4(),
        github_url="https://github.com/team/project",
        submitted_at=datetime.now(timezone.utc),
    )

    dto = SubmissionRead.model_validate(submission)

    assert dto.team_name is None
    assert dto.captain is None
    assert dto.members == []


# ------------------------------------------------------------------
# Тесты SubmissionRepository
# ------------------------------------------------------------------


async def test_submission_repo_get_by_team_id_executes_select_without_commit():
    """get_by_team_id возвращает решение команды и не вызывает commit."""
    expected = MagicMock(spec=Submission)
    result = MagicMock()
    result.scalar_one_or_none.return_value = expected

    session = AsyncMock()
    session.execute.return_value = result
    repo = SubmissionRepository(session)

    found = await repo.get_by_team_id(uuid.uuid4())

    assert found is expected
    session.execute.assert_awaited_once()
    stmt = session.execute.await_args.args[0]
    compiled = str(stmt)
    assert "FROM submissions" in compiled
    assert "submissions.team_id" in compiled
    session.commit.assert_not_awaited()


async def test_submission_repo_get_by_event_id_returns_ordered_list_with_pagination():
    """get_by_event_id применяет сортировку, limit и offset, возвращает список решений."""
    submissions = [MagicMock(spec=Submission), MagicMock(spec=Submission)]
    scalars = MagicMock()
    scalars.all.return_value = submissions
    result = MagicMock()
    result.scalars.return_value = scalars

    session = AsyncMock()
    session.execute.return_value = result
    repo = SubmissionRepository(session)
    event_id = uuid.uuid4()

    found = await repo.get_by_event_id(event_id, limit=20, offset=40)

    assert found == submissions
    session.execute.assert_awaited_once()
    stmt = session.execute.await_args.args[0]
    compiled = str(stmt)
    assert "FROM submissions" in compiled
    assert "submissions.event_id" in compiled
    assert "ORDER BY submissions.submitted_at DESC" in compiled
    assert "LIMIT" in compiled
    assert "OFFSET" in compiled
    session.commit.assert_not_awaited()


async def test_submission_repo_count_by_event_returns_scalar():
    """count_by_event возвращает количество сданных решений мероприятия."""
    result = MagicMock()
    result.scalar_one.return_value = 7

    session = AsyncMock()
    session.execute.return_value = result
    repo = SubmissionRepository(session)

    count = await repo.count_by_event(uuid.uuid4())

    assert count == 7
    session.execute.assert_awaited_once()
    session.commit.assert_not_awaited()


async def test_submission_repo_get_by_team_id_for_update_locks_row():
    """get_by_team_id_for_update формирует SELECT ... FOR UPDATE."""
    result = MagicMock()
    result.scalar_one_or_none.return_value = None

    session = AsyncMock()
    session.execute.return_value = result
    repo = SubmissionRepository(session)

    await repo.get_by_team_id_for_update(uuid.uuid4())

    stmt = session.execute.await_args.args[0]
    assert "FOR UPDATE" in str(stmt).upper()


# ------------------------------------------------------------------
# Тесты подключения репозитория в UnitOfWork
# ------------------------------------------------------------------


async def test_unit_of_work_registers_submission_repository_with_shared_session():
    """UnitOfWork инициализирует submissions репозиторием с общей сессией."""
    fake_session = MagicMock()
    fake_session.close = AsyncMock()
    fake_session.rollback = AsyncMock()

    uow = UnitOfWork()
    uow.session_factory = lambda: fake_session

    async with uow as entered:
        assert isinstance(entered.submissions, SubmissionRepository)
        assert entered.submissions.model is Submission
        assert entered.submissions.session is fake_session

    fake_session.close.assert_awaited_once()
