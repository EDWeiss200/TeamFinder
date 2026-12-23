"""Сервис загрузки и чтения решений команд (SPEC 5.4, 6.5)."""

import uuid
from datetime import datetime, timezone
from typing import Optional

from models.enums import EventStatus
from models.event import Event, EventRegistration
from models.submission import Submission
from models.team import Team
from models.user import User
from schemas.submission import SubmissionCreate
from services.event_services import EventServices
from utils.exceptions import (
    DeadlinePassedError,
    EntityNotFoundError,
    IncompleteTeamError,
    InvalidStateError,
)
from utils.uow import IUnitOfWork


class SubmissionServices:
    """Сервис сдачи проектов командами и просмотра собственного решения."""

    def __init__(self, uow: IUnitOfWork) -> None:
        self.uow = uow

    async def _resolve_team(self, team_id: uuid.UUID) -> Optional[Team]:
        """Найти команду по ID с загрузкой участников."""
        team = await self.uow.teams.get_by_id_with_members(team_id)
        if not isinstance(team, Team):
            team = await self.uow.teams.find_one_or_none(id=team_id)
        return team if isinstance(team, Team) else None

    @staticmethod
    def _count_team_members(team: Team) -> Optional[int]:
        """Попытаться посчитать участников по загруженной связи members."""
        members = getattr(team, "members", None)
        if isinstance(members, (list, tuple)):
            return len([member for member in members if member is not None])
        return None

    async def save_submission(
        self,
        event_id: uuid.UUID,
        user_id: uuid.UUID,
        data: SubmissionCreate,
        actor_user: Optional[User] = None,
        team_id: Optional[uuid.UUID] = None,
    ) -> Submission:
        """Загрузить или обновить решение команды.

        Участник может сдать решение только для своей укомплектованной команды
        в статусах `TEAM_LOCK` / `SUBMISSION` до `submission_deadline`.
        Организатор мероприятия (или супер-админ) может обновить решение
        выбранной через `team_id` команды после дедлайна.
        """
        async with self.uow:
            event = await self.uow.events.find_one_or_none(id=event_id)
            if not isinstance(event, Event):
                raise EntityNotFoundError(f"Мероприятие с ID {event_id} не найдено")

            await EventServices(self.uow)._apply_lazy_status_transitions(event)

            is_organizer_override = bool(
                actor_user
                and (
                    getattr(actor_user, "is_superuser", False)
                    or event.organizer_id == getattr(actor_user, "id", None)
                )
            )
            now = datetime.now(timezone.utc)

            if now > event.submission_deadline and not is_organizer_override:
                raise DeadlinePassedError("Дедлайн загрузки решений истек")

            if event.status not in (EventStatus.TEAM_LOCK, EventStatus.SUBMISSION):
                if not is_organizer_override:
                    raise InvalidStateError(
                        "Загрузка решения доступна только в статусах "
                        "TEAM_LOCK или SUBMISSION"
                    )

            if is_organizer_override and team_id is not None:
                team = await self._resolve_team(team_id)
                if team is None:
                    raise EntityNotFoundError(f"Команда с ID {team_id} не найдена")
                if team.event_id != event.id:
                    raise InvalidStateError("Команда не принадлежит этому мероприятию")
            else:
                registration = await self.uow.registrations.get_by_event_and_user(
                    event.id, user_id
                )
                if not isinstance(registration, EventRegistration):
                    raise InvalidStateError("Вы не зарегистрированы на это мероприятие")
                if registration.team_id is None:
                    raise InvalidStateError("Вы не состоите в команде")
                team = await self._resolve_team(registration.team_id)
                if team is None:
                    raise EntityNotFoundError("Команда не найдена")

            members_count = self._count_team_members(team)
            if members_count is None:
                raw_count = await self.uow.teams.get_members_count(team.id)
                members_count = raw_count if isinstance(raw_count, int) else 0
            if members_count < event.min_team_size:
                raise IncompleteTeamError()

            payload = data.model_dump()
            existing = await self.uow.submissions.get_by_team_id_for_update(team.id)
            if not isinstance(existing, Submission):
                fallback = await self.uow.submissions.get_by_team_id(team.id)
                existing = fallback if isinstance(fallback, Submission) else None

            if existing is not None:
                update_values = {
                    **payload,
                    "submitted_by_user_id": user_id,
                    "submitted_at": now,
                }
                updated = await self.uow.submissions.update(existing.id, update_values)
                for field_name, value in update_values.items():
                    setattr(existing, field_name, value)
                await self.uow.commit()
                return updated if isinstance(updated, Submission) else existing

            create_payload = {
                **payload,
                "event_id": event.id,
                "team_id": team.id,
                "submitted_by_user_id": user_id,
                "submitted_at": now,
            }
            created = await self.uow.submissions.add_one(create_payload)
            await self.uow.commit()
            if isinstance(created, Submission):
                return created
            return Submission(id=uuid.uuid4(), **create_payload)

    async def get_my_submission(
        self,
        event_id: uuid.UUID,
        user_id: uuid.UUID,
    ) -> Optional[Submission]:
        """Вернуть текущее решение команды пользователя на мероприятии."""
        async with self.uow:
            event = await self.uow.events.find_one_or_none(id=event_id)
            if not isinstance(event, Event):
                raise EntityNotFoundError(f"Мероприятие с ID {event_id} не найдено")

            registration = await self.uow.registrations.get_by_event_and_user(
                event.id, user_id
            )
            if (
                not isinstance(registration, EventRegistration)
                or registration.team_id is None
            ):
                return None

            submission = await self.uow.submissions.get_by_team_id(registration.team_id)
            return submission if isinstance(submission, Submission) else None
