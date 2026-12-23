"""Генераторы инлайн-клавиатур для интерактивных уведомлений Telegram-бота."""

import uuid
from aiogram.types import InlineKeyboardButton, InlineKeyboardMarkup


def get_captain_request_keyboard(request_id: uuid.UUID) -> InlineKeyboardMarkup:
    """Клавиатура для капитана при получении нового отклика от кандидата (PENDING_CAPTAIN)."""
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="✅ Одобрить кандидата",
                    callback_data=f"cap_apr:{request_id}",
                ),
                InlineKeyboardButton(
                    text="❌ Отклонить",
                    callback_data=f"req_rej:{request_id}",
                ),
            ]
        ]
    )


def get_user_confirm_keyboard(request_id: uuid.UUID) -> InlineKeyboardMarkup:
    """Клавиатура для кандидата при получении оффера или инвайта от команды (PENDING_USER)."""
    return InlineKeyboardMarkup(
        inline_keyboard=[
            [
                InlineKeyboardButton(
                    text="🚀 Подтвердить вступление",
                    callback_data=f"usr_cnf:{request_id}",
                ),
                InlineKeyboardButton(
                    text="❌ Отказаться",
                    callback_data=f"req_rej:{request_id}",
                ),
            ]
        ]
    )
