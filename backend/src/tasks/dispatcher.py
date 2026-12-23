"""Диспетчер фоновых задач (единый фасад над FastAPI BackgroundTasks)."""

from typing import Iterable, Optional

from fastapi import BackgroundTasks

from models.team import Team, TeamRequest
from models.user import User
from tasks.notifications import (
    send_apply_notification,
    send_broadcast_notification,
    send_captain_approve_notification,
    send_invite_notification,
    send_join_by_token_notification,
    send_kicked_notification,
    send_new_captain_notification,
    send_user_confirm_notification,
)


class TaskDispatcher:
    """Фасад постановки фоновых задач. Позволяет роутерам не зависеть от Telegram и очереди."""

    def __init__(self, background_tasks: BackgroundTasks) -> None:
        self.background_tasks = background_tasks

    def on_team_apply(self, req: TeamRequest) -> None:
        self.background_tasks.add_task(send_apply_notification, req)

    def on_team_invite(self, req: TeamRequest) -> None:
        self.background_tasks.add_task(send_invite_notification, req)

    def on_captain_approve(self, req: TeamRequest) -> None:
        self.background_tasks.add_task(send_captain_approve_notification, req)

    def on_user_confirm(self, req: TeamRequest) -> None:
        self.background_tasks.add_task(send_user_confirm_notification, req)

    def on_join_by_token(self, team: Team) -> None:
        self.background_tasks.add_task(send_join_by_token_notification, team)

    def on_team_leave(self, team: Optional[Team]) -> None:
        if team is not None:
            self.background_tasks.add_task(send_new_captain_notification, team)

    def on_member_kicked(self, team: Optional[Team]) -> None:
        if team is not None:
            self.background_tasks.add_task(send_kicked_notification, team)

    def on_broadcast(
        self,
        users: Iterable[User],
        text: str,
        event_title: Optional[str] = None,
    ) -> None:
        self.background_tasks.add_task(
            send_broadcast_notification,
            list(users),
            text,
            event_title=event_title,
        )
