# Файл: backend/tests/test_bot.py
"""Модульные тесты Telegram-бота и слоя фоновых задач (Фаза 6)."""

import socket
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

from aiogram.exceptions import (
    TelegramForbiddenError,
    TelegramNetworkError,
    TelegramUnauthorizedError,
)
from aiogram.methods import GetMe, SendMessage
from fastapi import BackgroundTasks

from bot import sender as bot_sender
from bot.handlers.requests import (
    callback_captain_approve,
    callback_reject_request,
    callback_user_confirm,
)
from bot.handlers.start import cmd_start_handler
from bot.main import run_polling
from bot.sender import broadcast_messages, send_telegram_message
from models.enums import TeamRequestStatus, TeamRequestType
from tasks.dispatcher import TaskDispatcher
from tasks.notifications import (
    format_broadcast_message,
    format_candidate_card,
    send_apply_notification,
    send_broadcast_notification,
    send_kicked_notification,
    send_new_captain_notification,
)
from tests.conftest import (
    FakeUnitOfWork,
    make_event,
    make_team,
    make_team_request,
    make_user,
)
from utils.exceptions import InvalidStateError


async def test_sender_catches_forbidden_and_deactivates_bot_flag(
    fake_uow: FakeUnitOfWork,
):
    """Если студент заблокировал бота, рассыльщик ставит is_bot_active = False и не падает."""
    blocked_user = make_user(telegram_id=777111222, is_bot_active=True)
    fake_uow.users.find_one_or_none.return_value = blocked_user

    mock_bot = AsyncMock()
    mock_bot.send_message.side_effect = TelegramForbiddenError(
        method=SendMessage(chat_id=777111222, text="test"),
        message="Forbidden: bot was blocked by the user",
    )

    ok = await send_telegram_message(
        telegram_id=777111222,
        text="Привет!",
        uow=fake_uow,
        bot=mock_bot,
    )

    assert ok is False
    fake_uow.users.update.assert_awaited_once_with(
        blocked_user.id, {"is_bot_active": False}
    )
    assert fake_uow.committed is True


async def test_candidate_card_escapes_html_tags_in_user_input():
    """Спецсимволы вроде '<C++>' и '<script>' экранируются, чтобы не сломать HTML-парсер Telegram."""
    event = make_event()
    captain = make_user(telegram_id=100500, is_bot_active=True)
    candidate = make_user(
        full_name="Иван <Хацкер>",
        skills=["C++", "<script>alert(1)</script>"],
    )
    team = make_team(event, captain, name="Team <One>")
    req = make_team_request(
        event,
        team,
        candidate,
        message="Пишу на <C++> & Rust",
        status=TeamRequestStatus.PENDING_CAPTAIN,
    )

    card_html = format_candidate_card(candidate, team.name, req)

    assert "<C++>" not in card_html
    assert "&lt;C++&gt;" in card_html
    assert "&lt;script&gt;" in card_html
    assert "<b>" in card_html


async def test_broadcast_messages_sends_only_to_active_bot_users(
    fake_uow: FakeUnitOfWork,
):
    """Массовая рассылка идёт только пользователям с telegram_id и is_bot_active=True."""
    u1 = make_user(telegram_id=111, is_bot_active=True)
    u2 = make_user(telegram_id=222, is_bot_active=False)
    u3 = make_user(telegram_id=None, is_bot_active=False)

    mock_bot = AsyncMock()
    stats = await broadcast_messages(
        [u1, u2, u3], "Всем привет!", uow=fake_uow, bot=mock_bot
    )

    assert stats == {"sent": 1, "failed": 0}
    mock_bot.send_message.assert_awaited_once()


def test_format_broadcast_message_includes_organizer_and_event_title():
    """Рассылка содержит название хакатона и пометку, что пишет организатор."""
    text = format_broadcast_message(
        "Старт <через> 15 & минут",
        event_title="О! Хакатон <2026>",
    )

    assert (
        text.split("\n\n")[0]
        == "📢 <b>Сообщение от организатора хакатона «О! Хакатон &lt;2026&gt;»</b>"
    )
    assert text.endswith("Старт &lt;через&gt; 15 &amp; минут")


async def test_send_broadcast_notification_formats_text_with_event_title():
    """Фоновая рассылка отправляет получателям оформленный текст с названием хакатона."""
    active = make_user(telegram_id=333, is_bot_active=True)
    broadcast_mock = AsyncMock(return_value={"sent": 1, "failed": 0})

    with patch("tasks.notifications.broadcast_messages", broadcast_mock):
        stats = await send_broadcast_notification(
            [active],
            "Чекпоинт через 15 минут",
            event_title="Летний хакатон",
        )

    assert stats == {"sent": 1, "failed": 0}
    broadcast_mock.assert_awaited_once()
    sent_users = broadcast_mock.await_args.kwargs["users"]
    sent_text = broadcast_mock.await_args.kwargs["text"]
    assert [u.id for u in sent_users] == [active.id]
    assert "от организатора хакатона «Летний хакатон»" in sent_text
    assert "Чекпоинт через 15 минут" in sent_text


async def test_bot_cmd_start_bind_token_success():
    """Команда /start bind_<token> вызывает bind_telegram и отвечает об успехе."""
    message = AsyncMock()
    message.text = "/start bind_secret123"
    message.from_user = MagicMock(id=999000111, username="grisha_sfu")

    with patch("bot.handlers.start.UserServices") as mock_service_cls:
        mock_service = AsyncMock()
        mock_service_cls.return_value = mock_service

        await cmd_start_handler(message)

        mock_service.bind_telegram.assert_awaited_once_with(
            token="bind_secret123",
            telegram_id=999000111,
            telegram_username="grisha_sfu",
        )
        message.answer.assert_awaited_once_with(
            "✅ Аккаунт успешно привязан к платформе!"
        )


async def test_bot_cmd_start_bind_token_expired_error():
    """При просроченном токене бот возвращает понятный текст ошибки."""
    message = AsyncMock()
    message.text = "/start bind_expired000"
    message.from_user = MagicMock(id=999000111, username="grisha_sfu")

    with patch("bot.handlers.start.UserServices") as mock_service_cls:
        mock_service = AsyncMock()
        mock_service.bind_telegram.side_effect = InvalidStateError(
            "Срок действия токена истек"
        )
        mock_service_cls.return_value = mock_service

        await cmd_start_handler(message)

        message.answer.assert_awaited_once_with("❌ Срок действия токена истек")


async def test_callback_captain_approve_sends_offer_to_candidate():
    """Кнопка [✅ Одобрить кандидата] переводит заявку в PENDING_USER и шлёт оффер кандидату."""
    event = make_event()
    captain = make_user(telegram_id=555001, is_bot_active=True)
    candidate = make_user(telegram_id=555002, is_bot_active=True)
    team = make_team(event, captain)
    req = make_team_request(
        event,
        team,
        candidate,
        status=TeamRequestStatus.PENDING_USER,
        request_type=TeamRequestType.APPLICATION,
    )

    callback = AsyncMock()
    callback.data = f"cap_apr:{req.id}"
    callback.from_user = MagicMock(id=555001)
    callback.message = AsyncMock()
    callback.bot = AsyncMock()

    with (
        patch(
            "bot.handlers.requests._get_linked_user", AsyncMock(return_value=captain)
        ),
        patch("bot.handlers.requests.TeamServices") as mock_ts_cls,
    ):
        mock_ts = AsyncMock()
        mock_ts.captain_approve_request.return_value = req
        mock_ts_cls.return_value = mock_ts

        await callback_captain_approve(callback)

        mock_ts.captain_approve_request.assert_awaited_once_with(
            request_id=req.id,
            captain_id=captain.id,
        )
        callback.message.edit_reply_markup.assert_awaited_once_with(reply_markup=None)
        callback.bot.send_message.assert_awaited_once()
        callback.answer.assert_awaited_once_with("Оффер отправлен кандидату!")


async def test_callback_user_confirm_outdated_request_shows_alert():
    """При устаревшей заявке бот показывает алерт 'Заявка уже неактуальна'."""
    student = make_user(telegram_id=555002, is_bot_active=True)
    req_id = uuid.uuid4()

    callback = AsyncMock()
    callback.data = f"usr_cnf:{req_id}"
    callback.from_user = MagicMock(id=555002)

    with (
        patch(
            "bot.handlers.requests._get_linked_user", AsyncMock(return_value=student)
        ),
        patch("bot.handlers.requests.TeamServices") as mock_ts_cls,
    ):
        mock_ts = AsyncMock()
        mock_ts.user_confirm_request.side_effect = InvalidStateError("Уже в команде")
        mock_ts_cls.return_value = mock_ts

        await callback_user_confirm(callback)

        callback.answer.assert_awaited_once_with(
            "Заявка уже неактуальна",
            show_alert=True,
        )


async def test_callback_reject_request_returns_cancelled_for_author():
    """Кнопка отмены от автора отклика снимает клавиатуру и отвечает 'Заявка отменена'."""
    event = make_event()
    captain = make_user(telegram_id=555001, is_bot_active=True)
    student = make_user(telegram_id=555002, is_bot_active=True)
    team = make_team(event, captain)
    req = make_team_request(event, team, student, status=TeamRequestStatus.CANCELLED)

    callback = AsyncMock()
    callback.data = f"req_rej:{req.id}"
    callback.from_user = MagicMock(id=555002)
    callback.message = AsyncMock()

    with (
        patch(
            "bot.handlers.requests._get_linked_user", AsyncMock(return_value=student)
        ),
        patch("bot.handlers.requests.TeamServices") as mock_ts_cls,
    ):
        mock_ts = AsyncMock()
        mock_ts.reject_request.return_value = req
        mock_ts_cls.return_value = mock_ts

        await callback_reject_request(callback)

        callback.message.edit_reply_markup.assert_awaited_once_with(reply_markup=None)
        callback.answer.assert_awaited_once_with("Заявка отменена")


async def test_send_apply_notification_anti_collision_and_overbooking():
    """При anti-collision (статус сразу ACCEPTED) капитану идёт пуш о вступлении, а лишним — об овербукинге."""
    event = make_event()
    captain = make_user(telegram_id=101, is_bot_active=True)
    student = make_user(full_name="Петр", telegram_id=102, is_bot_active=True)
    unlucky = make_user(full_name="Вася", telegram_id=103, is_bot_active=True)
    team = make_team(event, captain, name="Cyber Team")

    accepted_req = make_team_request(
        event, team, student, status=TeamRequestStatus.ACCEPTED
    )
    overbooked_req = make_team_request(
        event, team, unlucky, status=TeamRequestStatus.CANCELLED
    )
    accepted_req._cancelled_overbooked = [overbooked_req]

    mock_bot = AsyncMock()
    await send_apply_notification(accepted_req, bot=mock_bot)

    assert mock_bot.send_message.await_count == 2
    sent_chat_ids = [
        call.kwargs["chat_id"] for call in mock_bot.send_message.call_args_list
    ]
    assert sent_chat_ids == [101, 103]


async def test_send_new_captain_and_kicked_notifications():
    """Проверяет пуши новому капитану при передаче короны и кикнутому участнику."""
    event = make_event()
    new_cap = make_user(telegram_id=201, is_bot_active=True)
    kicked = make_user(telegram_id=202, is_bot_active=True)
    team = make_team(event, new_cap, name="Drill Flex")
    team._new_captain_user = new_cap
    team._kicked_user = kicked

    mock_bot = AsyncMock()
    await send_new_captain_notification(team, bot=mock_bot)
    await send_kicked_notification(team, bot=mock_bot)

    sent_chat_ids = [
        call.kwargs["chat_id"] for call in mock_bot.send_message.call_args_list
    ]
    assert sent_chat_ids == [201, 202]


def test_task_dispatcher_enqueues_background_tasks():
    """TaskDispatcher корректно ставит функции уведомлений в FastAPI BackgroundTasks."""
    event = make_event()
    captain = make_user()
    student = make_user()
    team = make_team(event, captain)
    req = make_team_request(event, team, student)

    bg = BackgroundTasks()
    dispatcher = TaskDispatcher(bg)
    dispatcher.on_team_apply(req)
    dispatcher.on_member_kicked(team)

    assert len(bg.tasks) == 2
    assert bg.tasks[0].func is send_apply_notification
    assert bg.tasks[1].func is send_kicked_notification


async def test_run_polling_retries_after_network_error(monkeypatch):
    """При сетевой ошибке на старте polling перезапускается, а не падает."""
    network_error = TelegramNetworkError(
        method=GetMe(),
        message="Cannot connect to host api.telegram.org:443",
    )
    dp = AsyncMock()
    dp.start_polling.side_effect = [network_error, None]
    sleep_mock = AsyncMock()
    monkeypatch.setattr("bot.main.asyncio.sleep", sleep_mock)

    await run_polling(AsyncMock(), dp, initial_retry_delay=5.0, max_retry_delay=60.0)

    assert dp.start_polling.await_count == 2
    sleep_mock.assert_awaited_once_with(5.0)
    assert dp.start_polling.await_args.kwargs["close_bot_session"] is False


async def test_run_polling_exponential_backoff_is_capped(monkeypatch):
    """Задержка между попытками растёт экспоненциально и ограничена максимумом."""
    network_error = TelegramNetworkError(method=GetMe(), message="timeout")
    dp = AsyncMock()
    dp.start_polling.side_effect = [network_error, network_error, network_error, None]
    sleep_mock = AsyncMock()
    monkeypatch.setattr("bot.main.asyncio.sleep", sleep_mock)

    await run_polling(AsyncMock(), dp, initial_retry_delay=5.0, max_retry_delay=8.0)

    assert [call.args[0] for call in sleep_mock.await_args_list] == [5.0, 8.0, 8.0]


async def test_run_polling_stops_on_unauthorized_token(monkeypatch):
    """При неверном BOT_TOKEN polling не уходит в бесконечные повторы."""
    unauthorized = TelegramUnauthorizedError(method=GetMe(), message="Unauthorized")
    dp = AsyncMock()
    dp.start_polling.side_effect = unauthorized
    sleep_mock = AsyncMock()
    monkeypatch.setattr("bot.main.asyncio.sleep", sleep_mock)

    await run_polling(AsyncMock(), dp)

    assert dp.start_polling.await_count == 1
    sleep_mock.assert_not_awaited()


async def test_get_bot_uses_proxy_session_when_configured(monkeypatch):
    """При заданном BOT_PROXY_URL бот создаёт сессию с прокси."""
    monkeypatch.setattr(bot_sender, "_bot_instance", None)
    monkeypatch.setattr(bot_sender, "BOT_TOKEN", "123456:TEST_TOKEN")
    monkeypatch.setattr(bot_sender, "BOT_PROXY_URL", "http://127.0.0.1:2080")

    bot = bot_sender.get_bot()

    assert bot is not None
    assert bot.session._proxy == "http://127.0.0.1:2080"
    await bot.session.close()


async def test_get_bot_uses_static_ip_session_when_configured(monkeypatch):
    """При заданном BOT_API_IP сессия бота резолвит api.telegram.org в этот IP."""
    monkeypatch.setattr(bot_sender, "_bot_instance", None)
    monkeypatch.setattr(bot_sender, "BOT_TOKEN", "123456:TEST_TOKEN")
    monkeypatch.setattr(bot_sender, "BOT_PROXY_URL", "")
    monkeypatch.setattr(bot_sender, "BOT_API_IP", "149.154.167.220")

    bot = bot_sender.get_bot()

    assert bot is not None
    assert isinstance(bot.session, bot_sender._StaticIPSession)
    resolver = bot.session._connector_init["resolver"]
    assert isinstance(resolver, bot_sender._StaticIPResolver)
    results = await resolver.resolve("api.telegram.org", 443, socket.AF_INET)
    assert len(results) == 1
    assert results[0]["host"] == "149.154.167.220"
    assert results[0]["port"] == 443
    await bot.session.close()


async def test_get_bot_prefers_proxy_over_static_ip(monkeypatch):
    """Прокси имеет приоритет над BOT_API_IP."""
    monkeypatch.setattr(bot_sender, "_bot_instance", None)
    monkeypatch.setattr(bot_sender, "BOT_TOKEN", "123456:TEST_TOKEN")
    monkeypatch.setattr(bot_sender, "BOT_PROXY_URL", "http://127.0.0.1:2080")
    monkeypatch.setattr(bot_sender, "BOT_API_IP", "149.154.167.220")

    bot = bot_sender.get_bot()

    assert bot is not None
    assert isinstance(bot.session, bot_sender.AiohttpSession)
    assert not isinstance(bot.session, bot_sender._StaticIPSession)
    assert bot.session._proxy == "http://127.0.0.1:2080"
    await bot.session.close()
