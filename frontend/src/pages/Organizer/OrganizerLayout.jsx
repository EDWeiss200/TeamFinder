import { Link, NavLink, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../auth/useAuth.js'
import { isOrganizer, roleLabel } from '../../lib/roles.js'
import UserAvatar from '../../components/UserAvatar.jsx'
import './Organizer.css'

function OrganizerHeader() {
  return (
    <header className="organizer-shell__header">
      <Link className="organizer-shell__logo" to="/">
        TeamFinder
      </Link>
      <div className="organizer-shell__header-right">
        <span className="organizer-shell__badge">Панель организатора</span>
        <UserAvatar className="organizer-shell__avatar" />
      </div>
    </header>
  )
}

function OrganizerLayout({ children }) {
  const { user, loading } = useAuth()
  const location = useLocation()

  if (loading) {
    return (
      <main className="organizer-shell">
        <OrganizerHeader />
        <section className="organizer-shell__content">
          <div className="organizer-shell__single">
            <p className="organizer-shell__status">Загрузка…</p>
          </div>
        </section>
      </main>
    )
  }

  if (!user) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    )
  }

  if (!isOrganizer(user)) {
    return (
      <main className="organizer-shell">
        <OrganizerHeader />
        <section className="organizer-shell__content">
          <div className="organizer-shell__single">
            <div className="organizer-denied-card">
              <span className="organizer-denied-card__role">{roleLabel(user)}</span>
              <h1 className="organizer-denied-card__title">Панель организатора недоступна</h1>
              <p className="organizer-denied-card__text">
                Управлять хакатонами могут только пользователи с ролью организатора или
                администратора. Войдите под подходящим аккаунтом.
              </p>
              <div className="organizer-denied-card__actions">
                <Link className="organizer-btn organizer-btn--primary" to="/">
                  На главную
                </Link>
                <Link className="organizer-btn organizer-btn--ghost" to="/profile">
                  Мой профиль
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    )
  }

  return (
    <main className="organizer-shell">
      <OrganizerHeader />
      <section className="organizer-shell__content">
        <div className="organizer-shell__layout">
          <aside className="organizer-shell__sidebar">
            <nav className="organizer-menu" aria-label="Меню организатора">
              <p className="organizer-menu__caption">Меню организатора</p>
              <NavLink
                end
                to="/organizer"
                className={({ isActive }) =>
                  `organizer-menu__link${isActive ? ' is-active' : ''}`
                }
              >
                <span className="organizer-menu__icon" aria-hidden="true">
                  ▦
                </span>
                Мои хакатоны
              </NavLink>
              <NavLink
                to="/organizer/events/new"
                className={({ isActive }) =>
                  `organizer-menu__link${isActive ? ' is-active' : ''}`
                }
              >
                <span className="organizer-menu__icon" aria-hidden="true">
                  +
                </span>
                Создать хакатон
              </NavLink>
              <Link className="organizer-menu__link organizer-menu__link--muted" to="/">
                <span className="organizer-menu__icon" aria-hidden="true">
                  ←
                </span>
                На главную
              </Link>
              <div className="organizer-menu__profile">
                <p className="organizer-menu__profile-name">
                  {user.nickname || user.full_name || 'Организатор'}
                </p>
                <p className="organizer-menu__profile-role">{roleLabel(user)}</p>
              </div>
            </nav>
          </aside>
          <div className="organizer-shell__main">{children}</div>
        </div>
      </section>
    </main>
  )
}

export default OrganizerLayout
