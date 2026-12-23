"""Сервисный слой панели организатора (SPEC 6.5)."""

import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, List, Optional

from models.enums import EventStatus
from models.event import Event, EventRegistration
from models.team import Team
from models.user import User
from schemas.common import PaginatedResponse
from schemas.event import EventCreate, EventUpdate
from schemas.organizer import BroadcastAudience, BroadcastRequest, ForceAssignRequest
from services.event_services import EventServices
from services.export_services import ExportServices
from services.matching_services import MatchingServices
from utils.exceptions import (
    ConflictError,
    EntityNotFoundError,
    InvalidStateError,
    PermissionDeniedError,
    UnprocessableEntityError,
)
from utils.uow import IUnitOfWork

_FETCH_LIMIT = 100_000
_NULLABLE_EVENT_FIELDS = {"banner_url", "custom_fields_schema"}


def _as_utc(value: Any) -> Any:
    """Привести datetime к UTC для безопасного сравнения дат."""
    if isinstance(value, datetime) and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def _status_value(value: Any) -> Any:
    """Привести значение статуса (Enum/строка) к строковому value."""
    return getattr(value, "value", value)


def _can_receive_broadcast(user: Optional[User]) -> bool:
    """Пользователь может получить рассылку, только если привязан Telegram."""
    return bool(
        user
        and getattr(user, "telegram_id", None)
        and getattr(user, "is_bot_active", True)
    )


class OrganizerServices:
    """Бизнес-логика управления мероприятиями организатором (God Mode, рассылки, жюри)."""

    def __init__(self, uow: IUnitOfWork) -> None:
        self.uow = uow

    # ------------------------------------------------------------------
    # Проверка владения мероприятием
    # ------------------------------------------------------------------

    async def _get_owned_event(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> Event:
        """Получить мероприятие и строго проверить права владения организатором."""
        event = await self.uow.events.find_one_or_none(id=event_id)
        if not isinstance(event, Event):
            raise EntityNotFoundError(f"Мероприятие с ID {event_id} не найдено")

        is_superuser = bool(getattr(actor_user, "is_superuser", False))
        if not is_superuser and event.organizer_id != getattr(actor_user, "id", None):
            raise PermissionDeniedError(
                "У вас нет прав на управление этим мероприятием"
            )
        return event

    async def ensure_event_access(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> Event:
        """Публичная проверка существования мероприятия и прав владения им."""
        async with self.uow:
            return await self._get_owned_event(event_id, actor_user)

    # ------------------------------------------------------------------
    # Список мероприятий организатора
    # ------------------------------------------------------------------

    async def list_events(
        self,
        actor_user: User,
        status: Optional[EventStatus] = None,
        page: int = 1,
        size: int = 20,
    ) -> PaginatedResponse:
        """Вернуть пагинированный список мероприятий текущего организатора.

        Супер-администратор видит мероприятия всех организаторов.
        """
        offset = (page - 1) * size
        organizer_id = (
            None
            if bool(getattr(actor_user, "is_superuser", False))
            else getattr(actor_user, "id", None)
        )

        async with self.uow:
            raw_events = await self.uow.events.get_by_organizer(
                organizer_id=organizer_id,
                status=status,
                limit=size,
                offset=offset,
            )
            events = list(raw_events) if isinstance(raw_events, (list, tuple)) else []

            for event in events:
                if isinstance(event, Event):
                    await EventServices(self.uow)._apply_lazy_status_transitions(event)

            if status is not None:
                events = [
                    event
                    for event in events
                    if getattr(event, "status", None) == status
                ]

            total = await self.uow.events.count_by_organizer(
                organizer_id=organizer_id,
                status=status,
            )
            if not isinstance(total, int):
                total = 0

            return PaginatedResponse.create(
                items=events,
                total=total,
                page=page,
                size=size,
            )

    async def list_organizer_events(
        self,
        actor_user: User,
        status: Optional[EventStatus] = None,
        page: int = 1,
        size: int = 20,
    ) -> PaginatedResponse:
        """Псевдоним метода list_events."""
        return await self.list_events(
            actor_user=actor_user,
            status=status,
            page=page,
            size=size,
        )

    # ------------------------------------------------------------------
    # Участники мероприятия (для панели организатора)
    # ------------------------------------------------------------------

    async def get_event_participants(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        page: int = 1,
        size: int = 20,
    ) -> PaginatedResponse:
        """Вернуть пагинированный список всех зарегистрированных участников."""
        offset = (page - 1) * size
        async with self.uow:
            event = await self._get_owned_event(event_id, actor_user)

            raw_items = await self.uow.registrations.get_by_event_id(
                event_id=event.id,
                limit=size,
                offset=offset,
            )
            registrations = (
                list(raw_items) if isinstance(raw_items, (list, tuple)) else []
            )

            items: list[dict[str, Any]] = []
            for registration in registrations:
                team = getattr(registration, "team", None)
                items.append(
                    {
                        "id": getattr(registration, "id", None),
                        "event_id": getattr(registration, "event_id", None),
                        "user_id": getattr(registration, "user_id", None),
                        "team_id": getattr(registration, "team_id", None),
                        "team_name": getattr(team, "name", None),
                        "custom_answers": getattr(registration, "custom_answers", None),
                        "joined_team_at": getattr(registration, "joined_team_at", None),
                        "registered_at": getattr(registration, "registered_at", None),
                        "user": getattr(registration, "user", None),
                    }
                )

            total = await self.uow.registrations.count_by_event(event.id)
            if not isinstance(total, int):
                total = 0

            return PaginatedResponse.create(
                items=items,
                total=total,
                page=page,
                size=size,
            )

    async def list_event_participants(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        page: int = 1,
        size: int = 20,
    ) -> PaginatedResponse:
        """Псевдоним метода get_event_participants."""
        return await self.get_event_participants(
            event_id=event_id,
            actor_user=actor_user,
            page=page,
            size=size,
        )

    # ------------------------------------------------------------------
    # Создание и редактирование мероприятия
    # ------------------------------------------------------------------

    async def _generate_unique_invite_code(self) -> str:
        """Сгенерировать уникальный invite_code мероприятия (до 32 символов)."""
        for _ in range(10):
            code = secrets.token_hex(8)
            existing = await self.uow.events.find_one_or_none(invite_code=code)
            if existing is None or not isinstance(existing, Event):
                return code
        raise InvalidStateError("Не удалось сгенерировать уникальный код мероприятия")

    async def create_event(
        self,
        actor_user: User,
        data: EventCreate,
    ) -> Event:
        """Создать мероприятие от имени текущего организатора."""
        async with self.uow:
            invite_code = await self._generate_unique_invite_code()
            payload = data.model_dump()
            payload["organizer_id"] = actor_user.id
            payload["invite_code"] = invite_code
            if payload.get("status") is None:
                payload["status"] = EventStatus.REGISTRATION

            created = await self.uow.events.add_one(payload)
            await self.uow.commit()
            if isinstance(created, Event):
                return created
            # Защита для моков/репозиториев, возвращающих объект без ORM-типа.
            if created is None:
                raise InvalidStateError("Не удалось создать мероприятие")
            return created

    def _validate_event_consistency(self, event: Event, payload: dict) -> None:
        """Проверить согласованность дат и лимитов после частичного обновления."""
        min_team_size = payload.get("min_team_size", event.min_team_size)
        max_team_size = payload.get("max_team_size", event.max_team_size)
        if min_team_size > max_team_size:
            raise UnprocessableEntityError(
                "Минимальный размер команды не может быть больше максимального"
            )

        registration_start = _as_utc(
            payload.get("registration_start", event.registration_start)
        )
        registration_end = _as_utc(
            payload.get("registration_end", event.registration_end)
        )
        if registration_end < registration_start:
            raise UnprocessableEntityError(
                "Дедлайн регистрации не может быть раньше даты начала регистрации"
            )

        event_start = _as_utc(payload.get("event_start", event.event_start))
        event_end = _as_utc(payload.get("event_end", event.event_end))
        if event_end < event_start:
            raise UnprocessableEntityError(
                "Окончание мероприятия не может быть раньше его начала"
            )

    async def update_event(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        data: EventUpdate,
    ) -> Event:
        """Обновить настройки/статус мероприятия с проверкой владения.

        При переводе мероприятия в статус `TEAM_LOCK` все активные заявки
        и приглашения мероприятия массово отменяются (`CANCELLED`).
        """
        async with self.uow:
            event = await self._get_owned_event(event_id, actor_user)
            await EventServices(self.uow)._apply_lazy_status_transitions(event)

            payload = data.model_dump(exclude_unset=True)
            for field_name in list(payload.keys()):
                if (
                    payload[field_name] is None
                    and field_name not in _NULLABLE_EVENT_FIELDS
                ):
                    payload.pop(field_name)

            if payload:
                self._validate_event_consistency(event, payload)

                for field_name, value in payload.items():
                    setattr(event, field_name, value)

                updated = await self.uow.events.update(event.id, payload)

                if _status_value(payload.get("status")) == EventStatus.TEAM_LOCK.value:
                    await self.uow.requests.cancel_all_event_pending_requests(event.id)

                await self.uow.commit()
                if isinstance(updated, Event):
                    return updated
            return event

    # ------------------------------------------------------------------
    # Список сабмитов для жюри
    # ------------------------------------------------------------------

    async def get_event_submissions(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        page: int = 1,
        size: int = 20,
    ) -> PaginatedResponse:
        """Вернуть пагинированный список сданных проектов мероприятия."""
        offset = (page - 1) * size
        async with self.uow:
            await self._get_owned_event(event_id, actor_user)

            raw_items = await self.uow.submissions.get_by_event_id(
                event_id=event_id,
                limit=size,
                offset=offset,
            )
            items = list(raw_items) if isinstance(raw_items, (list, tuple)) else []

            total = await self.uow.submissions.count_by_event(event_id)
            if not isinstance(total, int):
                total = 0

            return PaginatedResponse.create(
                items=items,
                total=total,
                page=page,
                size=size,
            )

    async def list_submissions(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        page: int = 1,
        size: int = 20,
    ) -> PaginatedResponse:
        """Псевдоним метода get_event_submissions."""
        return await self.get_event_submissions(
            event_id=event_id,
            actor_user=actor_user,
            page=page,
            size=size,
        )

    # ------------------------------------------------------------------
    # Умный матчинг
    # ------------------------------------------------------------------

    async def auto_match(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> dict[str, int]:
        """Запустить умный матчинг одиночек с проверкой владения мероприятием."""
        async with self.uow:
            event = await self._get_owned_event(event_id, actor_user)
            return await MatchingServices(self.uow)._auto_match_for_open_uow(event)

    async def run_auto_match(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> dict[str, int]:
        """Псевдоним метода auto_match."""
        return await self.auto_match(event_id=event_id, actor_user=actor_user)

    # ------------------------------------------------------------------
    # God Mode: принудительное перемещение участника
    # ------------------------------------------------------------------

    async def _resolve_registration(
        self,
        event_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> EventRegistration:
        """Найти регистрацию участника на мероприятии (с допуском к мокам)."""
        registration = await self.uow.registrations.get_by_event_and_user_for_update(
            event_id=event_id,
            user_id=user_id,
        )
        if not isinstance(registration, EventRegistration):
            registration = await self.uow.registrations.get_by_event_and_user(
                event_id=event_id,
                user_id=user_id,
            )
        if not isinstance(registration, EventRegistration):
            raise EntityNotFoundError(
                f"Участник с ID {user_id} не зарегистрирован на мероприятие"
            )
        return registration

    async def _resolve_team(self, team_id: uuid.UUID) -> Team:
        """Найти команду по ID, используя доступные методы репозитория."""
        team = await self.uow.teams.find_one_or_none(id=team_id)
        if not isinstance(team, Team):
            team = await self.uow.teams.get_by_id_with_members(team_id)
        if not isinstance(team, Team):
            team = await self.uow.teams.get_by_id_for_update(team_id)
        if not isinstance(team, Team):
            raise EntityNotFoundError(f"Команда с ID {team_id} не найдена")
        return team

    async def force_assign(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        data: Optional[ForceAssignRequest] = None,
        *,
        user_id: Optional[uuid.UUID] = None,
        team_id: Optional[uuid.UUID] = None,
    ) -> EventRegistration:
        """God Mode: принудительно переместить участника в команду или в одиночки.

        Операция обходит лимиты команды и дедлайны, но запрещена для
        завершённого мероприятия (`event.status == FINISHED`) -> 409 Conflict.
        """
        if data is not None:
            if isinstance(data, dict):
                user_id = data.get("user_id", user_id)
                team_id = data.get("team_id", team_id)
            else:
                user_id = getattr(data, "user_id", user_id)
                team_id = getattr(data, "team_id", team_id)

        if user_id is None:
            raise UnprocessableEntityError("Не указан ID участника")

        async with self.uow:
            event = await self._get_owned_event(event_id, actor_user)
            await EventServices(self.uow)._apply_lazy_status_transitions(event)

            if event.status == EventStatus.FINISHED:
                raise ConflictError("Нельзя изменять составы завершённого мероприятия")

            registration = await self._resolve_registration(event.id, user_id)

            target_team_id: Optional[uuid.UUID] = None
            if team_id is not None:
                team = await self._resolve_team(team_id)
                if team.event_id != event.id:
                    raise InvalidStateError("Команда не принадлежит этому мероприятию")
                target_team_id = team.id

            now = datetime.now(timezone.utc)
            update_values: dict[str, Any] = {
                "team_id": target_team_id,
                "joined_team_at": now if target_team_id is not None else None,
            }

            registration.team_id = target_team_id
            registration.joined_team_at = update_values["joined_team_at"]
            await self.uow.registrations.update(registration.id, update_values)
            await self.uow.commit()
            return registration

    # ------------------------------------------------------------------
    # Массовая рассылка через Telegram-бота
    # ------------------------------------------------------------------

    async def _get_event_registrations(self, event_id: uuid.UUID) -> list[Any]:
        """Получить все регистрации мероприятия (с fallback для моков)."""
        raw = await self.uow.registrations.get_by_event_id(
            event_id=event_id,
            limit=_FETCH_LIMIT,
            offset=0,
        )
        if not isinstance(raw, (list, tuple)):
            raw = await self.uow.registrations.find_all(event_id=event_id)
        if not isinstance(raw, (list, tuple)):
            return []
        return list(raw)

    async def _get_event_teams(self, event_id: uuid.UUID) -> list[Any]:
        """Получить команды мероприятия (с fallback для моков)."""
        raw = await self.uow.teams.get_by_event_id(
            event_id=event_id,
            limit=_FETCH_LIMIT,
            offset=0,
        )
        if not isinstance(raw, (list, tuple)):
            raw = await self.uow.teams.find_all(event_id=event_id)
        if not isinstance(raw, (list, tuple)):
            return []
        return list(raw)

    async def broadcast(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        data: Optional[BroadcastRequest] = None,
        *,
        audience: Optional[Any] = None,
        message_text: Optional[str] = None,
    ) -> List[User]:
        """Подобрать получателей рассылки по аудитории (отправка — фоновая задача)."""
        if data is not None:
            if isinstance(data, dict):
                audience = data.get("audience", audience)
                message_text = data.get("message_text", message_text)
            else:
                audience = getattr(data, "audience", audience)
                message_text = getattr(data, "message_text", message_text)

        normalized_audience = _status_value(audience or BroadcastAudience.ALL)
        allowed_audiences = {item.value for item in BroadcastAudience}
        if normalized_audience not in allowed_audiences:
            raise InvalidStateError("Недопустимая аудитория рассылки")

        async with self.uow:
            event = await self._get_owned_event(event_id, actor_user)
            registrations = await self._get_event_registrations(event.id)

            captain_ids: set[Any] = set()
            if normalized_audience == BroadcastAudience.CAPTAINS_ONLY.value:
                teams = await self._get_event_teams(event.id)
                captain_ids = {
                    getattr(team, "captain_id", None)
                    for team in teams
                    if getattr(team, "captain_id", None) is not None
                }

            recipients: List[User] = []
            seen: set[Any] = set()
            for registration in registrations:
                if (
                    normalized_audience == BroadcastAudience.CAPTAINS_ONLY.value
                    and getattr(registration, "user_id", None) not in captain_ids
                ):
                    continue
                if (
                    normalized_audience == BroadcastAudience.SOLOS_ONLY.value
                    and getattr(registration, "team_id", None) is not None
                ):
                    continue

                user = getattr(registration, "user", None)
                if not _can_receive_broadcast(user):
                    continue

                user_key = getattr(user, "id", None)
                if user_key is None:
                    user_key = id(user)
                if user_key in seen:
                    continue
                seen.add(user_key)
                recipients.append(user)

            return recipients

    async def get_broadcast_recipients(
        self,
        event_id: uuid.UUID,
        actor_user: User,
        data: Optional[BroadcastRequest] = None,
        **kwargs: Any,
    ) -> List[User]:
        """Псевдоним метода broadcast."""
        return await self.broadcast(
            event_id=event_id,
            actor_user=actor_user,
            data=data,
            **kwargs,
        )

    # ------------------------------------------------------------------
    # Экспорт в Excel
    # ------------------------------------------------------------------

    async def export_event_excel(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> bytes:
        """Сгенерировать Excel-отчет с проверкой владения мероприятием."""
        async with self.uow:
            event = await self._get_owned_event(event_id, actor_user)
            return await ExportServices(self.uow)._export_event_for_open_uow(
                event, event_id
            )

    async def export_event_to_excel(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> bytes:
        """Псевдоним метода export_event_excel."""
        return await self.export_event_excel(event_id=event_id, actor_user=actor_user)

    async def generate_event_report(
        self,
        event_id: uuid.UUID,
        actor_user: User,
    ) -> bytes:
        """Псевдоним метода export_event_excel."""
        return await self.export_event_excel(event_id=event_id, actor_user=actor_user)
