# Файл: backend/tests/test_export_services.py
"""Модульные тесты сервиса экспорта в Excel (SPEC 6.5)."""

import uuid
from datetime import datetime, timedelta, timezone
from io import BytesIO

import pytest
from openpyxl import load_workbook

from models.enums import ParticipantSpecialization
from models.submission import Submission
from services.export_services import (
    BASE_HEADERS,
    EXPORT_FILENAME,
    SOLO_TEAM_LABEL,
    ExportServices,
)
from tests.conftest import (
    FakeUnitOfWork,
    make_event,
    make_registration,
    make_team,
    make_user,
)
from utils.exceptions import EntityNotFoundError


def _read_sheet(data: bytes):
    """Прочитать активный лист из сгенерированного .xlsx."""
    workbook = load_workbook(BytesIO(data))
    worksheet = workbook.active
    rows = [
        ["" if value is None else value for value in row]
        for row in worksheet.iter_rows(values_only=True)
    ]
    return worksheet, rows


def _configure_repos(
    fake_uow: FakeUnitOfWork,
    *,
    event,
    teams=None,
    submissions=None,
    solos=None,
) -> None:
    """Настроить возвращаемые значения репозиториев FakeUnitOfWork."""
    fake_uow.events.find_one_or_none.return_value = event
    fake_uow.teams.get_by_event_id.return_value = teams or []
    fake_uow.submissions.get_by_event_id.return_value = submissions or []
    fake_uow.registrations.get_solo_participants.return_value = solos or []


async def test_export_event_excel_includes_team_members_submission_and_custom_fields(
    fake_uow: FakeUnitOfWork,
):
    """Отчет содержит команду, капитана, участников, сабмит и ответы анкеты."""
    event = make_event(
        title="О! Хакатон 2026",
        custom_fields_schema=[
            {
                "id": "tshirt",
                "label": "Размер футболки",
                "type": "select",
                "options": ["S", "M", "L"],
                "required": True,
            },
            {
                "id": "laptop",
                "label": "Ноутбук",
                "type": "text",
                "required": False,
            },
        ],
    )
    now = datetime.now(timezone.utc)
    captain = make_user(
        full_name="Иванов Иван",
        email="captain@sfu.ru",
        university="СФУ ИКИТ",
        study_group="КИ25-20Б",
        course=2,
        skills=["Python", "FastAPI"],
        specializations=[ParticipantSpecialization.BACKEND.value],
        telegram_username="captain_tg",
        github_url="https://github.com/captain",
    )
    member = make_user(
        full_name="Петрова Анна",
        email="member@sfu.ru",
        university="СФУ ИКИТ",
        study_group="КИ25-21Б",
        course=3,
        skills=["React", "Figma"],
        specializations=[
            ParticipantSpecialization.FRONTEND.value,
            ParticipantSpecialization.DESIGN.value,
        ],
        telegram_username="anna_tg",
        github_url="https://github.com/anna",
    )
    team = make_team(event, captain, name="Drill Flex")
    captain_reg = make_registration(
        captain,
        event,
        team_id=team.id,
        joined_team_at=now - timedelta(hours=1),
        custom_answers={"tshirt": "L", "laptop": "Да"},
    )
    member_reg = make_registration(
        member,
        event,
        team_id=team.id,
        joined_team_at=now,
        custom_answers={"tshirt": "M"},
    )
    # Намеренно кладем участника раньше капитана: сервис обязан вывести капитана первым.
    team.captain = captain
    team.members = [member_reg, captain_reg]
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
    _configure_repos(
        fake_uow,
        event=event,
        teams=[team],
        submissions=[submission],
    )

    service = ExportServices(fake_uow)
    data = await service.export_event_excel(event.id)

    assert isinstance(data, bytes) and data[:2] == b"PK"
    assert fake_uow.committed is False
    worksheet, rows = _read_sheet(data)

    assert worksheet.title == "О! Хакатон 2026"
    assert worksheet.freeze_panes == "A2"
    assert rows[0] == list(BASE_HEADERS) + ["Размер футболки", "Ноутбук"]
    assert len(rows) == 3

    captain_row = rows[1]
    assert captain_row[:15] == [
        "Drill Flex",
        "Иванов Иван",
        "Иванов Иван",
        "backend",
        "Python, FastAPI",
        "СФУ ИКИТ",
        "КИ25-20Б",
        2,
        "captain_tg",
        "captain@sfu.ru",
        "https://github.com/drill-flex/team-finder",
        "https://disk.yandex.ru/d/presentation2026",
        "https://teamfinder.ru",
        "L",
        "Да",
    ]

    member_row = rows[2]
    assert member_row[:15] == [
        "Drill Flex",
        "Иванов Иван",
        "Петрова Анна",
        "frontend, design",
        "React, Figma",
        "СФУ ИКИТ",
        "КИ25-21Б",
        3,
        "anna_tg",
        "member@sfu.ru",
        "https://github.com/drill-flex/team-finder",
        "https://disk.yandex.ru/d/presentation2026",
        "https://teamfinder.ru",
        "M",
        "",
    ]


async def test_export_event_excel_adds_solo_participants_and_extra_answer_columns(
    fake_uow: FakeUnitOfWork,
):
    """Одиночки попадают в отчет с меткой команды, а ответы вне схемы — в доп. столбцы."""
    event = make_event(
        custom_fields_schema={
            "fields": {
                "tshirt": {"label": "Размер футболки", "type": "select"},
                "idea": {"title": "Идея проекта"},
            }
        }
    )
    now = datetime.now(timezone.utc)
    solo = make_user(
        full_name="Сидоров Олег",
        email="solo@sfu.ru",
        university="СФУ ПИ",
        study_group="ПИ25-01Б",
        course="1",
        skills=["Go", "Docker"],
        specializations=[ParticipantSpecialization.BACKEND.value],
        telegram_username="oleg_tg",
        github_url="https://github.com/oleg",
    )
    solo_reg = make_registration(
        solo,
        event,
        custom_answers={
            "tshirt": "XL",
            "extra": "value",
            "multi": ["a", "b"],
            "flag": True,
        },
        registered_at=now,
    )
    _configure_repos(fake_uow, event=event, solos=[solo_reg])

    data = await ExportServices(fake_uow).export_event_to_excel(event.id)
    _, rows = _read_sheet(data)

    assert rows[0] == list(BASE_HEADERS) + [
        "Размер футболки",
        "Идея проекта",
        "extra",
        "multi",
        "flag",
    ]
    assert len(rows) == 2
    assert rows[1] == [
        SOLO_TEAM_LABEL,
        "",
        "Сидоров Олег",
        "backend",
        "Go, Docker",
        "СФУ ПИ",
        "ПИ25-01Б",
        1,
        "oleg_tg",
        "solo@sfu.ru",
        "https://github.com/oleg",
        "",
        "",
        "XL",
        "",
        "value",
        "a, b",
        "Да",
    ]


@pytest.mark.parametrize(
    ("schema", "expected"),
    [
        (
            [{"id": "tshirt", "label": "Размер футболки"}],
            [("tshirt", "Размер футболки")],
        ),
        (
            {"fields": [{"id": "laptop", "label": "Ноутбук"}]},
            [("laptop", "Ноутбук")],
        ),
        (
            {"custom_fields": [{"id": "food", "title": "Питание"}]},
            [("food", "Питание")],
        ),
        (
            {"fields": {"city": {"label": "Город"}}},
            [("city", "Город")],
        ),
        (
            {"team": {"label": "Команда мечты"}, "role": {"name": "Роль"}},
            [("team", "Команда мечты"), ("role", "Роль")],
        ),
        (
            {"id": "single", "label": "Одиночное поле"},
            [("single", "Одиночное поле")],
        ),
        (None, []),
    ],
)
def test_extract_custom_fields_supports_schema_variants(schema, expected):
    """Сервис понимает все форматы custom_fields_schema из фронтенда и документации."""
    assert ExportServices._extract_custom_fields(schema) == expected


def test_extract_custom_fields_generates_ids_and_skips_duplicates():
    """Поля без id получают fallback-id, дубликаты id не создают лишних столбцов."""
    schema = [
        {"label": "Без ID"},
        {"id": "tshirt", "label": "Первый"},
        {"id": "tshirt", "label": "Дубликат"},
    ]
    assert ExportServices._extract_custom_fields(schema) == [
        ("field_1", "Без ID"),
        ("tshirt", "Первый"),
    ]


async def test_export_event_excel_raises_when_event_not_found(
    fake_uow: FakeUnitOfWork,
):
    """Для несуществующего мероприятия выбрасывается EntityNotFoundError."""
    fake_uow.events.find_one_or_none.return_value = None
    event_id = uuid.uuid4()

    with pytest.raises(EntityNotFoundError):
        await ExportServices(fake_uow).export_event_excel(event_id)

    fake_uow.teams.get_by_event_id.assert_not_awaited()
    fake_uow.submissions.get_by_event_id.assert_not_awaited()
    fake_uow.registrations.get_solo_participants.assert_not_awaited()


async def test_export_event_excel_empty_event_returns_headers_only(
    fake_uow: FakeUnitOfWork,
):
    """Мероприятие без участников выгружается корректным файлом с одной строкой заголовков."""
    event = make_event(title="Hack/[2026]: Test?")
    _configure_repos(fake_uow, event=event)

    service = ExportServices(fake_uow)
    data = await service.generate_event_report(event.id)
    worksheet, rows = _read_sheet(data)

    assert service.get_export_filename() == EXPORT_FILENAME
    assert len(data) > 0
    assert rows == [list(BASE_HEADERS)]
    assert len(worksheet.title) <= 31
    assert all(char not in worksheet.title for char in "[]:*?/\\")


async def test_export_event_excel_includes_subsets_when_team_has_no_members(
    fake_uow: FakeUnitOfWork,
):
    """Команда без загруженных участников не теряет капитана и данные сабмита."""
    event = make_event()
    captain = make_user(full_name="Капитан Без Состава")
    team = make_team(event, captain, name="Solo Captain Team")
    team.members = []
    _configure_repos(fake_uow, event=event, teams=[team])

    data = await ExportServices(fake_uow).export_event_excel(event.id)
    _, rows = _read_sheet(data)

    assert len(rows) == 2
    assert rows[1][0] == "Solo Captain Team"
    assert rows[1][1] == "Капитан Без Состава"
    assert rows[1][2] == "Капитан Без Состава"
