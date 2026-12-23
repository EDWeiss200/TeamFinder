"""Обработчик команды /start и deep-link привязки аккаунта Telegram."""

from aiogram import Router
from aiogram.filters import CommandStart
from aiogram.types import Message

from services.user_services import UserServices
from utils.exceptions import DomainError
from utils.uow import UnitOfWork

router = Router(name="start_router")


@router.message(CommandStart())
async def cmd_start_handler(message: Message) -> None:
    """Обработка /start и привязка профиля по токену /start bind_<token>."""
    if not message.from_user:
        return

    text = (message.text or "").strip()
    parts = text.split(maxsplit=1)
    payload = parts[1].strip() if len(parts) > 1 else ""

    if payload.startswith("bind_"):
        service = UserServices(UnitOfWork())
        try:
            await service.bind_telegram(
                token=payload,
                telegram_id=message.from_user.id,
                telegram_username=message.from_user.username,
            )
            await message.answer("✅ Аккаунт успешно привязан к платформе!")
        except DomainError as exc:
            await message.answer(f"❌ {exc.message}")
        return

    await message.answer(
        "👋 Привет! Я бот платформы <b>TeamFinder</b>.\n"
        "Чтобы получать уведомления о заявках и приглашениях в команды, "
        "перейдите в личный кабинет на сайте и нажмите «Привязать Telegram».",
        parse_mode="HTML",
    )
