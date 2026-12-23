"""Фоновые задачи уведомлений пользователей (используются из API и хэндлеров бота)."""

import html
from typing import Iterable, Optional

from aiogram import Bot

from bot.keyboards.inline import (
    get_captain_request_keyboard,
    get_user_confirm_keyboard,
)
from bot.sender import broadcast_messages, send_telegram_message
from models.enums import TeamRequestStatus
from models.team import Team, TeamRequest
from models.user import User


def _can_notify(user: Optional[User]) -> bool:
    """Проверить, что у пользователя привязан Telegram и бот не заблокирован."""
    return bool(
        user
        and getattr(user, "telegram_id", None)
        and getattr(user, "is_bot_active", True)
    )


def format_candidate_card(user: User, team_name: str, req: TeamRequest) -> str:
    """Сформировать безопасную HTML-карточку кандидата для капитана."""
    full_name = html.escape(user.full_name or "Участник")
    uni = html.escape(user.university or "Не указан")
    group = html.escape(user.study_group or "—")
    specs = (
        ", ".join(html.escape(s) for s in (user.specializations or [])) or "Не указаны"
    )
    skills = ", ".join(html.escape(s) for s in (user.skills or [])) or "Не указаны"
    t_role = (
        html.escape(str(req.target_role)) if req.target_role else "Любая подходящая"
    )
    msg = html.escape(req.message) if req.message else "Без сообщения"

    contacts = []
    if user.telegram_username:
        clean_tg = html.escape(user.telegram_username.lstrip("@"))
        contacts.append(f"Telegram: @{clean_tg}")
    if user.vk_url:
        contacts.append(f"VK: {html.escape(user.vk_url)}")

    contacts_line = " | ".join(contacts) if contacts else "Контакты не указаны"

    return (
        f"📩 <b>Новый отклик в команду «{html.escape(team_name)}»!</b>\n\n"
        f"👤 <b>Кандидат:</b> {full_name}\n"
        f"🎓 <b>Вуз / группа:</b> {uni} ({group})\n"
        f"🛠 <b>Специализации:</b> {specs}\n"
        f"💻 <b>Навыки:</b> {skills}\n"
        f"🎯 <b>Желаемая роль:</b> {t_role}\n"
        f"💬 <b>Сообщение:</b> {msg}\n"
        f"🔗 <b>Связь:</b> {contacts_line}"
    )


async def send_overbooked_notifications(
    cancelled_requests: Optional[list[TeamRequest]],
    team_name: str,
    bot: Optional[Bot] = None,
) -> None:
    """Уведомить кандидатов, чьи офферы сгорели из-за заполнения последнего места в команде."""
    if not cancelled_requests:
        return

    for c_req in cancelled_requests:
        c_user = getattr(c_req, "user", None)
        if _can_notify(c_user):
            await send_telegram_message(
                telegram_id=c_user.telegram_id,
                text=(
                    f"ℹ️ К сожалению, последнее свободное место в команде "
                    f"<b>«{html.escape(team_name)}»</b> занял другой участник."
                ),
                bot=bot,
            )


async def send_apply_notification(
    req: TeamRequest,
    bot: Optional[Bot] = None,
) -> None:
    """Уведомление после подачи отклика (учитывает обычный отклик и anti-collision)."""
    team = getattr(req, "team", None)
    candidate = getattr(req, "user", None)
    if not team or not candidate:
        return

    captain = getattr(team, "captain", None)
    team_name = getattr(team, "name", None) or "команда"

    if req.status == TeamRequestStatus.PENDING_CAPTAIN and _can_notify(captain):
        text = format_candidate_card(candidate, team_name, req)
        await send_telegram_message(
            telegram_id=captain.telegram_id,
            text=text,
            reply_markup=get_captain_request_keyboard(req.id),
            bot=bot,
        )
    elif req.status == TeamRequestStatus.ACCEPTED:
        if _can_notify(captain):
            await send_telegram_message(
                telegram_id=captain.telegram_id,
                text=(
                    f"🎉 <b>{html.escape(candidate.full_name)}</b> принял(а) приглашение "
                    f"и вступил(а) в команду <b>«{html.escape(team_name)}»</b>!"
                ),
                bot=bot,
            )
        cancelled = getattr(req, "_cancelled_overbooked", None)
        if cancelled:
            await send_overbooked_notifications(
                cancelled,
                team_name=team_name,
                bot=bot,
            )


async def send_invite_notification(
    req: TeamRequest,
    bot: Optional[Bot] = None,
) -> None:
    """Уведомление кандидату при приглашении от капитана (или встречном апруве)."""
    team = getattr(req, "team", None)
    candidate = getattr(req, "user", None)
    if not team or not _can_notify(candidate):
        return

    team_name = getattr(team, "name", None) or "команда"
    role_line = (
        f"\n🎯 <b>Предлагаемая роль:</b> {html.escape(str(req.target_role))}"
        if req.target_role
        else ""
    )
    msg_line = (
        f"\n💬 <b>Комментарий капитана:</b> {html.escape(req.message)}"
        if req.message
        else ""
    )

    text = (
        f"💌 <b>Вас приглашают в команду «{html.escape(team_name)}»!</b>"
        f"{role_line}{msg_line}\n\n"
        f"Нажмите кнопку ниже, чтобы подтвердить вступление:"
    )
    await send_telegram_message(
        telegram_id=candidate.telegram_id,
        text=text,
        reply_markup=get_user_confirm_keyboard(req.id),
        bot=bot,
    )


async def send_captain_approve_notification(
    req: TeamRequest,
    bot: Optional[Bot] = None,
) -> None:
    """Уведомить кандидата о том, что капитан одобрил его заявку (PENDING_USER)."""
    team = getattr(req, "team", None)
    candidate = getattr(req, "user", None)
    if not team or not _can_notify(candidate):
        return

    team_name = getattr(team, "name", None) or "команда"
    text = (
        f"✅ Команда <b>«{html.escape(team_name)}»</b> готова принять тебя!\n"
        f"Подтверди финальное вступление в команду:"
    )
    await send_telegram_message(
        telegram_id=candidate.telegram_id,
        text=text,
        reply_markup=get_user_confirm_keyboard(req.id),
        bot=bot,
    )


async def send_user_confirm_notification(
    req: TeamRequest,
    bot: Optional[Bot] = None,
) -> None:
    """Уведомить капитана о вступлении участника и разослать отмены при овербукинге."""
    team = getattr(req, "team", None)
    candidate = getattr(req, "user", None)
    if not team or not candidate:
        return

    team_name = getattr(team, "name", None) or "команда"
    captain = getattr(team, "captain", None)
    if _can_notify(captain):
        await send_telegram_message(
            telegram_id=captain.telegram_id,
            text=(
                f"🚀 <b>{html.escape(candidate.full_name)}</b> подтвердил(а) вступление "
                f"в команду <b>«{html.escape(team_name)}»</b>!"
            ),
            bot=bot,
        )

    cancelled = getattr(req, "_cancelled_overbooked", None)
    if cancelled:
        await send_overbooked_notifications(
            cancelled,
            team_name=team_name,
            bot=bot,
        )


async def send_join_by_token_notification(
    team: Optional[Team],
    bot: Optional[Bot] = None,
) -> None:
    """Уведомить капитана о вступлении по прямой ссылке и погасить овербукинг."""
    if not team:
        return

    team_name = getattr(team, "name", None) or "команда"
    joined_user = getattr(team, "_joined_user", None)
    captain = getattr(team, "captain", None)
    if joined_user and _can_notify(captain):
        await send_telegram_message(
            telegram_id=captain.telegram_id,
            text=(
                f"🔗 <b>{html.escape(joined_user.full_name)}</b> вступил(а) "
                f"в команду <b>«{html.escape(team_name)}»</b> по ссылке-приглашению!"
            ),
            bot=bot,
        )

    cancelled = getattr(team, "_cancelled_overbooked", None)
    if cancelled:
        await send_overbooked_notifications(
            cancelled,
            team_name=team_name,
            bot=bot,
        )


async def send_new_captain_notification(
    team: Optional[Team],
    bot: Optional[Bot] = None,
) -> None:
    """Уведомить нового капитана при автопередаче капитанства."""
    if not team:
        return

    new_cap = getattr(team, "_new_captain_user", None)
    if _can_notify(new_cap):
        team_name = getattr(team, "name", None) or "команда"
        await send_telegram_message(
            telegram_id=new_cap.telegram_id,
            text=(
                f"👑 Прежний капитан покинул команду <b>«{html.escape(team_name)}»</b>.\n"
                f"Права капитана автоматически переданы вам!"
            ),
            bot=bot,
        )


async def send_kicked_notification(
    team: Optional[Team],
    bot: Optional[Bot] = None,
) -> None:
    """Уведомить участника об исключении из команды капитаном."""
    if not team:
        return

    kicked_user = getattr(team, "_kicked_user", None)
    if _can_notify(kicked_user):
        team_name = getattr(team, "name", None) or "команда"
        await send_telegram_message(
            telegram_id=kicked_user.telegram_id,
            text=(
                f"⚠️ Вы были исключены из команды <b>«{html.escape(team_name)}»</b>.\n"
                f"Вы снова отображаетесь в каталоге свободных участников и можете найти новую команду."
            ),
            bot=bot,
        )


def format_broadcast_message(
    message_text: str,
    event_title: Optional[str] = None,
) -> str:
    """Сформировать текст рассылки с указанием хакатона и отправителя."""
    escaped_text = html.escape(message_text)
    title = (event_title or "").strip()
    if not title:
        header = "📢 <b>Сообщение от организатора хакатона</b>"
    else:
        header = f"📢 <b>Сообщение от организатора хакатона «{html.escape(title)}»</b>"
    return f"{header}\n\n{escaped_text}"


async def send_broadcast_notification(
    users: Iterable[User],
    text: str,
    bot: Optional[Bot] = None,
    *,
    event_title: Optional[str] = None,
) -> dict[str, int]:
    """Фоновая массовая рассылка от организатора с указанием хакатона."""
    formatted_text = format_broadcast_message(text, event_title=event_title)
    return await broadcast_messages(users=users, text=formatted_text, bot=bot)
