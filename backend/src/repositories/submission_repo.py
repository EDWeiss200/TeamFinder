"""Репозиторий для работы со сданными проектами (Submission)."""

import uuid
from typing import List, Optional

from sqlalchemy import func, select
from sqlalchemy.orm import joinedload

from models.event import EventRegistration
from models.submission import Submission
from models.team import Team
from utils.repository import SQLAlchemyRepository


class SubmissionRepository(SQLAlchemyRepository):
    """Репозиторий таблицы submissions."""

    model = Submission

    def _with_team_relations(self, stmt):
        """Подключить жадную загрузку автора, команды, капитана и участников (защита от N+1)."""
        return stmt.options(
            joinedload(self.model.submitted_by_user),
            joinedload(self.model.team).joinedload(Team.captain),
            joinedload(self.model.team)
            .selectinload(Team.members)
            .joinedload(EventRegistration.user),
        )

    async def get_by_team_id(self, team_id: uuid.UUID) -> Optional[Submission]:
        """Получить решение команды по ID команды."""
        stmt = self._with_team_relations(select(self.model)).where(
            self.model.team_id == team_id
        )
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_team_id_for_update(
        self, team_id: uuid.UUID
    ) -> Optional[Submission]:
        """Получить решение команды по ID с пессимистичной блокировкой строки."""
        stmt = select(self.model).where(self.model.team_id == team_id).with_for_update()
        res = await self.session.execute(stmt)
        return res.scalar_one_or_none()

    async def get_by_event_id(
        self,
        event_id: uuid.UUID,
        limit: Optional[int] = None,
        offset: Optional[int] = None,
    ) -> List[Submission]:
        """Получить все сданные решения хакатона с предзагрузкой команд и авторов сабмита."""
        stmt = (
            self._with_team_relations(select(self.model))
            .where(self.model.event_id == event_id)
            .order_by(self.model.submitted_at.desc(), self.model.id.asc())
        )
        if limit is not None:
            stmt = stmt.limit(limit)
        if offset is not None:
            stmt = stmt.offset(offset)
        res = await self.session.execute(stmt)
        return list(res.scalars().all())

    async def count_by_event(self, event_id: uuid.UUID) -> int:
        """Подсчитать количество сданных решений мероприятия для пагинации."""
        stmt = select(func.count(self.model.id)).where(self.model.event_id == event_id)
        res = await self.session.execute(stmt)
        return res.scalar_one() or 0
