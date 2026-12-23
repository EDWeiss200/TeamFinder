"""Pydantic-схемы для сданных проектов команд (Submission)."""

import uuid
from datetime import datetime
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import inspect as sa_inspect
from sqlalchemy.orm.attributes import NO_VALUE

from schemas.team import TeamMemberRead


def _loaded_relationship(obj: Any, attr: str, default: Any = None) -> Any:
    """Безопасно получить загруженное значение relationship без ленивого I/O в async-контексте."""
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

    return getattr(obj, attr, default)


def _build_team_member(
    user: Any,
    is_captain: bool,
    joined_team_at: Optional[datetime] = None,
) -> Dict[str, Any]:
    """Собрать данные участника команды для вложенной схемы TeamMemberRead."""
    return {
        "user_id": getattr(user, "id", None),
        "full_name": getattr(user, "full_name", "") or "",
        "nickname": getattr(user, "nickname", None),
        "avatar_url": getattr(user, "avatar_url", None),
        "is_captain": is_captain,
        "specializations": list(getattr(user, "specializations", None) or []),
        "skills": list(getattr(user, "skills", None) or []),
        "telegram_username": getattr(user, "telegram_username", None),
        "joined_team_at": joined_team_at,
    }


def _validate_http_url(value: Optional[str]) -> Optional[str]:
    """Проверить, что ссылка является корректным HTTP(S) URL."""
    if value is None:
        return None

    parsed = urlparse(value)
    if parsed.scheme.lower() not in ("http", "https") or not parsed.netloc:
        raise ValueError(
            "Ссылка должна начинаться с http:// или https:// и содержать домен"
        )
    return value


# =====================================================================
# Схемы создания и обновления решения
# =====================================================================


class SubmissionCreate(BaseModel):
    """Схема загрузки или обновления решения команды (PUT /events/{id}/submission)."""

    github_url: str = Field(
        ...,
        max_length=512,
        description="Ссылка на GitHub-репозиторий с кодом проекта (обязательна)",
    )
    presentation_url: Optional[str] = Field(
        default=None,
        max_length=512,
        description="Ссылка на презентацию команды (опционально)",
    )
    demo_url: Optional[str] = Field(
        default=None,
        max_length=512,
        description="Ссылка на демо-видео или развернутый прототип (опционально)",
    )
    comment: Optional[str] = Field(
        default=None,
        description="Комментарий от команды для жюри (опционально)",
    )

    @field_validator("github_url", "presentation_url", "demo_url", mode="before")
    @classmethod
    def strip_urls(cls, value: Any) -> Any:
        """Очистить ссылки от пробелов, а пустые необязательные ссылки привести к None."""
        if value is None:
            return None
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("comment", mode="before")
    @classmethod
    def strip_comment(cls, value: Any) -> Any:
        """Очистить комментарий от внешних пробелов; пустой комментарий сохранить как None."""
        if value is None:
            return None
        if isinstance(value, str):
            value = value.strip()
            return value or None
        return value

    @field_validator("github_url", "presentation_url", "demo_url")
    @classmethod
    def validate_urls(cls, value: Optional[str]) -> Optional[str]:
        """Проверить формат ссылок на репозиторий, презентацию и демо."""
        return _validate_http_url(value)

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "github_url": "https://github.com/drill-flex/team-finder",
                "presentation_url": "https://disk.yandex.ru/d/presentation2026",
                "demo_url": "https://teamfinder.ru",
                "comment": "Стек: FastAPI, React, PostgreSQL. Инструкция по запуску в README.",
            }
        }
    )


# =====================================================================
# Схема чтения решения (включая данные команды для панели организатора)
# =====================================================================


class SubmissionRead(BaseModel):
    """Схема чтения сданного решения команды."""

    id: uuid.UUID
    event_id: uuid.UUID
    team_id: uuid.UUID
    submitted_by_user_id: uuid.UUID
    github_url: str
    presentation_url: Optional[str] = None
    demo_url: Optional[str] = None
    comment: Optional[str] = None
    submitted_at: datetime

    # Данные команды для списка сданных проектов организатора/жюри (SPEC 6.5)
    team_name: Optional[str] = None
    captain_id: Optional[uuid.UUID] = None
    captain: Optional[TeamMemberRead] = None
    members: List[TeamMemberRead] = Field(default_factory=list)

    model_config = ConfigDict(from_attributes=True)

    @model_validator(mode="before")
    @classmethod
    def transform_submission_orm(cls, data: Any) -> Any:
        """Подставить данные команды, капитана и участников при валидации ORM-объекта Submission."""
        if isinstance(data, dict):
            return data

        team_id = getattr(data, "team_id", None)
        github_url = getattr(data, "github_url", None)
        if team_id is None and github_url is None:
            return data

        payload: Dict[str, Any] = {
            "id": getattr(data, "id", None),
            "event_id": getattr(data, "event_id", None),
            "team_id": team_id,
            "submitted_by_user_id": getattr(data, "submitted_by_user_id", None),
            "github_url": github_url,
            "presentation_url": getattr(data, "presentation_url", None),
            "demo_url": getattr(data, "demo_url", None),
            "comment": getattr(data, "comment", None),
            "submitted_at": getattr(data, "submitted_at", None),
            "team_name": getattr(data, "team_name", None),
            "captain_id": getattr(data, "captain_id", None),
            "captain": getattr(data, "captain", None),
            "members": getattr(data, "members", None) or [],
        }

        team = _loaded_relationship(data, "team", None)
        if team is None:
            return payload

        captain_id = getattr(team, "captain_id", None)
        captain_user = _loaded_relationship(team, "captain", None)
        registrations = _loaded_relationship(team, "members", None) or []

        members: List[Dict[str, Any]] = []
        captain_payload: Optional[Dict[str, Any]] = None

        for registration in registrations:
            user = _loaded_relationship(registration, "user", None)
            if user is None:
                continue

            registration_user_id = getattr(registration, "user_id", None)
            is_captain = (
                registration_user_id == captain_id
                if captain_id is not None
                else user is captain_user
            )
            member = _build_team_member(
                user,
                is_captain=is_captain,
                joined_team_at=getattr(registration, "joined_team_at", None),
            )
            members.append(member)
            if is_captain and captain_payload is None:
                captain_payload = member

        if captain_payload is None and captain_user is not None:
            captain_payload = _build_team_member(captain_user, is_captain=True)

        payload["team_name"] = getattr(team, "name", None)
        payload["captain_id"] = captain_id
        payload["captain"] = captain_payload
        payload["members"] = members
        return payload
