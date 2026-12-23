"""Точка входа для запуска Telegram-бота (Long Polling)."""

import asyncio
import logging
import sys
from pathlib import Path

# Поддержка запуска как через `python -m src.bot.main`, так и напрямую из `backend/src/`
SRC_DIR = Path(__file__).resolve().parent.parent
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from aiogram import Bot, Dispatcher  # noqa: E402
from aiogram.exceptions import TelegramNetworkError, TelegramUnauthorizedError  # noqa: E402
from bot.handlers.requests import router as requests_router  # noqa: E402
from bot.handlers.start import router as start_router  # noqa: E402
from bot.sender import get_bot  # noqa: E402

logger = logging.getLogger(__name__)

INITIAL_RETRY_DELAY = 5.0
MAX_RETRY_DELAY = 60.0


def create_dispatcher() -> Dispatcher:
    """Создать и настроить Dispatcher со всеми роутерами бота."""
    dp = Dispatcher()
    dp.include_router(start_router)
    dp.include_router(requests_router)
    return dp


async def run_polling(
    bot: Bot,
    dp: Dispatcher,
    *,
    initial_retry_delay: float = INITIAL_RETRY_DELAY,
    max_retry_delay: float = MAX_RETRY_DELAY,
) -> None:
    """Запустить polling, переживая временную недоступность Telegram API.

    Aiogram не повторяет первичный вызов ``bot.me()`` внутри ``start_polling``:
    если сети нет в момент старта, исключение TelegramNetworkError завершает процесс.
    Здесь мы ждём восстановления сети с экспоненциальной задержкой.
    """
    delay = initial_retry_delay
    while True:
        try:
            await dp.start_polling(bot, close_bot_session=False)
            return
        except TelegramUnauthorizedError:
            logger.error("Telegram отклонил BOT_TOKEN. Проверьте токен в .env.")
            return
        except TelegramNetworkError as exc:
            logger.warning(
                "Нет связи с Telegram API (%s). Повторная попытка через %.0f с...",
                exc,
                delay,
            )
            await asyncio.sleep(delay)
            delay = min(delay * 2, max_retry_delay)


async def main() -> None:
    """Запуск поллинга Telegram-бота."""
    logging.basicConfig(level=logging.INFO)
    bot = get_bot()
    if bot is None:
        logging.error("BOT_TOKEN не задан или некорректен. Контейнер бота остановлен.")
        return

    dp = create_dispatcher()
    try:
        await run_polling(bot, dp)
    finally:
        await bot.session.close()


if __name__ == "__main__":
    asyncio.run(main())
