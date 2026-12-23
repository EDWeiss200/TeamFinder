"""Сервис генерации Excel-отчета (.xlsx) для деканата и жюри (SPEC 6.5)."""

import asyncio
import json
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from io import BytesIO
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm.attributes import NO_VALUE

from utils.exceptions import EntityNotFoundError
from utils.uow import IUnitOfWork

EXPORT_FILENAME = "event_report.xlsx"
SOLO_TEAM_LABEL = "Без команды"

BASE_HEADERS: Tuple[str, ...] = (
    "Команда",
    "Капитан",
    "ФИО участника",
    "Специализации",
    "Навыки",
    "Вуз",
    "Группа",
    "Курс",
    "Telegram",
    "Email",
    "Ссылки на GitHub",
    "Презентацию",
    "Демо",
)

_FETCH_LIMIT = 100_000
_HEADER_FILL = PatternFill("solid", fgColor="0044FF")
_HEADER_FONT = Font(bold=True, color="FFFFFF", size=11)
_HEADER_ALIGNMENT = Alignment(horizontal="center", vertical="center", wrap_text=True)
_CELL_ALIGNMENT = Alignment(vertical="top", wrap_text=True)
_INVALID_SHEET_TITLE_RE = re.compile(r"[\[\]:*?/\\]")
_INVALID_SHEET_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")


def _loaded_relationship(obj: Any, attr: str, default: Any = None) -> Any:
    """Безопасно прочитать загруженную связь ORM, не вызывая ленивую загрузку."""
    if obj is None:
        return default

    state = sa_inspect(obj, raiseerr=False)
    if state is not None and hasattr(state, "attrs"):
        attr_state = state.attrs.get(attr)
        if attr_state is not None:
            value = attr_state.loaded_value
            if value is NO_VALUE:
                return default
            return value if value is not None else default

    value = getattr(obj, attr, default)
    return value if value is not None else default


def _datetime_sort_key(value: Optional[datetime]) -> float:
    """Вернуть стабильный числовой ключ сортировки для даты/времени."""
    if not isinstance(value, datetime):
        return float("inf")
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.timestamp()


def _registration_sort_key(registration: Any) -> Tuple[float, str]:
    """Детерминированный порядок регистраций: время регистрации, затем ID."""
    return (
        _datetime_sort_key(getattr(registration, "registered_at", None)),
        str(getattr(registration, "id", "")),
    )


def _team_sort_key(team: Any) -> Tuple[float, str]:
    """Детерминированный порядок команд: время создания, затем ID."""
    return (
        _datetime_sort_key(getattr(team, "created_at", None)),
        str(getattr(team, "id", "")),
    )


def _member_sort_key(registration: Any, captain_id: Any) -> Tuple[int, float, str]:
    """Порядок участников команды: капитан первым, затем время вступления и ID."""
    is_not_captain = 0 if getattr(registration, "user_id", None) == captain_id else 1
    joined_at = getattr(registration, "joined_team_at", None) or getattr(
        registration, "registered_at", None
    )
    return (
        is_not_captain,
        _datetime_sort_key(joined_at),
        str(getattr(registration, "id", "")),
    )


def _enum_value(value: Any) -> str:
    """Привести значение Enum/строку к строковому представлению."""
    raw = getattr(value, "value", value)
    return str(raw)


def _join_list(values: Optional[Iterable[Any]]) -> str:
    """Склеить список специализаций или навыков в читаемую строку."""
    if not values:
        return ""
    parts: List[str] = []
    for value in values:
        if value is None:
            continue
        text = _enum_value(value).strip()
        if text:
            parts.append(text)
    return ", ".join(parts)


def _format_custom_answer(value: Any) -> Any:
    """Привести ответ на кастомный вопрос к значению, пригодному для Excel."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Да" if value else "Нет"
    if isinstance(value, (list, tuple, set)):
        parts = [_format_custom_answer(item) for item in value]
        return ", ".join(str(part) for part in parts if part not in ("", None))
    if isinstance(value, dict):
        return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    if isinstance(value, str):
        return value
    return value


def _format_course(value: Any) -> Any:
    """Значение курса оставить числом для Excel, пустое значение — пустой строкой."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return str(value)
    if isinstance(value, (int, float)):
        return value
    text = str(value).strip()
    if not text:
        return ""
    try:
        return int(text)
    except ValueError:
        return text


def _user_full_name(user: Any) -> str:
    """Получить ФИО пользователя с разумным fallback на никнейм или email."""
    if user is None:
        return ""
    for attr in ("full_name", "nickname", "email"):
        value = getattr(user, attr, None)
        if value is not None and str(value).strip():
            return str(value).strip()
    return ""


def _resolve_member_user(registration: Any, captain: Any) -> Any:
    """Получить пользователя регистрации, используя загруженного капитана как fallback."""
    user = _loaded_relationship(registration, "user")
    if user is not None:
        return user
    if captain is not None and getattr(registration, "user_id", None) == getattr(
        captain, "id", None
    ):
        return captain
    return None


def _sanitize_sheet_title(title: Any) -> str:
    """Сформировать корректное имя листа Excel (до 31 символа, без запрещенных знаков)."""
    clean = _INVALID_SHEET_TITLE_RE.sub(" ", str(title or ""))
    clean = _INVALID_SHEET_CHARS_RE.sub("", clean)
    clean = clean.strip().strip("'").strip()
    if not clean:
        clean = "Участники"
    return clean[:31]


@dataclass(slots=True)
class _ParticipantRow:
    """Строка выгрузки: участник команды или одиночка."""

    team_name: str
    captain_name: str
    user: Any
    registration: Any = None
    submission: Any = None


class ExportServices:
    """Сервис выгрузки участников мероприятия в Excel-файл."""

    def __init__(self, uow: IUnitOfWork) -> None:
        self.uow = uow

    # ------------------------------------------------------------------
    # Публичные методы
    # ------------------------------------------------------------------

    @staticmethod
    def get_export_filename() -> str:
        """Вернуть стандартное имя скачиваемого файла отчета."""
        return EXPORT_FILENAME

    async def export_event_excel(self, event_id: uuid.UUID) -> bytes:
        """Сгенерировать .xlsx-отчет по всем участникам мероприятия.

        В выгрузку попадают все команды с участниками и одиночки без команды.
        Для каждой команды подтягивается ее сабмит (GitHub, презентация, демо),
        а для каждого участника — ответы на кастомные вопросы анкеты.
        """
        async with self.uow:
            event = await self.uow.events.find_one_or_none(id=event_id)
            if event is None:
                raise EntityNotFoundError(f"Мероприятие с ID {event_id} не найдено")

            return await self._export_event_for_open_uow(event, event_id)

    async def _export_event_for_open_uow(
        self, event: Any, event_id: uuid.UUID
    ) -> bytes:
        """Собрать и отрендерить Excel-отчет для загруженного события в открытом UoW."""
        raw_teams = await self.uow.teams.get_by_event_id(
            event_id=event_id,
            limit=_FETCH_LIMIT,
            offset=0,
        )
        raw_submissions = await self.uow.submissions.get_by_event_id(event_id)
        raw_solos = await self.uow.registrations.get_solo_participants(
            event_id=event_id,
            limit=_FETCH_LIMIT,
            offset=0,
        )

        teams = list(raw_teams) if isinstance(raw_teams, (list, tuple)) else []
        submissions = (
            list(raw_submissions) if isinstance(raw_submissions, (list, tuple)) else []
        )
        solos = list(raw_solos) if isinstance(raw_solos, (list, tuple)) else []

        rows = self._collect_participant_rows(teams, solos, submissions)
        schema_fields = self._extract_custom_fields(
            getattr(event, "custom_fields_schema", None)
        )
        custom_fields = self._merge_custom_fields(schema_fields, rows)
        headers = list(BASE_HEADERS) + [label for _, label in custom_fields]
        table_rows = [self._build_row_values(row, custom_fields) for row in rows]
        sheet_title = _sanitize_sheet_title(getattr(event, "title", None))

        # Генерация книги openpyxl — CPU-операция, выносим из event loop.
        return await asyncio.to_thread(
            self._render_workbook_bytes,
            sheet_title,
            headers,
            table_rows,
        )

    async def export_event_to_excel(self, event_id: uuid.UUID) -> bytes:
        """Псевдоним метода export_event_excel для роутера организатора."""
        return await self.export_event_excel(event_id)

    async def generate_event_report(self, event_id: uuid.UUID) -> bytes:
        """Псевдоним метода export_event_excel для вызовов из панели организатора."""
        return await self.export_event_excel(event_id)

    # ------------------------------------------------------------------
    # Сбор данных
    # ------------------------------------------------------------------

    @staticmethod
    def _collect_participant_rows(
        teams: Sequence[Any],
        solos: Sequence[Any],
        submissions: Sequence[Any],
    ) -> List[_ParticipantRow]:
        """Собрать упорядоченный список строк отчета из команд и одиночек."""
        submission_by_team: Dict[Any, Any] = {}
        for submission in submissions:
            team_id = getattr(submission, "team_id", None)
            if team_id is not None and team_id not in submission_by_team:
                submission_by_team[team_id] = submission

        rows: List[_ParticipantRow] = []
        seen_registration_ids: set[Any] = set()

        sorted_teams = sorted(
            (team for team in teams if team is not None),
            key=_team_sort_key,
        )
        for team in sorted_teams:
            team_name = str(getattr(team, "name", "") or "")
            captain = _loaded_relationship(team, "captain")
            raw_members = _loaded_relationship(team, "members", []) or []
            members = [member for member in raw_members if member is not None]
            team_id = getattr(team, "id", None)
            submission = submission_by_team.get(team_id)

            captain_id = getattr(team, "captain_id", None)
            captain_name = _user_full_name(captain)
            if not captain_name:
                for member in members:
                    if getattr(member, "user_id", None) == captain_id:
                        captain_name = _user_full_name(
                            _resolve_member_user(member, captain)
                        )
                        break

            if not members:
                if captain is not None:
                    rows.append(
                        _ParticipantRow(
                            team_name=team_name,
                            captain_name=captain_name,
                            user=captain,
                            submission=submission,
                        )
                    )
                continue

            for member in sorted(
                members,
                key=lambda registration: _member_sort_key(registration, captain_id),
            ):
                registration_id = getattr(member, "id", None)
                if registration_id is not None:
                    if registration_id in seen_registration_ids:
                        continue
                    seen_registration_ids.add(registration_id)

                user = _resolve_member_user(member, captain)
                if user is None:
                    continue
                rows.append(
                    _ParticipantRow(
                        team_name=team_name,
                        captain_name=captain_name,
                        user=user,
                        registration=member,
                        submission=submission,
                    )
                )

        sorted_solos = sorted(
            (registration for registration in solos if registration is not None),
            key=_registration_sort_key,
        )
        for registration in sorted_solos:
            registration_id = getattr(registration, "id", None)
            if registration_id is not None:
                if registration_id in seen_registration_ids:
                    continue
                seen_registration_ids.add(registration_id)

            user = _loaded_relationship(registration, "user")
            if user is None:
                continue
            rows.append(
                _ParticipantRow(
                    team_name=SOLO_TEAM_LABEL,
                    captain_name="",
                    user=user,
                    registration=registration,
                )
            )

        return rows

    # ------------------------------------------------------------------
    # Кастомные вопросы анкеты
    # ------------------------------------------------------------------

    @staticmethod
    def _normalize_fields_container(container: Any) -> List[Any]:
        """Привести контейнер полей схемы (list/dict) к списку словарей."""
        if isinstance(container, list):
            return container
        if isinstance(container, dict):
            normalized: List[Any] = []
            for key, value in container.items():
                if isinstance(value, dict):
                    normalized.append({"id": key, **value})
                else:
                    normalized.append({"id": key, "label": str(value)})
            return normalized
        return []

    @classmethod
    def _extract_custom_fields(
        cls,
        schema: Any,
    ) -> List[Tuple[str, str]]:
        """Извлечь из custom_fields_schema упорядоченные пары (id поля, заголовок)."""
        if not schema:
            return []

        raw_fields: List[Any]
        if isinstance(schema, list):
            raw_fields = schema
        elif isinstance(schema, dict):
            if "fields" in schema and isinstance(schema["fields"], (list, dict)):
                raw_fields = cls._normalize_fields_container(schema["fields"])
            elif "custom_fields" in schema and isinstance(
                schema["custom_fields"], (list, dict)
            ):
                raw_fields = cls._normalize_fields_container(schema["custom_fields"])
            elif any(key in schema for key in ("id", "name", "key")) and any(
                key in schema for key in ("label", "title")
            ):
                raw_fields = [schema]
            else:
                raw_fields = cls._normalize_fields_container(schema)
        else:
            return []

        fields: List[Tuple[str, str]] = []
        seen_ids: set[str] = set()
        for index, raw in enumerate(raw_fields):
            if not isinstance(raw, dict):
                continue
            raw_id = raw.get("id") or raw.get("name") or raw.get("key")
            field_id = str(raw_id).strip() if raw_id is not None else ""
            if not field_id:
                field_id = f"field_{index + 1}"
            if field_id in seen_ids:
                continue
            seen_ids.add(field_id)

            raw_label = (
                raw.get("label") or raw.get("title") or raw.get("name") or field_id
            )
            label = str(raw_label).strip() or field_id
            fields.append((field_id, label))

        return fields

    @staticmethod
    def _merge_custom_fields(
        schema_fields: Sequence[Tuple[str, str]],
        rows: Sequence[_ParticipantRow],
    ) -> List[Tuple[str, str]]:
        """Дополнить поля схемы ключами ответов, не описанными в схеме."""
        merged = list(schema_fields)
        known_ids = {field_id for field_id, _ in merged}

        for row in rows:
            answers = getattr(row.registration, "custom_answers", None)
            if not isinstance(answers, dict):
                continue
            for key in answers:
                key_str = str(key)
                if key_str in known_ids:
                    continue
                known_ids.add(key_str)
                merged.append((key_str, key_str))

        return merged

    # ------------------------------------------------------------------
    # Формирование значений и рендер книги
    # ------------------------------------------------------------------

    @staticmethod
    def _build_row_values(
        row: _ParticipantRow,
        custom_fields: Sequence[Tuple[str, str]],
    ) -> List[Any]:
        """Сформировать значения ячеек одной строки отчета."""
        user = row.user
        submission = row.submission
        answers = getattr(row.registration, "custom_answers", None)
        if not isinstance(answers, dict):
            answers = {}

        submission_github = (
            getattr(submission, "github_url", None) if submission is not None else None
        )
        github_url = submission_github or getattr(user, "github_url", None) or ""
        presentation_url = (
            getattr(submission, "presentation_url", None)
            if submission is not None
            else None
        )
        demo_url = (
            getattr(submission, "demo_url", None) if submission is not None else None
        )
        telegram = getattr(user, "telegram_username", None) or ""

        values: List[Any] = [
            row.team_name,
            row.captain_name,
            _user_full_name(user),
            _join_list(getattr(user, "specializations", None)),
            _join_list(getattr(user, "skills", None)),
            getattr(user, "university", None) or "",
            getattr(user, "study_group", None) or "",
            _format_course(getattr(user, "course", None)),
            str(telegram),
            getattr(user, "email", None) or "",
            str(github_url or ""),
            str(presentation_url or ""),
            str(demo_url or ""),
        ]

        for field_id, _ in custom_fields:
            values.append(_format_custom_answer(answers.get(field_id)))

        return values

    @staticmethod
    def _render_workbook_bytes(
        sheet_title: str,
        headers: Sequence[str],
        rows: Sequence[Sequence[Any]],
    ) -> bytes:
        """Собрать книгу openpyxl со стилями и вернуть ее содержимое в виде bytes."""
        workbook = Workbook()
        worksheet = workbook.active
        worksheet.title = sheet_title

        worksheet.append(list(headers))
        for cell in worksheet[1]:
            cell.fill = _HEADER_FILL
            cell.font = _HEADER_FONT
            cell.alignment = _HEADER_ALIGNMENT

        for row_values in rows:
            worksheet.append(list(row_values))

        for row in worksheet.iter_rows(min_row=2, max_row=worksheet.max_row):
            for cell in row:
                cell.alignment = _CELL_ALIGNMENT

        max_column = max(worksheet.max_column, 1)
        max_row = worksheet.max_row

        for column_index in range(1, max_column + 1):
            column_letter = get_column_letter(column_index)
            max_length = 0
            for cell in worksheet[column_letter]:
                value = cell.value
                if value is None:
                    continue
                for line in str(value).splitlines() or [""]:
                    max_length = max(max_length, len(line))
            width = min(max(max_length + 2, 10), 50)
            worksheet.column_dimensions[column_letter].width = width

        worksheet.freeze_panes = "A2"
        if max_column >= 1 and max_row >= 1:
            worksheet.auto_filter.ref = f"A1:{get_column_letter(max_column)}{max_row}"
        if max_row >= 1:
            worksheet.row_dimensions[1].height = 24

        buffer = BytesIO()
        workbook.save(buffer)
        workbook.close()
        return buffer.getvalue()
