"""Роутер панели организатора, God Mode, рассылок и экспорта (SPEC 6.5)."""

import uuid
from typing import Optional

from fastapi import APIRouter, Depends, Query, Response, status

from api.dependencies import (
    organizer_service,
    require_organizer,
    submission_service,
    task_dispatcher,
)
from auth.auth import current_user
from models.enums import EventStatus
from models.user import User
from schemas.common import PaginatedResponse
from schemas.event import EventCreate, EventRead, EventUpdate
from schemas.organizer import (
    AutoMatchResponse,
    BroadcastRequest,
    ForceAssignRequest,
    OrganizerParticipantRead,
)
from schemas.submission import SubmissionCreate, SubmissionRead
from services.export_services import ExportServices
from services.organizer_services import OrganizerServices
from services.submission_services import SubmissionServices
from tasks.dispatcher import TaskDispatcher

router = APIRouter(tags=["Organizer"])

EXCEL_MEDIA_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


# ------------------------------------------------------------------
# GET /organizer/events — мероприятия текущего организатора
# ------------------------------------------------------------------


@router.get(
    "/organizer/events",
    response_model=PaginatedResponse[EventRead],
    summary="Список мероприятий текущего организатора",
)
async def list_organizer_events(
    status: Optional[EventStatus] = Query(
        default=None,
        description="Фильтр по статусу мероприятия",
    ),
    page: int = Query(default=1, ge=1, description="Номер страницы"),
    size: int = Query(default=20, ge=1, le=100, description="Размер страницы"),
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Вернуть мероприятия, принадлежащие текущему организатору."""
    return await service.list_events(
        actor_user=user,
        status=status,
        page=page,
        size=size,
    )


# ------------------------------------------------------------------
# POST /organizer/events — создание мероприятия
# ------------------------------------------------------------------


@router.post(
    "/organizer/events",
    response_model=EventRead,
    status_code=status.HTTP_201_CREATED,
    summary="Создать новое мероприятие",
)
async def create_event(
    event_data: EventCreate,
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Создать мероприятие; `organizer_id` заполняется из текущего организатора."""
    return await service.create_event(actor_user=user, data=event_data)


# ------------------------------------------------------------------
# PATCH /organizer/events/{event_id} — редактирование и смена статуса
# ------------------------------------------------------------------


@router.patch(
    "/organizer/events/{event_id}",
    response_model=EventRead,
    summary="Изменить настройки или статус мероприятия",
)
async def update_event(
    event_id: uuid.UUID,
    event_data: EventUpdate,
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Обновить параметры/статус мероприятия (при TEAM_LOCK заявки отменяются)."""
    return await service.update_event(
        event_id=event_id,
        actor_user=user,
        data=event_data,
    )


# ------------------------------------------------------------------
# GET /organizer/events/{event_id}/submissions — список сабмитов для жюри
# ------------------------------------------------------------------


@router.get(
    "/organizer/events/{event_id}/submissions",
    response_model=PaginatedResponse[SubmissionRead],
    summary="Список сданных решений мероприятия для жюри",
)
async def get_event_submissions(
    event_id: uuid.UUID,
    page: int = Query(default=1, ge=1, description="Номер страницы"),
    size: int = Query(default=20, ge=1, le=100, description="Размер страницы"),
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Вернуть пагинированный список сданных проектов всех команд хакатона."""
    return await service.get_event_submissions(
        event_id=event_id,
        actor_user=user,
        page=page,
        size=size,
    )


# ------------------------------------------------------------------
# GET /organizer/events/{event_id}/participants — участники мероприятия
# ------------------------------------------------------------------


@router.get(
    "/organizer/events/{event_id}/participants",
    response_model=PaginatedResponse[OrganizerParticipantRead],
    summary="Список зарегистрированных участников мероприятия",
)
async def get_event_participants(
    event_id: uuid.UUID,
    page: int = Query(default=1, ge=1, description="Номер страницы"),
    size: int = Query(default=20, ge=1, le=100, description="Размер страницы"),
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Вернуть пагинированный список участников с их командами."""
    return await service.get_event_participants(
        event_id=event_id,
        actor_user=user,
        page=page,
        size=size,
    )


# ------------------------------------------------------------------
# POST /organizer/events/{event_id}/auto-match — умный матчинг одиночек
# ------------------------------------------------------------------


@router.post(
    "/organizer/events/{event_id}/auto-match",
    response_model=AutoMatchResponse,
    summary="Запустить умный матчинг одиночек",
)
async def run_auto_match(
    event_id: uuid.UUID,
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Запустить алгоритм автораспределения одиночек (SPEC 5.3)."""
    return await service.auto_match(event_id=event_id, actor_user=user)


# ------------------------------------------------------------------
# POST /organizer/events/{event_id}/force-assign — God Mode
# ------------------------------------------------------------------


@router.post(
    "/organizer/events/{event_id}/force-assign",
    summary="God Mode: принудительно переместить участника",
)
async def force_assign(
    event_id: uuid.UUID,
    data: ForceAssignRequest,
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Переместить участника в любую команду или в одиночки (кроме FINISHED)."""
    await service.force_assign(
        event_id=event_id,
        actor_user=user,
        data=data,
    )
    return {"detail": "Участник успешно перемещен"}


# ------------------------------------------------------------------
# POST /organizer/events/{event_id}/broadcast — рассылка через бота
# ------------------------------------------------------------------


@router.post(
    "/organizer/events/{event_id}/broadcast",
    summary="Массовая рассылка уведомлений через Telegram-бота",
)
async def broadcast(
    event_id: uuid.UUID,
    data: BroadcastRequest,
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
    tasks: TaskDispatcher = Depends(task_dispatcher),
):
    """Поставить рассылку в фон и вернуть количество получателей."""
    event = await service.ensure_event_access(event_id=event_id, actor_user=user)
    recipients = await service.broadcast(
        event_id=event_id,
        actor_user=user,
        data=data,
    )
    recipients_list = list(recipients or [])
    tasks.on_broadcast(
        recipients_list,
        data.message_text,
        event_title=getattr(event, "title", "") or "",
    )
    return {"queued_count": len(recipients_list)}


# ------------------------------------------------------------------
# GET /organizer/events/{event_id}/export-excel — экспорт отчета .xlsx
# ------------------------------------------------------------------


@router.get(
    "/organizer/events/{event_id}/export-excel",
    summary="Скачать Excel-отчет по мероприятию",
)
async def export_event_excel(
    event_id: uuid.UUID,
    user: User = Depends(require_organizer),
    service: OrganizerServices = Depends(organizer_service),
):
    """Сгенерировать и вернуть бинарный `.xlsx` файл отчета."""
    content = await service.export_event_excel(event_id=event_id, actor_user=user)
    filename = ExportServices.get_export_filename()
    return Response(
        content=content,
        media_type=EXCEL_MEDIA_TYPE,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ------------------------------------------------------------------
# PUT /events/{event_id}/submission — сдача/обновление решения команды
# ------------------------------------------------------------------


@router.put(
    "/events/{event_id}/submission",
    response_model=SubmissionRead,
    summary="Загрузить или обновить решение команды",
)
async def save_submission(
    event_id: uuid.UUID,
    data: SubmissionCreate,
    team_id: Optional[uuid.UUID] = Query(
        default=None,
        description="ID команды (только для организатора при обновлении после дедлайна)",
    ),
    user: User = Depends(current_user),
    service: SubmissionServices = Depends(submission_service),
):
    """Сдать или обновить ссылки на решение команды (SPEC 5.4)."""
    return await service.save_submission(
        event_id=event_id,
        user_id=user.id,
        data=data,
        actor_user=user,
        team_id=team_id,
    )


@router.get(
    "/events/{event_id}/my-submission",
    response_model=Optional[SubmissionRead],
    summary="Текущее решение команды пользователя",
)
async def get_my_submission(
    event_id: uuid.UUID,
    user: User = Depends(current_user),
    service: SubmissionServices = Depends(submission_service),
):
    """Вернуть решение команды текущего пользователя или null."""
    return await service.get_my_submission(event_id=event_id, user_id=user.id)
