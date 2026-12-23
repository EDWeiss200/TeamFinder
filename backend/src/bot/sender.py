"""Чистый транспортный слой для отправки сообщений в Telegram (защита от 429 и блокировок)."""

import asyncio
import logging
import socket
from typing import Any, Iterable, Optional

from aiohttp.abc import AbstractResolver, ResolveResult
from aiohttp.resolver import DefaultResolver
from aiogram import Bot
from aiogram.client.session.aiohttp import AiohttpSession
from aiogram.exceptions import (
    TelegramAPIError,
    TelegramForbiddenError,
    TelegramRetryAfter,
)
from aiogram.types import InlineKeyboardMarkup

from config import BOT_API_IP, BOT_PROXY_URL, BOT_TOKEN
from models.user import User
from utils.uow import IUnitOfWork, UnitOfWork

logger = logging.getLogger(__name__)

_bot_instance: Optional[Bot] = None

TELEGRAM_API_HOST = "api.telegram.org"


class _StaticIPResolver(AbstractResolver):
    """Резолвер, направляющий запросы к api.telegram.org на заданный IP."""

    def __init__(self, target_host: str, ip: str) -> None:
        self._target_host = target_host
        self._ip = ip
        self._family = socket.AF_INET6 if ":" in ip else socket.AF_INET

    async def resolve(
        self,
        host: str,
        port: int = 0,
        family: socket.AddressFamily = socket.AF_INET,
    ) -> list[ResolveResult]:
        if host == self._target_host:
            return [
                ResolveResult(
                    hostname=host,
                    host=self._ip,
                    port=port,
                    family=self._family,
                    proto=socket.IPPROTO_TCP,
                    flags=socket.AI_NUMERICHOST,
                )
            ]
        loop = asyncio.get_running_loop()
        return await DefaultResolver(loop).resolve(host, port, family)

    async def close(self) -> None:
        return None


class _StaticIPSession(AiohttpSession):
    """Сессия aiogram с принудительным IP для api.telegram.org."""

    def __init__(self, api_ip: str, **kwargs: Any) -> None:
        super().__init__(**kwargs)
        self._connector_init["resolver"] = _StaticIPResolver(TELEGRAM_API_HOST, api_ip)


def _create_session() -> Optional[AiohttpSession]:
    """Собрать сессию бота: приоритет у прокси, затем у заданного IP."""
    if BOT_PROXY_URL:
        return AiohttpSession(proxy=BOT_PROXY_URL)
    if BOT_API_IP:
        return _StaticIPSession(api_ip=BOT_API_IP)
    return None


def get_bot() -> Optional[Bot]:
    """Ленивая инициализация экземпляра Bot (возвращает None, если BOT_TOKEN не задан)."""
    global _bot_instance
    if _bot_instance is not None:
        return _bot_instance

    if not BOT_TOKEN or ":" not in BOT_TOKEN:
        return None

    try:
        session = _create_session()
        _bot_instance = Bot(token=BOT_TOKEN, session=session)
        return _bot_instance
    except Exception as exc:
        logger.warning("Не удалось инициализировать Telegram Bot: %s", exc)
        return None


async def send_telegram_message(
    telegram_id: Optional[int],
    text: str,
    reply_markup: Optional[InlineKeyboardMarkup] = None,
    uow: Optional[IUnitOfWork] = None,
    bot: Optional[Bot] = None,
) -> bool:
    """Отправить одно сообщение пользователю с перехватом TelegramForbiddenError."""
    if not telegram_id:
        return False

    active_bot = bot or get_bot()
    if active_bot is None:
        return False

    try:
        await active_bot.send_message(
            chat_id=telegram_id,
            text=text,
            parse_mode="HTML",
            reply_markup=reply_markup,
        )
        return True
    except TelegramForbiddenError:
        # Пользователь заблокировал бота — деактивируем флаг is_bot_active в БД
        target_uow = uow or UnitOfWork()
        async with target_uow:
            user = await target_uow.users.find_one_or_none(telegram_id=telegram_id)
            if user:
                await target_uow.users.update(user.id, {"is_bot_active": False})
                await target_uow.commit()
        return False
    except TelegramRetryAfter as exc:
        await asyncio.sleep(exc.retry_after)
        try:
            await active_bot.send_message(
                chat_id=telegram_id,
                text=text,
                parse_mode="HTML",
                reply_markup=reply_markup,
            )
            return True
        except Exception:
            return False
    except TelegramAPIError as exc:
        logger.warning(
            "Ошибка отправки сообщения в Telegram (%s): %s", telegram_id, exc
        )
        return False
    except Exception as exc:
        logger.warning("Непредвиденная ошибка Telegram-рассыльщика: %s", exc)
        return False


async def broadcast_messages(
    users: Iterable[User],
    text: str,
    uow: Optional[IUnitOfWork] = None,
    bot: Optional[Bot] = None,
) -> dict[str, int]:
    """Массовая рассылка с троттлингом 0.05 сек (20 сообщ/сек) для защиты от 429 Too Many Requests."""
    sent = 0
    failed = 0
    for user in users:
        if not getattr(user, "telegram_id", None) or not getattr(
            user, "is_bot_active", True
        ):
            continue
        ok = await send_telegram_message(
            telegram_id=user.telegram_id,
            text=text,
            uow=uow,
            bot=bot,
        )
        if ok:
            sent += 1
        else:
            failed += 1
        await asyncio.sleep(0.05)

    return {"sent": sent, "failed": failed}
