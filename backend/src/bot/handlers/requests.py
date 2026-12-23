"""Обработчики инлайн-кнопок одобрения, подтверждения и отклонения заявок в Telegram."""

import uuid
from typing import Optional

from aiogram import F, Router
from aiogram.types import CallbackQuery

from tasks.notifications import (
    send_captain_approve_notification,
    send_user_confirm_notification,
)
from models.enums import TeamRequestStatus
from models.user import User
from services.team_services import TeamServices
from utils.exceptions import DomainError
from aiogram.exceptions import TelegramBadRequest
from utils.uow import IUnitOfWork, UnitOfWork

router = Router(name="requests_callbacks_router")


async def _get_linked_user(telegram_id: int, uow: IUnitOfWork) -> Optional[User]:
    """Найти привязанного пользователя платформы по числовому Telegram ID."""
    async with uow:
        return await uow.users.find_one_or_none(telegram_id=telegram_id)


@router.callback_query(F.data.startswith("cap_apr:"))
async def callback_captain_approve(callback: CallbackQuery) -> None:
    """Капитан нажал [✅ Одобрить кандидата] под карточкой отклика."""
    if not callback.from_user or not callback.data:
        return

    raw_id = callback.data.split(":", maxsplit=1)[1]
    try:
        request_id = uuid.UUID(raw_id)
    except ValueError:
        await callback.answer("Некорректный ID заявки", show_alert=True)
        return

    uow = UnitOfWork()
    actor = await _get_linked_user(callback.from_user.id, uow)
    if not actor:
        await callback.answer(
            "Ваш Telegram не привязан к профилю на сайте", show_alert=True
        )
        return

    service = TeamServices(UnitOfWork())
    try:
        req = await service.captain_approve_request(
            request_id=request_id,
            captain_id=actor.id,
        )
    except DomainError:
        await callback.answer("Заявка уже неактуальна", show_alert=True)
        return

    if callback.message:
        try:
            await callback.message.edit_reply_markup(reply_markup=None)
        except TelegramBadRequest:
            pass

    await send_captain_approve_notification(req, bot=callback.bot)
    await callback.answer("Оффер отправлен кандидату!")


@router.callback_query(F.data.startswith("usr_cnf:"))
async def callback_user_confirm(callback: CallbackQuery) -> None:
    """Кандидат нажал [🚀 Подтвердить вступление] в команду."""
    if not callback.from_user or not callback.data:
        return

    raw_id = callback.data.split(":", maxsplit=1)[1]
    try:
        request_id = uuid.UUID(raw_id)
    except ValueError:
        await callback.answer("Некорректный ID заявки", show_alert=True)
        return

    uow = UnitOfWork()
    actor = await _get_linked_user(callback.from_user.id, uow)
    if not actor:
        await callback.answer(
            "Ваш Telegram не привязан к профилю на сайте", show_alert=True
        )
        return

    service = TeamServices(UnitOfWork())
    try:
        req = await service.user_confirm_request(
            request_id=request_id,
            user_id=actor.id,
        )
    except DomainError:
        await callback.answer("Заявка уже неактуальна", show_alert=True)
        return

    if callback.message:
        try:
            await callback.message.edit_reply_markup(reply_markup=None)
        except TelegramBadRequest:
            pass

    await send_user_confirm_notification(req, bot=callback.bot)
    await callback.answer("Вы успешно вступили в команду!")


@router.callback_query(F.data.startswith("req_rej:"))
async def callback_reject_request(callback: CallbackQuery) -> None:
    """Капитан или кандидат нажал [❌ Отклонить / Отказаться]."""
    if not callback.from_user or not callback.data:
        return

    raw_id = callback.data.split(":", maxsplit=1)[1]
    try:
        request_id = uuid.UUID(raw_id)
    except ValueError:
        await callback.answer("Некорректный ID заявки", show_alert=True)
        return

    uow = UnitOfWork()
    actor = await _get_linked_user(callback.from_user.id, uow)
    if not actor:
        await callback.answer(
            "Ваш Telegram не привязан к профилю на сайте", show_alert=True
        )
        return

    service = TeamServices(UnitOfWork())
    try:
        req = await service.reject_request(
            request_id=request_id,
            actor_user_id=actor.id,
        )
    except DomainError:
        await callback.answer("Заявка уже неактуальна", show_alert=True)
        return

    if callback.message:
        try:
            await callback.message.edit_reply_markup(reply_markup=None)
        except TelegramBadRequest:
            pass

    action_label = (
        "Заявка отменена"
        if req.status == TeamRequestStatus.CANCELLED
        else "Заявка отклонена"
    )
    await callback.answer(action_label)
