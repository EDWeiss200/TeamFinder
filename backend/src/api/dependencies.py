"""Фабрики зависимостей и проверки прав доступа."""

from fastapi import BackgroundTasks, Depends
from auth.auth import current_user
from models.enums import UserRole
from models.user import User
from services.event_services import EventServices
from services.export_services import ExportServices
from services.matching_services import MatchingServices
from services.organizer_services import OrganizerServices
from services.submission_services import SubmissionServices
from services.team_services import TeamServices
from services.upload_services import UploadServices
from services.user_services import UserServices
from tasks.dispatcher import TaskDispatcher
from utils.exceptions import PermissionDeniedError
from utils.uow import IUnitOfWork, UnitOfWork


def get_uow() -> IUnitOfWork:
    """Провайдер Unit of Work."""
    return UnitOfWork()


def user_service(uow: IUnitOfWork = Depends(get_uow)) -> UserServices:
    """Провайдер сервиса пользователей с инъекцией Unit of Work."""
    return UserServices(uow)


def event_service(uow: IUnitOfWork = Depends(get_uow)) -> EventServices:
    """Провайдер сервиса мероприятий с инъекцией Unit of Work."""
    return EventServices(uow)


def team_service(uow: IUnitOfWork = Depends(get_uow)) -> TeamServices:
    """Провайдер сервиса команд с инъекцией Unit of Work."""
    return TeamServices(uow)


def organizer_service(uow: IUnitOfWork = Depends(get_uow)) -> OrganizerServices:
    """Провайдер сервиса панели организатора."""
    return OrganizerServices(uow)


def matching_service(uow: IUnitOfWork = Depends(get_uow)) -> MatchingServices:
    """Провайдер сервиса умного матчинга."""
    return MatchingServices(uow)


def export_service(uow: IUnitOfWork = Depends(get_uow)) -> ExportServices:
    """Провайдер сервиса экспорта в Excel."""
    return ExportServices(uow)


def submission_service(uow: IUnitOfWork = Depends(get_uow)) -> SubmissionServices:
    """Провайдер сервиса сдачи проектов."""
    return SubmissionServices(uow)


def upload_service() -> UploadServices:
    """Провайдер сервиса загрузки медиа-файлов."""
    return UploadServices()


def task_dispatcher(background_tasks: BackgroundTasks) -> TaskDispatcher:
    return TaskDispatcher(background_tasks)


async def require_organizer(user: User = Depends(current_user)) -> User:
    """Проверка прав: пользователь должен обладать ролью ORGANIZER или ADMIN (или быть superuser)."""
    if user.role not in (UserRole.ORGANIZER, UserRole.ADMIN) and not user.is_superuser:
        raise PermissionDeniedError(
            "Доступ разрешен только организаторам и администраторам"
        )
    return user


async def require_admin(user: User = Depends(current_user)) -> User:
    """Проверка прав: пользователь должен обладать ролью ADMIN (или быть superuser)."""
    if user.role != UserRole.ADMIN and not user.is_superuser:
        raise PermissionDeniedError("Доступ разрешен только супер-администраторам")
    return user
