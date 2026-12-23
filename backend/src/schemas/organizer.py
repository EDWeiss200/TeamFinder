"""Pydantic-схемы панели организатора (SPEC 6.5)."""

import enum
import uuid
from datetime import datetime
from typing import Any, Dict, Optional

from pydantic import BaseModel, ConfigDict, Field, field_validator

from schemas.event import EventRegistrationUserRead


class BroadcastAudience(str, enum.Enum):
    """Аудитория массовой рассылки организатора."""

    ALL = "all"
    CAPTAINS_ONLY = "captains_only"
    SOLOS_ONLY = "solos_only"


class BroadcastRequest(BaseModel):
    """Схема запроса массовой рассылки через Telegram-бота."""

    audience: BroadcastAudience = Field(
        default=BroadcastAudience.ALL,
        description="Аудитория рассылки: все / только капитаны / только одиночки",
    )
    message_text: str = Field(
        ...,
        min_length=1,
        max_length=4096,
        description="Текст сообщения для рассылки",
    )

    @field_validator("message_text")
    @classmethod
    def validate_message_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Текст рассылки не может быть пустым")
        return cleaned

    model_config = {
        "json_schema_extra": {
            "example": {
                "audience": "all",
                "message_text": "Внимание! Чекпоинт №1 начнется через 15 минут.",
            }
        }
    }


class ForceAssignRequest(BaseModel):
    """Схема запроса God Mode: принудительное перемещение участника."""

    user_id: uuid.UUID = Field(..., description="ID перемещаемого участника")
    team_id: Optional[uuid.UUID] = Field(
        default=None,
        description="ID целевой команды; null переводит участника в одиночки",
    )

    model_config = {
        "json_schema_extra": {
            "example": {
                "user_id": "6f1c2a3b-4d5e-6f70-8192-a3b4c5d6e7f8",
                "team_id": "1a2b3c4d-5e6f-7081-92a3-b4c5d6e7f809",
            }
        }
    }


class AutoMatchResponse(BaseModel):
    """Сводка результатов запуска алгоритма умного матчинга."""

    distributed_to_existing: int = 0
    new_teams_created: int = 0
    unmatched_solos_count: int = 0


class OrganizerParticipantRead(BaseModel):
    """Участник мероприятия в панели организатора (с профилем и текущей командой)."""

    id: uuid.UUID
    event_id: uuid.UUID
    user_id: uuid.UUID
    team_id: Optional[uuid.UUID] = None
    team_name: Optional[str] = None
    custom_answers: Optional[Dict[str, Any]] = None
    joined_team_at: Optional[datetime] = None
    registered_at: datetime
    user: EventRegistrationUserRead

    model_config = ConfigDict(from_attributes=True)
