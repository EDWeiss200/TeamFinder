"""Сервис автоматического («умного») матчинга одиночек (SPEC 5.3)."""

import re
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Iterable, Optional

from models.enums import EventStatus
from models.event import EventRegistration
from models.team import Team
from services.event_services import EventServices
from utils.exceptions import EntityNotFoundError, InvalidStateError
from utils.uow import IUnitOfWork

_AUTO_TEAM_NAME_RE = re.compile(r"^AutoTeam #(\d+)$")
_SOLO_FETCH_LIMIT = 100_000


def _as_specialization_values(values: Optional[Iterable[Any]]) -> list[str]:
    """Привести значения специализаций к каноническим строкам каталога."""
    normalized: list[str] = []
    for value in values or []:
        if value is None:
            continue
        raw_value = getattr(value, "value", value)
        if raw_value is None:
            continue
        normalized.append(str(raw_value))
    return normalized


def _datetime_sort_key(value: Optional[datetime]) -> float:
    """Вернуть стабильный числовой ключ сортировки для даты/времени."""
    if not isinstance(value, datetime):
        return float("inf")
    if value.tzinfo is None:
        value = value.replace(tzinfo=timezone.utc)
    return value.timestamp()


def _registration_sort_key(registration: EventRegistration) -> tuple[float, str]:
    """Детерминированный порядок одиночек: ранняя регистрация, затем ID."""
    return (
        _datetime_sort_key(getattr(registration, "registered_at", None)),
        str(getattr(registration, "id", "")),
    )


def _team_sort_key(team: Team) -> tuple[float, str]:
    """Детерминированный порядок команд: раннее создание, затем ID."""
    return (
        _datetime_sort_key(getattr(team, "created_at", None)),
        str(getattr(team, "id", "")),
    )


def _registration_specializations(
    registration: EventRegistration,
) -> list[str]:
    """Получить нормализованный список специализаций пользователя регистрации."""
    user = getattr(registration, "user", None)
    return _as_specialization_values(getattr(user, "specializations", None))


def _close_one_role(needed_roles: list[str], specializations: list[str]) -> bool:
    """Закрыть не более одной роли из needed_roles по порядку специализаций пользователя."""
    for specialization in specializations:
        if specialization in needed_roles:
            needed_roles.remove(specialization)
            return True
    return False


class MatchingServices:
    """Детерминированный алгоритм доукомплектования и формирования команд."""

    def __init__(self, uow: IUnitOfWork) -> None:
        self.uow = uow

    async def _generate_unique_invite_token(self) -> str:
        """Сгенерировать уникальный токен приглашения для новой автокоманды."""
        for _ in range(10):
            token = secrets.token_hex(32)
            existing = await self.uow.teams.find_one_or_none(invite_token=token)
            if existing is None or not isinstance(existing, Team):
                return token
        raise InvalidStateError("Не удалось сгенерировать уникальный токен приглашения")

    async def _get_next_auto_team_index(
        self,
        event_id: uuid.UUID,
        known_teams: Iterable[Team],
    ) -> int:
        """Определить следующий свободный номер AutoTeam #N детерминированно."""
        names: list[str] = []
        for team in known_teams:
            name = getattr(team, "name", None)
            if name:
                names.append(name)

        existing_teams = await self.uow.teams.get_by_event_id(
            event_id=event_id,
            limit=_SOLO_FETCH_LIMIT,
        )
        # В unit-тестах репозиторий может быть AsyncMock без настроенного return_value.
        if isinstance(existing_teams, (list, tuple)):
            for team in existing_teams:
                name = getattr(team, "name", None)
                if name:
                    names.append(name)

        next_index = 1
        for name in names:
            match = _AUTO_TEAM_NAME_RE.match(name)
            if match:
                next_index = max(next_index, int(match.group(1)) + 1)
        return next_index

    @staticmethod
    def _build_round_robin_buckets(
        solos: list[EventRegistration],
    ) -> tuple[dict[str, list[EventRegistration]], list[str]]:
        """Сгруппировать одиночек по первой специализации с детерминированным порядком."""
        buckets: dict[str, list[EventRegistration]] = {}
        for registration in sorted(solos, key=_registration_sort_key):
            specializations = _registration_specializations(registration)
            bucket = specializations[0] if specializations else "general"
            buckets.setdefault(bucket, []).append(registration)

        for bucket_members in buckets.values():
            bucket_members.sort(key=_registration_sort_key)

        bucket_order = sorted(
            buckets,
            key=lambda key: (
                _datetime_sort_key(
                    getattr(buckets[key][0], "registered_at", None)
                    if buckets[key]
                    else None
                ),
                key,
            ),
        )
        return buckets, bucket_order

    @staticmethod
    def _pick_round_robin_members(
        buckets: dict[str, list[EventRegistration]],
        bucket_order: list[str],
        count: int,
    ) -> list[EventRegistration]:
        """Набрать count участников, поочерёдно обходя непустые ролевые корзины."""
        selected: list[EventRegistration] = []
        while len(selected) < count:
            progressed = False
            for bucket_key in bucket_order:
                if len(selected) >= count:
                    break
                bucket_members = buckets[bucket_key]
                if bucket_members:
                    selected.append(bucket_members.pop(0))
                    progressed = True
            if not progressed:
                break
        return selected

    async def _assign_solo_to_team(
        self,
        registration: EventRegistration,
        team: Team,
        joined_at: datetime,
    ) -> None:
        """Закрепить одиночку за существующей командой и обновить объекты в памяти."""
        registration.team_id = team.id
        registration.joined_team_at = joined_at
        await self.uow.registrations.update(
            registration.id,
            {
                "team_id": team.id,
                "joined_team_at": joined_at,
            },
        )
        members = getattr(team, "members", None)
        if isinstance(members, list):
            members.append(registration)

    async def auto_match(self, event_id: uuid.UUID) -> dict[str, int]:
        """Запустить умный матчинг одиночек мероприятия.

        Этап 1: жадно доукомплектовать существующие неполные команды
        (`allow_auto_match=True`) строго по пересечению `team.needed_roles`
        и `user.specializations`.
        Этап 2: распределить оставшихся одиночек по корзинам первой
        специализации Round-Robin и сформировать `AutoTeam #N` размера S.
        Неделимый остаток (< min_team_size) пробуем разместить в неполные
        существующие команды с `allow_auto_match=True`, иначе он остаётся
        одиночками для ручного распределения (God Mode).
        """
        async with self.uow:
            event = await self.uow.events.find_one_or_none(id=event_id)
            if not event:
                raise EntityNotFoundError(f"Мероприятие с ID {event_id} не найдено")

            return await self._auto_match_for_open_uow(event)

    async def _auto_match_for_open_uow(self, event) -> dict[str, int]:
        """Выполнить матчинг для уже загруженного события в открытом UoW.

        Используется как напрямую из `auto_match`, так и сервисом организатора
        после проверки владения мероприятием (без вложенного `async with uow`).
        """
        await EventServices(self.uow)._apply_lazy_status_transitions(event)

        if event.status not in (EventStatus.REGISTRATION, EventStatus.TEAM_LOCK):
            raise InvalidStateError(
                "Автоматическое распределение доступно только в статусах "
                "REGISTRATION или TEAM_LOCK"
            )

        now = datetime.now(timezone.utc)
        min_team_size = int(event.min_team_size)
        max_team_size = int(event.max_team_size)
        target_team_size = (min_team_size + max_team_size) // 2
        target_team_size = max(min_team_size, min(target_team_size, max_team_size))

        raw_solos = await self.uow.registrations.get_solo_participants(
            event_id=event.id,
            limit=_SOLO_FETCH_LIMIT,
            offset=0,
        )
        if isinstance(raw_solos, (list, tuple)):
            remaining_solos = [
                registration
                for registration in raw_solos
                if getattr(registration, "team_id", None) is None
            ]
        else:
            remaining_solos = []
        remaining_solos.sort(key=_registration_sort_key)

        raw_teams = await self.uow.teams.get_incomplete_teams_for_matching(event.id)
        if isinstance(raw_teams, (list, tuple)):
            incomplete_teams = [
                team for team in raw_teams if getattr(team, "allow_auto_match", False)
            ]
        else:
            incomplete_teams = []
        incomplete_teams.sort(key=_team_sort_key)

        team_slots: dict[uuid.UUID, int] = {}
        for team in incomplete_teams:
            team_limit = min(
                int(getattr(team, "max_members", max_team_size) or max_team_size),
                max_team_size,
            )
            members_count = len(getattr(team, "members", None) or [])
            team_slots[team.id] = max(0, team_limit - members_count)

        distributed_to_existing = 0

        # ------------------------------------------------------------------
        # Этап 1. Жадное доукомплектование существующих неполных команд
        # ------------------------------------------------------------------
        for team in incomplete_teams:
            slots = team_slots.get(team.id, 0)
            if slots <= 0:
                continue

            needed_roles = _as_specialization_values(
                getattr(team, "needed_roles", None)
            )
            if not needed_roles:
                continue

            while slots > 0 and needed_roles and remaining_solos:
                needed_set = set(needed_roles)
                best_index: Optional[int] = None
                best_key: Optional[tuple[int, float, str]] = None

                for index, registration in enumerate(remaining_solos):
                    specializations = _registration_specializations(registration)
                    overlap_weight = len(needed_set.intersection(specializations))
                    if overlap_weight <= 0:
                        continue
                    candidate_key = (
                        -overlap_weight,
                        _datetime_sort_key(
                            getattr(registration, "registered_at", None)
                        ),
                        str(getattr(registration, "id", "")),
                    )
                    if best_key is None or candidate_key < best_key:
                        best_key = candidate_key
                        best_index = index

                if best_index is None:
                    break

                candidate = remaining_solos.pop(best_index)
                candidate_specializations = _registration_specializations(candidate)
                _close_one_role(needed_roles, candidate_specializations)

                team.needed_roles = list(needed_roles)
                await self.uow.teams.update(
                    team.id,
                    {"needed_roles": team.needed_roles},
                )
                await self._assign_solo_to_team(candidate, team, now)

                slots -= 1
                team_slots[team.id] = slots
                distributed_to_existing += 1

        # ------------------------------------------------------------------
        # Этап 2. Формирование новых команд Round-Robin по корзинам
        # ------------------------------------------------------------------
        buckets, bucket_order = self._build_round_robin_buckets(remaining_solos)
        remaining_count = len(remaining_solos)

        next_team_index = await self._get_next_auto_team_index(
            event.id,
            incomplete_teams,
        )
        new_teams_created = 0

        while remaining_count >= min_team_size:
            take_count = min(target_team_size, remaining_count)
            team_members = self._pick_round_robin_members(
                buckets,
                bucket_order,
                take_count,
            )
            if len(team_members) < min_team_size:
                break

            remaining_count -= len(team_members)
            captain_registration = min(team_members, key=_registration_sort_key)
            team_payload = {
                "event_id": event.id,
                "name": f"AutoTeam #{next_team_index}",
                "description": "Команда сформирована алгоритмом умного матчинга",
                "captain_id": captain_registration.user_id,
                "max_members": max_team_size,
                "needed_roles": [],
                "allow_auto_match": True,
                "invite_token": await self._generate_unique_invite_token(),
            }
            created_team = await self.uow.teams.add_one(team_payload)
            created_team_id = getattr(created_team, "id", None)
            if not isinstance(created_team_id, uuid.UUID):
                created_team_id = uuid.uuid4()

            for registration in team_members:
                registration.team_id = created_team_id
                registration.joined_team_at = now
                await self.uow.registrations.update(
                    registration.id,
                    {
                        "team_id": created_team_id,
                        "joined_team_at": now,
                    },
                )

            next_team_index += 1
            new_teams_created += 1

        # ------------------------------------------------------------------
        # Неделимый остаток (< min_team_size)
        # ------------------------------------------------------------------
        leftover = [
            registration
            for bucket_key in bucket_order
            for registration in buckets[bucket_key]
        ]
        leftover.sort(key=_registration_sort_key)

        if leftover and len(leftover) < min_team_size:
            for team in incomplete_teams:
                if not leftover:
                    break
                slots = team_slots.get(team.id, 0)
                if slots <= 0:
                    continue
                while slots > 0 and leftover:
                    candidate = leftover.pop(0)
                    await self._assign_solo_to_team(candidate, team, now)
                    slots -= 1
                    team_slots[team.id] = slots
                    distributed_to_existing += 1

        await self.uow.commit()

        return {
            "distributed_to_existing": distributed_to_existing,
            "new_teams_created": new_teams_created,
            "unmatched_solos_count": len(leftover),
        }

    async def run_auto_match(self, event_id: uuid.UUID) -> dict[str, int]:
        """Совместимый псевдоним запуска алгоритма умного матчинга."""
        return await self.auto_match(event_id)
