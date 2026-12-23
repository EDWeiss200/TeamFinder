"""CLI-команда для создания организатора платформы.

По умолчанию создаёт организатора с данными:
    email:    org@t.ru
    password: 12345
    ФИО:      Организатор

Запуск из каталога backend/src:
    python -m cli.create_organizer
    python cli/create_organizer.py

Если пользователь с таким email уже существует, скрипт обновляет его роль
на ORGANIZER, сбрасывает пароль и включает аккаунт.
"""

import argparse
import asyncio
import sys
from pathlib import Path

# Позволяет запускать файл напрямую из любого рабочего каталога.
SRC_DIR = Path(__file__).resolve().parents[1]
if str(SRC_DIR) not in sys.path:
    sys.path.insert(0, str(SRC_DIR))

from sqlalchemy import select  # noqa: E402

from auth.auth import password_helper  # noqa: E402
from database.database import async_session_maker  # noqa: E402
from models.enums import UserRole  # noqa: E402
from models.user import User  # noqa: E402

DEFAULT_EMAIL = "org@t.ru"
DEFAULT_PASSWORD = "12345"
DEFAULT_FULL_NAME = "Организатор"


async def create_organizer(
    email: str = DEFAULT_EMAIL,
    password: str = DEFAULT_PASSWORD,
    full_name: str = DEFAULT_FULL_NAME,
    update_existing: bool = True,
) -> User:
    """Создать организатора или обновить существующий аккаунт с тем же email."""
    normalized_email = email.strip().lower()
    hashed_password = password_helper.hash(password)

    async with async_session_maker() as session:
        result = await session.execute(
            select(User).where(User.email == normalized_email)
        )
        existing_user = result.scalar_one_or_none()

        if existing_user is not None:
            if not update_existing:
                raise ValueError(
                    f"Пользователь с email '{normalized_email}' уже существует"
                )

            existing_user.hashed_password = hashed_password
            existing_user.role = UserRole.ORGANIZER
            existing_user.is_superuser = False
            existing_user.is_active = True
            existing_user.is_verified = True
            if full_name:
                existing_user.full_name = full_name

            await session.commit()
            await session.refresh(existing_user)
            print(
                "Организатор обновлён: "
                f"ID={existing_user.id}, Email={existing_user.email}, "
                f"Роль={existing_user.role.value}"
            )
            return existing_user

        new_user = User(
            email=normalized_email,
            hashed_password=hashed_password,
            full_name=full_name,
            role=UserRole.ORGANIZER,
            is_active=True,
            is_superuser=False,
            is_verified=True,
            skills=[],
            specializations=[],
        )
        session.add(new_user)
        await session.commit()
        await session.refresh(new_user)
        print(
            "Организатор успешно создан: "
            f"ID={new_user.id}, Email={new_user.email}, "
            f"Роль={new_user.role.value}"
        )
        return new_user


def main() -> None:
    """Точка входа CLI."""
    parser = argparse.ArgumentParser(
        description="Создание организатора платформы TeamFinder"
    )
    parser.add_argument(
        "--email",
        type=str,
        default=DEFAULT_EMAIL,
        help=f"Email организатора (по умолчанию {DEFAULT_EMAIL})",
    )
    parser.add_argument(
        "--password",
        type=str,
        default=DEFAULT_PASSWORD,
        help=f"Пароль организатора (по умолчанию {DEFAULT_PASSWORD})",
    )
    parser.add_argument(
        "--full-name",
        type=str,
        default=DEFAULT_FULL_NAME,
        help=f"ФИО организатора (по умолчанию {DEFAULT_FULL_NAME})",
    )
    parser.add_argument(
        "--no-update-existing",
        action="store_true",
        help="Завершиться с ошибкой, если пользователь с таким email уже есть",
    )

    args = parser.parse_args()

    if not args.email.strip() or "@" not in args.email:
        print("Ошибка: укажите корректный email.")
        sys.exit(1)

    if not args.password:
        print("Ошибка: пароль не может быть пустым.")
        sys.exit(1)

    try:
        asyncio.run(
            create_organizer(
                email=args.email,
                password=args.password,
                full_name=args.full_name,
                update_existing=not args.no_update_existing,
            )
        )
    except ValueError as error:
        print(f"Ошибка: {error}")
        sys.exit(1)


if __name__ == "__main__":
    main()
