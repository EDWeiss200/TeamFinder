"""CLI-скрипт заполнения БД тестовыми данными для ручного тестирования.

Создаёт:
- организаторов org1@t.ru, org2@t.ru, org3@t.ru (пароль: 12345)[cite: 9];
- 100 участников t1@t.ru .. t100@t.ru с разными профилями, стеком и ролями (пароль: 12345)[cite: 9];
- несколько мероприятий в разных статусах и форматах;
- команды, регистрации, заявки/инвайты, пару сабмитов и одиночек для авто-матчинга[cite: 8, 9].

Запуск из backend/src:
    python -m cli.seed_test_data
    python -m cli.seed_test_data --participants 120 --organizers 3
"""

import argparse
import asyncio
import random
import secrets
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Dict, List, Optional, Sequence

SRC_DIR = Path(__file__).resolve().parents[1]
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from sqlalchemy import select  # noqa: E402

from auth.auth import password_helper  # noqa: E402
from database.database import async_session_maker  # noqa: E402
from models.enums import (  # noqa: E402
    EventFormat,
    EventStatus,
    ParticipantSpecialization,
    TeamRequestStatus,
    TeamRequestType,
    UserRole,
)
from models.event import Event, EventRegistration  # noqa: E402
from models.submission import Submission  # noqa: E402
from models.team import Team, TeamRequest  # noqa: E402
from models.user import User  # noqa: E402

DEFAULT_PASSWORD = "12345"

FIRST_NAMES = [
    "Артём", "Анна", "Мария", "Данил", "София", "Илья", "Елизавета", "Максим",
    "Дарья", "Кирилл", "Полина", "Никита", "Анастасия", "Егор", "Алина", "Роман",
    "Виктория", "Тимофей", "Ксения", "Глеб", "Валерия", "Матвей", "Екатерина", "Степан",
]
LAST_NAMES = [
    "Смирнов", "Иванов", "Кузнецов", "Попов", "Соколов", "Лебедев", "Козлов", "Новиков",
    "Морозов", "Петров", "Волков", "Соловьёв", "Васильев", "Зайцев", "Павлов", "Семёнов",
    "Голубев", "Виноградов", "Богданов", "Воробьёв", "Фёдоров", "Михайлов", "Беляев", "Тарасов",
]
UNIVERSITIES = [
    ("СФУ ИКИТ", ["КИ23-10Б", "КИ24-15Б", "КИ25-20Б", "ИБ24-05Б"]),
    ("НГУ ФИТ", ["23201", "24204", "25202"]),
    ("ИТМО", ["M3301", "K3340", "M3205"]),
    ("ТПУ ИШИТР", ["8В31", "8В42", "8В51"]),
]
SKILLS_BY_SPEC: Dict[ParticipantSpecialization, List[str]] = {
    ParticipantSpecialization.BACKEND: ["Python", "FastAPI", "PostgreSQL", "SQLAlchemy", "Redis", "Docker", "C#"],
    ParticipantSpecialization.FRONTEND: ["React", "TypeScript", "Vite", "Next.js", "Tailwind", "Axios"],
    ParticipantSpecialization.MOBILE: ["Kotlin", "Jetpack Compose", "Flutter", "SwiftUI"],
    ParticipantSpecialization.DESIGN: ["Figma", "UI Kit", "Prototyping", "Design Systems"],
    ParticipantSpecialization.AI_ML: ["PyTorch", "scikit-learn", "RAG", "LangChain", "Pandas"],
    ParticipantSpecialization.MANAGEMENT: ["Product Discovery", "Jira", "Pitch Deck", "CustDev"],
    ParticipantSpecialization.QA_DEVOPS: ["pytest", "GitHub Actions", "Nginx", "Caddy", "Linux"],
}
TEAM_PREFIXES = [
    "Drill Flex", "NullPointer", "Async Minds", "Kernel Panic", "ByteForge",
    "Neon Stack", "ProdReady", "ZeroDowntime", "LatteOps", "Commit crew",
    "VectorLab", "Debuggers", "Cloud Nine", "Syntax Error", "ShipIt",
]
BIOS = [
    "Люблю быстрые прототипы и чистый код к дедлайну.",
    "Ищу команду с огоньком в глазах — доведём идею до рабочего демо.",
    "Опыт на вузовских хакатонах, умею собирать MVP за ночь.",
    "Готов взять ответственность за архитектуру и презентацию.",
    "Быстро вникаю в чужой код и не боюсь сложных задач.",
]


def _pick_specializations(rng: random.Random, idx: int) -> List[str]:
    all_specs = [s.value for s in ParticipantSpecialization]
    # Первые участники распределяются равномерно по ролям для предсказуемого теста матчинга
    primary = all_specs[idx % len(all_specs)]
    result = [primary]
    if rng.random() < 0.45:
        secondary = rng.choice(all_specs)
        if secondary != primary:
            result.append(secondary)
    return result


def _pick_skills(rng: random.Random, specs: Sequence[str]) -> List[str]:
    pool: List[str] = []
    for spec_str in specs:
        spec = ParticipantSpecialization(spec_str)
        pool.extend(SKILLS_BY_SPEC[spec])
    rng.shuffle(pool)
    return list(dict.fromkeys(pool[: rng.randint(2, 4)]))


def _build_events_spec(now: datetime, organizer_ids: List[uuid.UUID]) -> List[dict]:
    org1 = organizer_ids[0]
    org2 = organizer_ids[1 % len(organizer_ids)]
    org3 = organizer_ids[2 % len(organizer_ids)]

    return [
        {
            "key": "main_reg",
            "title": "О! Хакатон 2026",
            "short_description": "Главный хакатон с открытой регистрацией, командами и одиночками для матчинга.",
            "description_md": "## Кейс\nСоберите рабочий сервис за выходные.\n\n- Чекпоинт в субботу\n- Питч в воскресенье",
            "organizer_name": "СФУ ИКИТ",
            "organizer_id": org1,
            "status": EventStatus.REGISTRATION,
            "format": EventFormat.HYBRID,
            "tags": ["Хакатон", "Веб-разработка", "AI"],
            "theme_color": "#0044FF",
            "is_public": True,
            "is_featured": True,
            "invite_code": "seed-ohack-2026",
            "min_team_size": 3,
            "max_team_size": 5,
            "registration_start": now - timedelta(days=7),
            "registration_end": now + timedelta(days=10),
            "event_start": now + timedelta(days=12),
            "submission_deadline": now + timedelta(days=14),
            "event_end": now + timedelta(days=15),
            "custom_fields_schema": [
                {
                    "id": "tshirt",
                    "label": "Размер футболки",
                    "type": "select",
                    "options": ["S", "M", "L", "XL"],
                    "required": True,
                },
                {
                    "id": "track",
                    "label": "Предпочтительный трек",
                    "type": "text",
                    "required": False,
                },
            ],
        },
        {
            "key": "team_lock_event",
            "title": "AI & Data Sprint",
            "short_description": "Составы заморожены — удобно проверять сабмиты и God Mode.",
            "description_md": "## Трек ML/AI\nОбучите модель и подготовьте демо-стенд.",
            "organizer_name": "Сибирский AI-клуб",
            "organizer_id": org2,
            "status": EventStatus.TEAM_LOCK,
            "format": EventFormat.ONLINE,
            "tags": ["ML", "Data Science", "Спринт"],
            "theme_color": "#FF5733",
            "is_public": True,
            "is_featured": True,
            "invite_code": "seed-ai-sprint",
            "min_team_size": 2,
            "max_team_size": 4,
            "registration_start": now - timedelta(days=20),
            "registration_end": now - timedelta(days=2),
            "event_start": now + timedelta(days=1),
            "submission_deadline": now + timedelta(days=5),
            "event_end": now + timedelta(days=6),
            "custom_fields_schema": None,
        },
        {
            "key": "closed_event",
            "title": "Кафедральный кубок (закрытый)",
            "short_description": "Приватное событие по инвайт-коду для проверки доступа.",
            "description_md": "Доступ только по прямой ссылке `seed-dept-cup`.",
            "organizer_name": "Кафедра ИТ",
            "organizer_id": org1,
            "status": EventStatus.REGISTRATION,
            "format": EventFormat.OFFLINE,
            "tags": ["Закрытый", "Очно"],
            "theme_color": "#111827",
            "is_public": False,
            "is_featured": False,
            "invite_code": "seed-dept-cup",
            "min_team_size": 2,
            "max_team_size": 4,
            "registration_start": now - timedelta(days=3),
            "registration_end": now + timedelta(days=14),
            "event_start": now + timedelta(days=16),
            "submission_deadline": now + timedelta(days=18),
            "event_end": now + timedelta(days=19),
            "custom_fields_schema": None,
        },
        {
            "key": "finished_event",
            "title": "Autumn Code Cup (архив)",
            "short_description": "Завершённый хакатон для проверки запрета правок в God Mode.",
            "description_md": "Итоги подведены, архивная витрина.",
            "organizer_name": "Tech Hub",
            "organizer_id": org3,
            "status": EventStatus.FINISHED,
            "format": EventFormat.HYBRID,
            "tags": ["Архив", "Финал"],
            "theme_color": "#0F766E",
            "is_public": True,
            "is_featured": False,
            "invite_code": "seed-autumn-cup",
            "min_team_size": 3,
            "max_team_size": 5,
            "registration_start": now - timedelta(days=60),
            "registration_end": now - timedelta(days=45),
            "event_start": now - timedelta(days=40),
            "submission_deadline": now - timedelta(days=35),
            "event_end": now - timedelta(days=30),
            "custom_fields_schema": None,
        },
    ]


async def seed(participants_count: int = 100, organizers_count: int = 3) -> None:
    rng = random.Random(42)
    now = datetime.now(timezone.utc)
    hashed_password = password_helper.hash(DEFAULT_PASSWORD)

    async with async_session_maker() as session:
        # 1. Организаторы org{i}@t.ru
        organizers: List[User] = []
        for i in range(1, organizers_count + 1):
            email = f"org{i}@t.ru"
            user = (
                await session.execute(select(User).where(User.email == email))
            ).scalar_one_or_none()
            if user is None:
                user = User(
                    email=email,
                    hashed_password=hashed_password,
                    full_name=f"{FIRST_NAMES[i % len(FIRST_NAMES)]} {LAST_NAMES[i % len(LAST_NAMES)]} (Орг)",
                    nickname=f"org_lead_{i}",
                    role=UserRole.ORGANIZER,
                    university="СФУ ИКИТ",
                    bio="Организатор студенческих хакатонов и спринтов.",
                    skills=[],
                    specializations=[],
                    telegram_username=f"teamfinder_org_{i}",
                    is_active=True,
                    is_verified=True,
                )
                session.add(user)
                await session.flush()
            organizers.append(user)

        # 2. Участники t{i}@t.ru
        participants: List[User] = []
        for i in range(1, participants_count + 1):
            email = f"t{i}@t.ru"
            user = (
                await session.execute(select(User).where(User.email == email))
            ).scalar_one_or_none()
            if user is None:
                uni, groups = UNIVERSITIES[i % len(UNIVERSITIES)]
                specs = _pick_specializations(rng, i)
                full_name = f"{FIRST_NAMES[i % len(FIRST_NAMES)]} {LAST_NAMES[(i * 3) % len(LAST_NAMES)]}"
                user = User(
                    email=email,
                    hashed_password=hashed_password,
                    full_name=full_name,
                    nickname=f"dev_{i}",
                    university=uni,
                    study_group=groups[i % len(groups)],
                    course=(i % 5) + 1,
                    bio=rng.choice(BIOS),
                    skills=_pick_skills(rng, specs),
                    specializations=specs,
                    vk_url=f"https://vk.com/id{100000 + i}",
                    github_url=f"https://github.com/student-t{i}",
                    telegram_username=f"t_user_{i}",
                    is_active=True,
                    is_verified=True,
                )
                session.add(user)
                await session.flush()
            participants.append(user)

        # 3. Мероприятия
        events_by_key: Dict[str, Event] = {}
        for spec in _build_events_spec(now, [o.id for o in organizers]):
            key = spec.pop("key")
            existing = (
                await session.execute(
                    select(Event).where(Event.invite_code == spec["invite_code"])
                )
            ).scalar_one_or_none()
            if existing is None:
                existing = Event(**spec)
                session.add(existing)
                await session.flush()
            events_by_key[key] = existing

        main_event = events_by_key["main_reg"]
        sprint_event = events_by_key["team_lock_event"]
        closed_event = events_by_key["closed_event"]
        archive_event = events_by_key["finished_event"]

        # Вспомогательная функция: создать команду и регистрации участников без дублей
        async def ensure_registration(
            event: Event,
            user: User,
            team: Optional[Team] = None,
            joined_at: Optional[datetime] = None,
            custom_answers: Optional[dict] = None,
        ) -> EventRegistration:
            reg = (
                await session.execute(
                    select(EventRegistration).where(
                        EventRegistration.event_id == event.id,
                        EventRegistration.user_id == user.id,
                    )
                )
            ).scalar_one_or_none()
            if reg is None:
                reg = EventRegistration(
                    event_id=event.id,
                    user_id=user.id,
                    team_id=team.id if team else None,
                    joined_team_at=joined_at if team else None,
                    custom_answers=custom_answers,
                )
                session.add(reg)
                await session.flush()
            return reg

        async def ensure_team(
            event: Event,
            name: str,
            captain: User,
            members: Sequence[User],
            needed_roles: Sequence[ParticipantSpecialization],
            max_members: int = 5,
            allow_auto_match: bool = True,
        ) -> Team:
            team = (
                await session.execute(
                    select(Team).where(Team.event_id == event.id, Team.name == name)
                )
            ).scalar_one_or_none()
            if team is None:
                team = Team(
                    event_id=event.id,
                    name=name,
                    description=f"Команда «{name}» для хакатона {event.title}.",
                    captain_id=captain.id,
                    max_members=max_members,
                    needed_roles=[r.value for r in needed_roles],
                    allow_auto_match=allow_auto_match,
                    invite_token=secrets.token_hex(32),
                )
                session.add(team)
                await session.flush()

            for offset, member in enumerate([captain, *members]):
                await ensure_registration(
                    event=event,
                    user=member,
                    team=team,
                    joined_at=now - timedelta(hours=24 - offset),
                    custom_answers={"tshirt": ["M", "L", "XL"][offset % 3]}
                    if event.custom_fields_schema
                    else None,
                )
            return team

        # 4. Наполняем main_reg: 12 команд (48 чел.), 12 одиночек для авто-матчинга (t49..t60)
        main_teams: List[Team] = []
        cursor = 0
        for t_idx in range(12):
            captain = participants[cursor]
            # Часть команд неполная (2-3 чел.), чтобы проверить доукомплектование в авто-матчинге
            size = 5 if t_idx < 5 else (3 if t_idx < 9 else 2)
            members = participants[cursor + 1 : cursor + size]
            cursor += size

            needed = (
                [ParticipantSpecialization.BACKEND, ParticipantSpecialization.DESIGN]
                if t_idx >= 5
                else []
            )
            team_name = f"{TEAM_PREFIXES[t_idx % len(TEAM_PREFIXES)]} #{t_idx + 1}"
            team = await ensure_team(
                event=main_event,
                name=team_name,
                captain=captain,
                members=members,
                needed_roles=needed,
                max_members=5,
                allow_auto_match=(t_idx % 4 != 3),  # у каждой 4-й авто-матчинг выключен
            )
            main_teams.append(team)

        # Одиночки в main_reg (оставляем ровно 12 человек, чтобы проверить и корзины, и остаток)
        solos_main = participants[48:60]
        for s_idx, solo in enumerate(solos_main):
            await ensure_registration(
                event=main_event,
                user=solo,
                team=None,
                custom_answers={"tshirt": ["S", "M", "L"][s_idx % 3]},
            )

        # Заявки и инвайты в main_reg для проверки пайплайна
        sample_requests = [
            (main_teams[5], participants[60], TeamRequestType.APPLICATION, TeamRequestStatus.PENDING_CAPTAIN, "Готов закрыть бэкенд на FastAPI!"),
            (main_teams[6], participants[61], TeamRequestType.INVITE, TeamRequestStatus.PENDING_USER, "Приглашаем в команду, нужен фронтенд."),
        ]
        for team, candidate, req_type, status, msg in sample_requests:
            await ensure_registration(main_event, candidate, team=None)
            exists_req = (
                await session.execute(
                    select(TeamRequest).where(
                        TeamRequest.team_id == team.id,
                        TeamRequest.user_id == candidate.id,
                        TeamRequest.status.in_([
                            TeamRequestStatus.PENDING_CAPTAIN,
                            TeamRequestStatus.PENDING_USER,
                        ]),
                    )
                )
            ).scalar_one_or_none()
            if exists_req is None:
                session.add(
                    TeamRequest(
                        event_id=main_event.id,
                        team_id=team.id,
                        user_id=candidate.id,
                        request_type=req_type,
                        status=status,
                        message=msg,
                    )
                )

        # 5. Наполняем team_lock_event + готовый сабмит для проверки жюри
        sprint_team = await ensure_team(
            event=sprint_event,
            name="Neural Core",
            captain=participants[62],
            members=participants[63:66],
            needed_roles=[],
            max_members=4,
        )
        existing_sub = (
            await session.execute(
                select(Submission).where(Submission.team_id == sprint_team.id)
            )
        ).scalar_one_or_none()
        if existing_sub is None:
            session.add(
                Submission(
                    event_id=sprint_event.id,
                    team_id=sprint_team.id,
                    submitted_by_user_id=sprint_team.captain_id,
                    github_url="https://github.com/example/neural-core-mvp",
                    presentation_url="https://disk.yandex.ru/d/neural-core-deck",
                    demo_url="https://demo.example.ru",
                    comment="Готовый прототип для ручной проверки.",
                )
            )

        # 6. Закрытое событие и архивное событие (для проверки 409 на God Mode)
        await ensure_team(
            event=closed_event,
            name="Dept Alpha",
            captain=participants[66],
            members=[participants[67]],
            needed_roles=[ParticipantSpecialization.QA_DEVOPS],
            max_members=4,
        )
        await ensure_team(
            event=archive_event,
            name="Archive Winners",
            captain=participants[68],
            members=participants[69:72],
            needed_roles=[],
            max_members=5,
        )

        await session.commit()

    print(f"Готово! Организаторов: {organizers_count}, участников: {participants_count}, пароль: {DEFAULT_PASSWORD}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Наполнение БД тестовыми данными TeamFinder")
    parser.add_argument("--participants", type=int, default=100)
    parser.add_argument("--organizers", type=int, default=3)
    args = parser.parse_args()
    asyncio.run(seed(participants_count=args.participants, organizers_count=args.organizers))


if __name__ == "__main__":
    main()
