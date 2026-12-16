# TeamFinder — фронтенд

React 19 + Vite 8, маршрутизация через React Router 7.

## Запуск

```bash
npm install
npm run dev      # http://localhost:5173
npm run build    # сборка в dist
npm run preview  # просмотр сборки
npm run lint     # oxlint
```

## Структура

```
src/
  main.jsx              точка входа: BrowserRouter + <App />
  App.jsx               каркас сайта: шапка и <Routes>
  index.css             глобальные стили и CSS-переменные
  App.css               стили шапки/каркаса
  pages/
    Home/
      Home.jsx
      Home.css
      images/           картинки только этой страницы
    NotFound/
      NotFound.jsx
      NotFound.css
```

Правила, которых стоит придерживаться:

- страница лежит в `src/pages/<Имя>/` вместе со своим `.css` и папкой `images/`;
- картинки, которые нужны двум и более страницам, — в `src/assets/images/`, а не в папке одной страницы;
- компоненты страниц называются с большой буквы и экспортируются `export default`;
- в JSX-компоненте должен быть `return` (пустое тело функции — ошибка во время выполнения, хотя `npm run build` её не поймает).

## Как добавить новую страницу

1. Создать `src/pages/About/About.jsx` и `About.css` (при необходимости — `About/images/`).
2. Добавить маршрут в `App.jsx`:

```jsx
<Route path="/about" element={<About />} />
```

3. Добавить ссылку в шапку: `<Link className="app__nav-link" to="/about">О проекте</Link>`.

Ссылки внутри сайта делаются через `Link`/`NavLink` из `react-router-dom`, а не через `<a href>`, иначе страница будет перезагружаться целиком.

## Подключение к бэкенду

Фронтенд работает с REST API TeamFinder (`/api/v1`).

- По умолчанию Vite проксирует `/api` и `/static` на `http://localhost:8001` (локальный запуск бэкенда). В Docker Compose бэкенд обычно на порту `8000` — задайте `VITE_API_PROXY_TARGET=http://localhost:8000` в `.env` или переменной окружения.
- Если фронтенд и бэкенд хостятся на разных origin (например, собранный `dist`), задайте при сборке `VITE_API_URL=http://<host>:<port>/api/v1` — запросы пойдут напрямую с cookie (`credentials: 'include'`) и без прокси.
- Если бэкенд недоступен, публичные страницы (главная, событие, команды) показывают демо-данные из `src/api/mockData.js`, а формы вход/регистрации и создания команды сообщают об ошибке.

```
src/
  api/
    client.js        fetch-обёртка, ошибки, медиа-URL
    auth.js          /auth/jwt/login, /auth/register, /auth/jwt/logout, /users/me
    events.js        /events, /events/{id}, /events/{id}/register
    teams.js         /events/{id}/teams, /teams/{id}, /teams/{id}/apply, /events/{id}/my-requests
    users.js         /users/me, /users/me/change-password, /users/me/telegram-bind-link, /users/me/events
    upload.js        /upload/image (multipart, поле file)
    organizer.js     /organizer/events
    mockData.js      демо-данные на случай недоступного бэкенда
  auth/
    AuthProvider.jsx контекст пользователя (сессия в HttpOnly-cookie)
    useAuth.js
  hooks/
    useEvent.js      загрузка текущего/указанного мероприятия
  components/
    UserAvatar.jsx   аватар с меню профиля, создания мероприятия и выходом
    TeamCard.css     общие стили карточки команды («Команды» и «Профиль»)
    Markdown.jsx     простой рендер описания события (description_md)
  lib/
    dates.js         форматирование дат на русском
    labels.js        специализации, статусы и форматы события
  pages/
    Profile/         профиль: карточка, редактирование, аватар, пароль, Telegram, мои события
    OrganizerEvent/  создание мероприятия организатором (загрузка баннера/обложки)
```

Маршруты: `/`, `/event/:eventId?`, `/event/:eventId/teams`, `/event/:eventId/register`, `/teams`, `/register`, `/login`, `/signup`, `/profile`, `/organizer/events/new`.

### Профиль и создание мероприятия

- `/profile` и `/organizer/events/new` требуют входа: неавторизованного пользователя перенаправляет на `/login`, после входа — обратно.
- «Редактировать» в профиле открывает окно с данными `PATCH /users/me`, загрузкой аватара через `/upload/image`, сменой пароля (`POST /users/me/change-password`) и привязкой Telegram (`POST /users/me/telegram-bind-link`, ссылка открывается в новой вкладке).
- «Сейчас участвуете» и «Прошедшие события» строятся по `GET /users/me/events`; команда подтягивается через `GET /teams/{team_id}`.
- Создавать мероприятия могут только роли `organizer`/`admin` (или `is_superuser`); остальным страница показывает сообщение о нехватке прав.
- Форма создания отправляет `POST /organizer/events`: размер команды вводится как «от-до» (например `3-5`), `short_description` формируется из описания, `submission_deadline` совпадает с концом мероприятия, `status: 'registration'`. В API у события есть только `banner_url`, поэтому обложка используется как баннер, если баннер не загружен.
- Если бэкенд отвечает ошибкой (например, эндпоинт ещё не реализован), её текст показывается под формой.
