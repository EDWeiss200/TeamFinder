# Документация REST API для Frontend-разработчика платформы TeamFinder

> **Версия API:** `v1`  
> **Базовый URL (локально):** `http://localhost:8001/api/v1` *(в Docker Compose — `http://localhost:8000/api/v1`)*  
> **Интерактивная спецификация Swagger (OpenAPI):** `http://localhost:8001/docs`  
> **Статические медиа-файлы:** `http://localhost:8001/static/uploads/...`  
> **Формат данных:** `application/json` (за исключением логина, загрузки файлов и выгрузки Excel)

---

## 📌 Оглавление
1. [Аутентификация, Cookie, CORS и Rate Limiting](#1-аутентификация-cookie-cors-и-rate-limiting)
2. [Легенда статусов готовности эндпоинтов](#2-легенда-статусов-готовности)
3. [Стандарт пагинации ответов](#3-стандарт-пагинации-ответов)
4. [TypeScript типы и интерфейсы (DTO)](#4-typescript-типы-и-интерфейсы)
5. [Эндпоинты авторизации, профиля и загрузки медиа (/auth, /users, /upload)](#5-авторизация-профиль-и-загрузка-медиа)
6. [Эндпоинты мероприятий и одиночек (/events)](#6-мероприятия-и-каталог-одиночек)
7. [Эндпоинты команд (/teams)](#7-команды)
8. [Эндпоинты заявок и инвайтов (/team-requests)](#8-заявки-и-приглашения-в-команды)
9. [Эндпоинты решений и сдачи проектов (/submissions)](#9-сдача-проектов)
10. [Эндпоинты организатора (/organizer)](#10-панель-организатора)
11. [Обработка ошибок и стандартные ответы](#11-обработка-ошибок)

---

## 1. Аутентификация, Cookie, CORS и Rate Limiting

Бэкенд построен на `fastapi-users` и поддерживает **два транспорта JWT-аутентификации** одновременно:

1. **Cookie-транспорт (рекомендуется для веб-фронтенда):**
   * Логин: `POST /api/v1/auth/jwt/login` устанавливает HttpOnly-cookie `teamtinder_session` (время жизни: 8 часов / 28 800 сек).
   * На фронтенде (Axios / `fetch`) обязательно передавать `withCredentials: true` / `credentials: 'include'`.
   * В локальной разработке используется `COOKIE_SECURE=False` (`SameSite=lax`), в production — `COOKIE_SECURE=True` (`SameSite=none`).
2. **Bearer Token транспорт (для мобильных клиентов, Swagger и интеграций):**
   * Логин: `POST /api/v1/auth/bearer/login` возвращает `access_token` (время жизни JWT: 24 часа / 86 400 сек).
   * Для защищенных эндпоинтов передается заголовок:
     ```http
     Authorization: Bearer <ваш_jwt_токен>
     ```

### Rate Limiting (защита от брутфорса и спама)
На критичных эндпоинтах действуют ограничения (`slowapi`):
* `POST /api/v1/auth/jwt/login` — **10 запросов/мин** с одного IP-адреса.
* `POST /api/v1/teams/{team_id}/apply` — **20 запросов/мин** на пользователя.
* `POST /api/v1/teams/{team_id}/invite/{user_id}` — **20 запросов/мин** на пользователя.
* При превышении лимита сервер возвращает `429 Too Many Requests`.

---

## 2. Легенда статусов готовности

| Бейдж | Статус | Значение для фронтендера |
| :---: | :--- | :--- |
| 🟢 | **Готово** | Эндпоинт полностью реализован и покрыт тестами на бэкенде, можно интегрировать. |
| 🟡 | **В разработке** | Схемы и модели готовы, логика в процессе интеграции. |
| ⚪ | **Запланировано** | Финальный контракт зафиксирован по `SPEC.md`, можно готовить UI и моки. |

---

## 3. Стандарт пагинации ответов

Все списочные каталоги (`GET /events`, `GET /events/{id}/solo-participants`, `GET /events/{id}/teams`, `GET /organizer/events/{id}/submissions`) возвращают стандартизированную обертку `PaginatedResponse<T>`:

```json
{
  "items": [],
  "total": 120,
  "page": 1,
  "size": 20,
  "pages": 6
}
```

Единые Query-параметры пагинации:
* `page` (integer, default `1`, $\ge 1$) — номер страницы.
* `size` (integer, default `20`, $1 \le \text{size} \le 100$) — количество элементов на странице.

---

## 4. TypeScript типы и интерфейсы

Вы можете скопировать этот блок напрямую в `src/types/api.ts`:

```typescript
// ==========================================
// Общие типы и пагинация
// ==========================================

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  size: number;
  pages: number;
}

export interface ImageUploadResponse {
  url: string; // Например: "/static/uploads/bb6dfef188ea626b_755664d1.webp"
}

// ==========================================
// Перечисления (Enums)
// ==========================================

export type UserRole = 'participant' | 'organizer' | 'admin';

export type ParticipantSpecialization =
  | 'frontend'
  | 'backend'
  | 'mobile'
  | 'design'
  | 'ai_ml'
  | 'management'
  | 'qa_devops';

export type EventStatus =
  | 'draft'          // Черновик (виден только организатору)
  | 'registration'   // Открыта регистрация, создание команд и переходы
  | 'team_lock'      // Составы команд заморожены, идет работа над задачей
  | 'submission'     // Открыт прием ссылок на репозитории и презентации
  | 'finished';      // Мероприятие завершено (архив)

export type EventFormat = 'offline' | 'online' | 'hybrid';

export type TeamRequestType =
  | 'application'    // Отклик участника в команду
  | 'invite';        // Приглашение капитана участнику

export type TeamRequestStatus =
  | 'pending_captain' // Ждет решения капитана (после отклика студента)
  | 'pending_user'    // Ждет подтверждения от студента (оффер/инвайт от команды)
  | 'accepted'        // Принято, участник зачислен в команду
  | 'rejected'        // Отклонено второй стороной
  | 'cancelled';      // Отозвано автором или отменено системой (овербукинг / TEAM_LOCK)

// ==========================================
// Пользователи и Профиль (User)
// ==========================================

export interface UserRead {
  id: string;                                  // UUID
  email: string;
  is_active: boolean;
  is_superuser: boolean;
  is_verified: boolean;
  role: UserRole;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  university: string | null;
  study_group: string | null;
  course: number | null;                       // 1..6
  bio: string | null;
  skills: string[];                            // Свободные теги: ["React", "FastAPI", "Docker"]
  specializations: ParticipantSpecialization[]; // Строго из каталога (для organizer всегда [])
  vk_url: string | null;
  github_url: string | null;
  telegram_id: number | null;
  telegram_username: string | null;
  is_bot_active: boolean;                      // Привязан ли Telegram-бот и не заблокирован ли он
  created_at: string | null;                   // ISO 8601
}

export interface UserPublicRead {
  id: string;
  role: UserRole;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  university: string | null;
  study_group: string | null;
  course: number | null;
  bio: string | null;
  skills: string[];
  specializations: ParticipantSpecialization[];
  vk_url: string | null;
  github_url: string | null;
  telegram_username: string | null;
  created_at: string | null;
}

export interface UserUpdate {
  full_name?: string;
  nickname?: string | null;
  avatar_url?: string | null;
  university?: string | null;
  study_group?: string | null;
  course?: number | null;
  bio?: string | null;
  skills?: string[];
  specializations?: ParticipantSpecialization[];
  vk_url?: string | null;
  github_url?: string | null;
}

// ==========================================
// Мероприятия (Events)
// ==========================================

export interface CustomFieldSchemaItem {
  id: string;
  label: string;
  type: 'text' | 'select';
  options?: string[];
  required: boolean;
}

export interface EventRead {
  id: string;
  title: string;
  short_description: string;
  organizer_name: string;
  organizer_id: string;
  status: EventStatus;
  format: EventFormat;
  tags: string[];
  banner_url: string | null;
  theme_color: string;                         // HEX: "#0044FF"
  is_public: boolean;
  is_featured: boolean;
  invite_code: string;
  min_team_size: number;
  max_team_size: number;
  registration_start: string;
  registration_end: string;
  event_start: string;
  submission_deadline: string;
  event_end: string;
  created_at: string;
}

export interface EventDetailRead extends EventRead {
  description_md: string;
  custom_fields_schema: CustomFieldSchemaItem[] | Record<string, any> | null;
  my_registration: EventRegistrationRead | null;
}

export interface EventRegistrationRead {
  id: string;
  event_id: string;
  user_id: string;
  team_id: string | null;
  custom_answers: Record<string, any> | null;
  joined_team_at: string | null;
  registered_at: string;
}

export interface EventRegistrationUserRead {
  id: string;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  university: string | null;
  study_group: string | null;
  course: number | null;
  bio: string | null;
  skills: string[];
  specializations: ParticipantSpecialization[];
  telegram_username: string | null;
  vk_url: string | null;
  github_url: string | null;
}

export interface SoloParticipantRead {
  id: string;
  event_id: string;
  user_id: string;
  team_id: null;
  custom_answers: Record<string, any> | null;
  registered_at: string;
  user: EventRegistrationUserRead;
}

export interface UserEventItemRead {
  event: EventRead;
  registration: EventRegistrationRead;
}

// ==========================================
// Команды (Teams)
// ==========================================

export interface TeamMemberRead {
  user_id: string;
  full_name: string;
  nickname: string | null;
  avatar_url: string | null;
  is_captain: boolean;
  specializations: ParticipantSpecialization[];
  skills: string[];
  telegram_username: string | null;
  joined_team_at: string | null;
}

export interface TeamRead {
  id: string;
  event_id: string;
  name: string;
  description: string | null;
  captain_id: string;
  max_members: number;
  needed_roles: ParticipantSpecialization[];   // Теги «Ищем» (строго из ParticipantSpecialization)
  existing_roles: ParticipantSpecialization[]; // Теги «Уже есть» (уникальные specializations участников)
  members_count: number;
  members: TeamMemberRead[];
  allow_auto_match: boolean;
  created_at: string;
}

export interface TeamDetailRead extends TeamRead {
  invite_token: string | null;                 // Доступен строго членам команды, организатору и админу; иначе null
  is_user_member: boolean;
  is_user_captain: boolean;
}

export interface TeamCreate {
  name: string;                                // Минимум 2 непробельных символа
  description?: string | null;
  max_members?: number;                        // В рамках [event.min_team_size, event.max_team_size]
  needed_roles?: ParticipantSpecialization[];  // Количество не превышает (max_members - 1)
  allow_auto_match?: boolean;
}

export interface TeamUpdate {
  name?: string;
  description?: string | null;
  max_members?: number;
  needed_roles?: ParticipantSpecialization[];
  allow_auto_match?: boolean;
}

// ==========================================
// Заявки и приглашения (Team Requests)
// ==========================================

export interface TeamApplicationCreate {
  message?: string | null;
  target_role?: ParticipantSpecialization | null;
}

export interface TeamInviteCreate {
  message?: string | null;
  target_role?: ParticipantSpecialization | null;
}

export interface TeamRequestRead {
  id: string;
  event_id: string;
  team_id: string;
  team_name: string | null;
  user_id: string;
  user: EventRegistrationUserRead | null;
  target_role: ParticipantSpecialization | null;
  message: string | null;
  request_type: TeamRequestType;
  status: TeamRequestStatus;
  created_at: string;
  updated_at: string;
}

// ==========================================
// Сдача решений (Submissions)
// ==========================================

export interface SubmissionCreate {
  github_url: string;
  presentation_url?: string | null;
  demo_url?: string | null;
  comment?: string | null;
}

export interface SubmissionRead {
  id: string;
  event_id: string;
  team_id: string;
  submitted_by_user_id: string;
  github_url: string;
  presentation_url: string | null;
  demo_url: string | null;
  comment: string | null;
  submitted_at: string;
}
```

---

## 5. Авторизация, профиль и загрузка медиа

### 🟢 `POST /api/v1/auth/jwt/login` — Вход в систему (Cookie-сессия)
* **Rate Limit:** 10 req/min с одного IP (`429 Too Many Requests`).
* **Формат данных:** `application/x-www-form-urlencoded` (стандарт OAuth2).
* **Параметры формы:**
  * `username` (string, required) — Email пользователя.
  * `password` (string, required) — Пароль.
* **Ответ `204 No Content`:** устанавливает HttpOnly-cookie `teamtinder_session`.

---

### 🟢 `POST /api/v1/auth/bearer/login` — Вход в систему (Bearer Token)
* **Формат данных:** `application/x-www-form-urlencoded`.
* **Параметры формы:** `username` (email) и `password`.
* **Ответ `200 OK`:**
  ```json
  {
    "access_token": "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...",
    "token_type": "bearer"
  }
  ```

---

### 🟢 `POST /api/v1/auth/register` — Регистрация пользователя
* **Формат данных:** `application/json`
* **Тело запроса:**
  ```json
  {
    "email": "student@sfu-kras.ru",
    "password": "strongPassword123",
    "full_name": "Иванов Иван Иванович",
    "nickname": "DrillMaster",
    "university": "СФУ ИКИТ",
    "study_group": "КИ25-20Б",
    "course": 3,
    "specializations": ["frontend"],
    "skills": ["React", "TypeScript", "Tailwind"]
  }
  ```
* **Примечание:** поля в `specializations` валидируются строго по `ParticipantSpecialization` (произвольные строки вернут `422 Unprocessable Entity`).
* **Ответ `201 Created`:** возвращает объект `UserRead`.

---

### 🟢 `POST /api/v1/auth/jwt/logout` и `POST /api/v1/auth/bearer/logout` — Выход из системы
* **Авторизация:** Требуется.
* **Ответ `204 No Content`** (или `200 OK` для Bearer).

---

### 🟢 `GET /api/v1/users/me` — Профиль текущего пользователя
* **Авторизация:** Требуется.
* **Ответ `200 OK`:** полный объект `UserRead` (включая приватные поля `email`, `telegram_id`, `is_bot_active`).

---

### 🟢 `PATCH /api/v1/users/me` — Редактирование профиля
* **Авторизация:** Требуется.
* **Тело запроса:** любые поля из схемы `UserUpdate` (частичное обновление).
* **Важно:** для пользователей с ролью `organizer` поле `specializations` принудительно сохраняется как пустой массив `[]`.
* **Ответ `200 OK`:** обновленный объект `UserRead`.

---

### 🟢 `POST /api/v1/users/me/change-password` — Безопасная смена пароля
* **Авторизация:** Требуется.
* **Тело запроса:**
  ```json
  {
    "old_password": "strongPassword123",
    "new_password": "superNewPassword456"
  }
  ```
  *(минимум 8 символов; новый пароль не может совпадать со старым)*
* **Ответ `200 OK`:** `{"detail": "Пароль успешно изменен"}`.

---

### 🟢 `GET /api/v1/users/me/events` — Список мероприятий текущего пользователя
* **Авторизация:** Требуется.
* **Назначение:** виджет «Ваше текущее событие» на главной и блок «Ваши события» в профиле.
* **Ответ `200 OK`:** массив `UserEventItemRead[]`:
  ```json
  [
    {
      "event": { /* EventRead */ },
      "registration": { /* EventRegistrationRead */ }
    }
  ]
  ```

---

### 🟢 `POST /api/v1/users/me/telegram-bind-link` — Deep-link для привязки Telegram-бота
* **Авторизация:** Требуется.
* **Логика:** генерирует одноразовый токен с **TTL 15 минут** и сбрасывает предыдущий токен.
* **Ответ `200 OK`:**
  ```json
  {
    "bind_url": "https://t.me/TeamFinderBot?start=bind_a9b8c7d6e5f4..."
  }
  ```
* **UI/UX сценарий:** открывайте ссылку в новой вкладке. После нажатия «Запустить» в Telegram бот привязывает `telegram_id` и активирует уведомления. По истечении 15 минут пользователь должен запросить ссылку повторно.

---

### 🟢 `GET /api/v1/users/{user_id}` — Публичный профиль участника по ID
* **Авторизация:** Требуется (доступно любому авторизованному пользователю).
* **Назначение:** просмотр карточки кандидата из каталога одиночек или команды.
* **Безопасность:** возвращает схему `UserPublicRead` — **не содержит** `email`, `hashed_password`, `telegram_id`, `is_superuser`.
* **Ответ `200 OK`:** объект `UserPublicRead`.

---

### 🟢 `POST /api/v1/upload/image` — Загрузка изображения (аватарка или баннер)
* **Авторизация:** Требуется.
* **Формат данных:** `multipart/form-data`, поле `file`.
* **Валидация:** форматы JPEG, PNG, WebP; размер до **5 МБ**. Изображение проверяется через Pillow и автоматически конвертируется в `.webp`.
* **Ответ `200 OK`:**
  ```json
  {
    "url": "/static/uploads/bb6dfef188ea626b_755664d1.webp"
  }
  ```
* **Двухшаговый сценарий на фронтенде:**
  1. Отправьте файл в `POST /api/v1/upload/image` и получите `url`.
  2. Передайте полученный `url` в поле `avatar_url` через `PATCH /api/v1/users/me` (для аватарки) либо в поле `banner_url` через `POST/PATCH /api/v1/organizer/events` (для баннера хакатона).

---

## 6. Мероприятия и каталог одиночек

### 🟢 `GET /api/v1/events` — Каталог публичных мероприятий
* **Авторизация:** Не требуется.
* **Query-параметры:**
  * `is_featured` (boolean, optional) — фильтр для верхнего Hero-слайдера.
  * `status` (EventStatus, optional) — фильтр по статусу (`registration`, `team_lock`, `submission`, `finished`).
  * `page` (integer, default `1`, $\ge 1$) и `size` (integer, default `20`, $1 \dots 100$).
* **Примечание:** автоматически применяет ленивые переходы статусов по дедлайнам (если у события истек `registration_end`, оно переводится в `team_lock` и не попадает в выдачу с фильтром `status=registration`).
* **Ответ `200 OK`:** `PaginatedResponse<EventRead>`.

---

### 🟢 `GET /api/v1/events/{event_id_or_invite_code}` — Детальная страница мероприятия
* **Авторизация:** Опциональна (если пользователь авторизован, возвращается заполненное поле `my_registration`).
* **Параметры пути:** `UUID` события или его `invite_code` (для доступа к закрытым ивентам с `is_public=false`).
* **Безопасность:** мероприятия со статусом `draft` скрыты от обычных пользователей (`404 Not Found`) и доступны только их организатору.
* **Ответ `200 OK`:** объект `EventDetailRead`:
  ```json
  {
    "id": "a0000000-0000-0000-0000-000000000001",
    "title": "О! Хакатон",
    "short_description": "Ежегодный хакатон по веб-сервисам и AI.",
    "description_md": "# О! Хакатон 2026\n\nСоздайте студенческий сервис...",
    "organizer_name": "СФУ ИКИТ",
    "organizer_id": "b0000000-0000-0000-0000-000000000001",
    "status": "registration",
    "format": "hybrid",
    "tags": ["Хакатон", "Веб-разработка"],
    "banner_url": "/static/uploads/banner.webp",
    "theme_color": "#0044FF",
    "is_public": true,
    "is_featured": true,
    "invite_code": "ohack2026",
    "min_team_size": 3,
    "max_team_size": 5,
    "registration_start": "2026-11-01T00:00:00Z",
    "registration_end": "2026-11-10T23:59:59Z",
    "event_start": "2026-11-12T10:00:00Z",
    "submission_deadline": "2026-11-14T18:00:00Z",
    "event_end": "2026-11-14T21:00:00Z",
    "created_at": "2026-11-01T00:00:00Z",
    "custom_fields_schema": [
      {
        "id": "tshirt",
        "label": "Размер футболки",
        "type": "select",
        "options": ["S", "M", "L", "XL"],
        "required": true
      }
    ],
    "my_registration": null
  }
  ```

---

### 🟢 `POST /api/v1/events/{event_id}/register` — Регистрация участника на мероприятие
* **Авторизация:** Требуется.
* **Тело запроса:**
  ```json
  {
    "custom_answers": {
      "tshirt": "L"
    }
  }
  ```
* **Ответ `200 OK`:** объект `EventRegistrationRead`.
* **Ошибки:**
  * `422 Unprocessable Entity` — не заполнено обязательное поле из `custom_fields_schema` или выбрано недопустимое значение для `select`.
  * `400 Bad Request` — регистрация закрыта, дедлайн истек или пользователь уже зарегистрирован.

---

### 🟢 `GET /api/v1/events/{event_id}/solo-participants` — Каталог свободных одиночек
* **Авторизация:** Требуется.
* **Назначение:** экран «Пригласить участников в команду» (возвращает зарегистрированных участников с `team_id === null`).
* **Query-параметры:**
  * `specialization` (string, optional) — фильтр по специализации (например, `backend`).
  * `skills` (string[], optional) — фильтр по навыкам (`?skills=React&skills=Docker`).
  * `tags` (string[], optional) — универсальный фильтр (объединяется со `specialization` и `skills`).
  * `page` (default `1`), `size` (default `20`).
* **Ответ `200 OK`:** `PaginatedResponse<SoloParticipantRead>`.

---

## 7. Команды

### 🟢 `GET /api/v1/events/{event_id}/teams` — Каталог команд мероприятия
* **Авторизация:** Не требуется.
* **Query-параметры:**
  * `needed_role` (ParticipantSpecialization, optional) — только команды, ищущие эту роль.
  * `has_free_slots` (boolean, optional) — только команды со свободными местами (`true`) или полностью укомплектованные (`false`).
  * `page` (default `1`), `size` (default `20`).
* **Важно:** поле `existing_roles` («Уже есть») формируется строго из уникальных `specializations` участников команды (без `skills`).
* **Ответ `200 OK`:** `PaginatedResponse<TeamRead>`:
  ```json
  {
    "items": [
      {
        "id": "c0000000-0000-0000-0000-000000000001",
        "event_id": "a0000000-0000-0000-0000-000000000001",
        "name": "Drill Flex",
        "description": "Разрабатываем сервис для поиска тиммейтов",
        "captain_id": "e2f1e29c-9c71-424a-9351-40beff64e5aa",
        "max_members": 5,
        "needed_roles": ["backend", "design"],
        "existing_roles": ["frontend"],
        "members_count": 1,
        "members": [
          {
            "user_id": "e2f1e29c-9c71-424a-9351-40beff64e5aa",
            "full_name": "Иванов Иван",
            "nickname": "DrillMaster",
            "avatar_url": "/static/uploads/ava1.webp",
            "is_captain": true,
            "specializations": ["frontend"],
            "skills": ["React", "TypeScript"],
            "telegram_username": "ivanov_dev",
            "joined_team_at": "2026-11-01T12:00:00Z"
          }
        ],
        "allow_auto_match": true,
        "created_at": "2026-11-01T12:00:00Z"
      }
    ],
    "total": 1,
    "page": 1,
    "size": 20,
    "pages": 1
  }
  ```

---

### 🟢 `POST /api/v1/events/{event_id}/teams` — Создание команды
* **Авторизация:** Требуется. Пользователь обязан быть зарегистрирован на мероприятие и не состоять в другой команде.
* **Тело запроса (`TeamCreate`):**
  ```json
  {
    "name": "Drill Flex",
    "description": "Ищем сильного бэкендера и UI/UX дизайнера",
    "max_members": 5,
    "needed_roles": ["backend", "design"],
    "allow_auto_match": true
  }
  ```
* **Валидация:**
  * название уникально в рамках события (без учета регистра) и содержит минимум 2 непробельных символа;
  * `event.min_team_size` $\le$ `max_members` $\le$ `event.max_team_size`;
  * количество ролей в `needed_roles` $\le$ `max_members - 1` (так как 1 слот уже занят капитаном).
* **Побочный эффект:** все предыдущие активные заявки создателя на это событие автоматически переводятся в `cancelled`.
* **Ответ `200 OK`:** объект `TeamDetailRead` (включая секретный `invite_token`).
* **Ошибки:** `409 Conflict` (уже в команде или регистрация закрыта), `400 Bad Request` (дубликат названия, не зарегистрирован, превышены лимиты).

---

### 🟢 `GET /api/v1/teams/{team_id}` — Детальная карточка команды
* **Авторизация:** Опциональна.
* **Безопасность токена:** поле `invite_token` возвращается **строго** подтвержденным членам команды, организатору данного мероприятия или супер-админу. Для всех остальных пользователей (включая анонимов) оно равно `null`.
* **Ответ `200 OK`:** объект `TeamDetailRead` (с флагами `is_user_member` и `is_user_captain`).

---

### 🟢 `PATCH /api/v1/teams/{team_id}` — Редактирование команды
* **Авторизация:** Требуется (только капитан команды, организатор хакатона или супер-админ).
* **Ограничение по фазам:** после окончания регистрации (`team_lock`) редактировать команду может только организатор или супер-админ (капитан получит `409 Conflict`).
* **Тело запроса:** любые поля `TeamUpdate`. Нельзя уменьшить `max_members` ниже текущего числа участников.
* **Ответ `200 OK`:** обновленный объект `TeamDetailRead`.

---

### 🟢 `POST /api/v1/teams/{team_id}/regenerate-token` — Перевыпуск инвайт-ссылки
* **Авторизация:** Требуется (только капитан команды в фазе `registration`).
* **Ответ `200 OK`:** `{"invite_token": "new_hex_token_64_chars..."}`.

---

### 🟢 `POST /api/v1/teams/join-by-token/{invite_token}` — Мгновенное вступление по инвайт-ссылке
* **Авторизация:** Требуется.
* **Логика:**
  * если пользователь еще не был зарегистрирован на мероприятие, регистрация создается автоматически;
  * закрывается **не более одной** совпавшей роли в `needed_roles` (защита от «бага фулстека»);
  * все остальные активные заявки пользователя на этом ивенте отменяются (`cancelled`);
  * если занято последнее свободное место в команде, все висящие заявки и офферы этой команды аннулируются (`cancelled`).
* **Ответ `200 OK`:** объект `TeamDetailRead`.
* **Ошибки:** `404 Not Found` (неверный токен), `409 Conflict` (регистрация закрыта, команда полна или пользователь уже в команде).

---

### 🟢 `POST /api/v1/teams/{team_id}/leave` — Выход из команды
* **Авторизация:** Требуется (только в фазе `registration`).
* **Логика:**
  * при выходе обычного участника он возвращается в каталог одиночек (`team_id = null`);
  * при выходе капитана права передаются участнику с самым ранним `joined_team_at` (ему отправляется уведомление в Telegram);
  * если капитан был единственным участником — команда удаляется, а висящие заявки команды отменяются.
* **Ответ `200 OK`:** обновленный объект `TeamDetailRead`, либо `null` (если команда была расформирована).

---

### 🟢 `DELETE /api/v1/teams/{team_id}/members/{user_id}` — Исключение (кик) участника
* **Авторизация:** Требуется (только капитан команды в фазе `registration`; капитан не может исключить сам себя).
* **Ответ `200 OK`:** обновленный объект `TeamDetailRead` (или `null`, если команда опустела).

---

## 8. Заявки и приглашения в команды

В системе действует **Unified Request State Machine** с двойным подтверждением, разрешением встречных заявок (**Anti-Collision**) и защитой от овербукинга офферов. Все действия с заявками доступны строго в фазе `registration`.

### 🟢 `GET /api/v1/events/{event_id}/my-requests` — Список заявок и приглашений
* **Авторизация:** Требуется.
* **Логика выдачи:**
  * если текущий пользователь является **капитаном команды** на этом мероприятии — возвращаются все входящие и исходящие заявки его команды (`team_id == my_team.id`);
  * иначе возвращаются все личные отклики и входящие инвайты самого пользователя (`user_id == current_user.id`).
* **Ответ `200 OK`:** массив `TeamRequestRead[]` (каждый элемент содержит `team_name` и безопасный профиль `user` без приватных полей).

---

### 🟢 `POST /api/v1/teams/{team_id}/apply` — Отклик одиночки в команду
* **Авторизация:** Требуется (участник должен быть зарегистрирован на мероприятие и не состоять в команде).
* **Rate Limit:** 20 req/min на пользователя (`429 Too Many Requests`).
* **Тело запроса (`TeamApplicationCreate`, опционально):**
  ```json
  {
    "message": "Привет! Пишу на React и TypeScript, готов взять фронтенд.",
    "target_role": "frontend"
  }
  ```
* **Логика и Anti-Collision:**
  * обычный сценарий: создается заявка `request_type = "application"`, `status = "pending_captain"`; капитану улетает карточка кандидата с кнопками в Telegram;
  * **встречная заявка (Anti-Collision):** если от этой команды уже висел инвайт со статусом `pending_user`, система не создает дубликат, а **мгновенно переводит заявку в `accepted`** и зачисляет участника в команду (с проверкой мест и закрытием 1 роли);
  * дубликат: если активный `pending_captain` уже существует — возвращается `400 Bad Request`.
* **Ответ `200 OK`:** объект `TeamRequestRead`.
* **Ошибки:** `409 Conflict` (`TeamIsFullError`, `AlreadyInTeamError`, `RegistrationClosedError`), `400 Bad Request` (не зарегистрирован или дубликат отклика).

---

### 🟢 `POST /api/v1/teams/{team_id}/invite/{user_id}` — Приглашение одиночки капитаном
* **Авторизация:** Требуется (только капитан команды).
* **Rate Limit:** 20 req/min на пользователя (`429 Too Many Requests`).
* **Тело запроса (`TeamInviteCreate`, опционально):**
  ```json
  {
    "message": "Привет! Нам в Drill Flex очень нужен дизайнер.",
    "target_role": "design"
  }
  ```
* **Логика и Anti-Collision:**
  * обычный сценарий: создается запись `request_type = "invite"`, `status = "pending_user"`; кандидату приходит уведомление в Telegram;
  * **встречная заявка (Anti-Collision):** если от этого студента уже висел отклик `pending_captain`, он переводится в статус `pending_user` (с обновлением `message`/`target_role`, если переданы);
  * дубликат: если активный `pending_user` уже висит — возвращается `400 Bad Request`.
* **Ответ `200 OK`:** объект `TeamRequestRead`.
* **Ошибки:** `403 Forbidden` (не капитан), `409 Conflict` (команда полна, кандидат уже в команде или регистрация закрыта).

---

### 🟢 `POST /api/v1/team-requests/{request_id}/captain-approve` — Одобрение отклика капитаном
* **Авторизация:** Требуется (только капитан целевой команды).
* **Логика:** переводит отклик из `pending_captain` $\rightarrow$ `pending_user` (отправляет финальный оффер кандидату). Проверяет, что кандидат зарегистрирован, свободен и в команде есть места.
* **Ответ `200 OK`:** обновленный объект `TeamRequestRead`.

---

### 🟢 `POST /api/v1/team-requests/{request_id}/user-confirm` — Финальное подтверждение вступления участником
* **Авторизация:** Требуется (только адресат заявки `req.user_id`).
* **Логика:**
  1. Выполняет пессимистичную блокировку (`SELECT ... FOR UPDATE`) регистрации и команды.
  2. Проверяет лимит `min(team.max_members, event.max_team_size)` (иначе `409 TeamIsFullError`).
  3. Зачисляет участника в команду и закрывает максимум 1 позицию в `needed_roles` (приоритет у `req.target_role`, иначе первая совпавшая из `user.specializations`).
  4. Переводит заявку в `accepted`, отменяет все остальные заявки пользователя (`cancelled`).
  5. **Овербукинг:** если занято последнее место, отменяет все оставшиеся `pending_*` заявки команды (`cancelled`) и уведомляет кандидатов в Telegram.
* **Ответ `200 OK`:** обновленный объект `TeamRequestRead` со статусом `accepted`.

---

### 🟢 `POST /api/v1/team-requests/{request_id}/reject` — Отмена или отклонение заявки
* **Авторизация:** Требуется (только капитан команды или участник заявки; третьи лица получают `403 Forbidden`).
* **Матрица итоговых статусов:**
  * При `pending_captain`: вызывает студент (отзыв своего отклика) $\rightarrow$ **`cancelled`**; вызывает капитан (отказ кандидату) $\rightarrow$ **`rejected`**.
  * При `pending_user`: вызывает капитан (отзыв своего оффера/инвайта) $\rightarrow$ **`cancelled`**; вызывает студент (отказ от оффера) $\rightarrow$ **`rejected`**.
* **Ответ `200 OK`:** обновленный объект `TeamRequestRead`.

---

## 9. Сдача проектов

### ⚪ `PUT /api/v1/events/{event_id}/submission` — Загрузка / обновление решения команды
* **Авторизация:** Требуется (любой подтвержденный участник укомплектованной команды).
* **Условия:**
  * мероприятие находится в статусе `team_lock` или `submission`;
  * `now() <= event.submission_deadline` (иначе `403 Forbidden`);
  * численность команды $\ge$ `event.min_team_size` (иначе `400 IncompleteTeamError`).
* **Тело запроса (`SubmissionCreate`):**
  ```json
  {
    "github_url": "https://github.com/drill-flex/team-finder",
    "presentation_url": "https://disk.yandex.ru/d/presentation2026",
    "demo_url": "https://teamfinder.ru",
    "comment": "Стек: FastAPI, React, PostgreSQL. Инструкция в README."
  }
  ```
* **Ответ `200 OK`:** объект `SubmissionRead`.

---

## 10. Панель организатора

> **Контроль доступа:** все эндпоинты требуют роль `organizer` / `admin` (или `is_superuser=True`). Все операции над конкретным мероприятием дополнительно проверяют владение (`event.organizer_id == current_user.id or current_user.is_superuser`), иначе возвращается `403 Forbidden`.

### ⚪ `POST /api/v1/organizer/events` — Создание мероприятия
* **Тело запроса:** схема `EventCreate` (валидируется хронология дат и `min_team_size <= max_team_size`).
* **Ответ `201 Created`:** объект `EventRead`.

---

### ⚪ `PATCH /api/v1/organizer/events/{event_id}` — Управление настройками и статусом
* **Назначение:** изменение параметров и переключение этапов (`draft` $\rightarrow$ `registration` $\rightarrow$ `team_lock` $\rightarrow$ `submission` $\rightarrow$ `finished`).
* **Важно:** при переводе в `team_lock` бэкенд автоматически аннулирует (`cancelled`) все незавершенные заявки `team_requests`.

---

### ⚪ `GET /api/v1/organizer/events/{event_id}/submissions` — Список сданных решений для жюри
* **Query-параметры:** `page` (default `1`), `size` (default `20`).
* **Ответ `200 OK`:** `PaginatedResponse<SubmissionRead>` (с данными команд, капитанов, ссылками на GitHub, презентацию, демо и временем сдачи).

---

### ⚪ `POST /api/v1/organizer/events/{event_id}/auto-match` — Умный матчинг одиночек
* **Условие:** статус мероприятия `registration` или `team_lock` (операция идемпотентна).
* **Логика:** доукомплектовывает неполные команды с `allow_auto_match=true` по пересечению `needed_roles` и `user.specializations`, затем Round-Robin формирует новые `AutoTeam #N` с назначением капитанов по `registered_at`.
* **Ответ `200 OK`:**
  ```json
  {
    "distributed_to_existing": 14,
    "new_teams_created": 3,
    "unmatched_solos_count": 1
  }
  ```

---

### ⚪ `POST /api/v1/organizer/events/{event_id}/force-assign` — God Mode (ручное распределение)
* **Назначение:** принудительное перемещение участника в любую команду (или `team_id: null` для перевода в одиночки) в обход лимитов и дедлайнов.
* **Ограничение:** запрещено для завершенных событий (`event.status == "finished"` $\rightarrow$ `409 Conflict`).
* **Тело запроса:** `{"user_id": "<uuid>", "team_id": "<uuid> | null"}`.
* **Ответ `200 OK`:** `{"detail": "Участник успешно перемещен"}`.

---

### ⚪ `POST /api/v1/organizer/events/{event_id}/broadcast` — Рассылка через Telegram-бота
* **Тело запроса:**
  ```json
  {
    "audience": "all",  // "all" | "captains_only" | "solos_only"
    "message_text": "Внимание! Чекпоинт №1 начнется через 15 минут."
  }
  ```
* **Ответ `200 OK`:** `{"queued_count": 85}`.

---

### ⚪ `GET /api/v1/organizer/events/{event_id}/export-excel` — Скачивание Excel-отчета
* **Формат ответа:** бинарный `.xlsx` (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`).
* **Заголовок:** `Content-Disposition: attachment; filename="event_report.xlsx"`.
* **Столбцы:** Команда, Капитан, ФИО участника, Специализации, Навыки, Вуз, Группа, Курс, Telegram, Email, Ссылки на GitHub, Презентацию, Демо и ответы на кастомные вопросы анкеты.

---

## 11. Обработка ошибок

Бэкенд возвращает доменные ошибки в едином JSON-формате:

```json
{
  "detail": "В команде больше нет свободных мест"
}
```

### Таблица HTTP-кодов и доменных исключений

| Код HTTP | Причина / Исключение | Типовые сценарии |
| :---: | :--- | :--- |
| **`400`** | `InvalidStateError`, `IncompleteTeamError` | Дубликат названия команды, повторная подача активного отклика/инвайта, попытка сдать проект неполной командой ($< \text{min\_team\_size}$), неверный текущий пароль, просроченный токен привязки Telegram. |
| **`401`** | Unauthorized | Отсутствует cookie/токен или истек срок действия JWT. |
| **`403`** | `PermissionDeniedError`, `DeadlinePassedError` | Недостаточно прав (не капитан / чужой организатор / третье лицо в заявке) или истек дедлайн сдачи проекта (`submission_deadline`). |
| **`404`** | `EntityNotFoundError` | Сущность не найдена либо запрошен скрытый черновик (`draft`) мероприятия. |
| **`409`** | `TeamIsFullError`, `AlreadyInTeamError`, `RegistrationClosedError` | Команда переполнена, пользователь уже состоит в команде, регистрация на событие закрыта (`status != registration`), попытка God Mode в статусе `finished`. |
| **`422`** | Pydantic / `UnprocessableEntityError` | Ошибка формата полей (например, произвольная строка вне `ParticipantSpecialization`, имя команды из одних пробелов) или незаполненные обязательные поля анкеты `custom_fields_schema`. |
| **`429`** | `RateLimitExceeded` | Превышен лимит запросов на логин (10/мин с IP) или на `/apply` и `/invite` (20/мин на пользователя). |