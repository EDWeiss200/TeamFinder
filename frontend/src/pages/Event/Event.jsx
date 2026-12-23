import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import banner from '../Home/images/Banner.svg'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { useAuth } from '../../auth/useAuth.js'
import { useEvent } from '../../hooks/useEvent.js'
import { formatDateTime } from '../../lib/dates.js'
import { eventThemeColor, FORMAT_LABELS, STATUS_LABELS } from '../../lib/labels.js'
import Markdown from '../../components/Markdown.jsx'
import EventRegistrationModal from '../../components/EventRegistrationModal.jsx'
import UserAvatar from '../../components/UserAvatar.jsx'
import './Event.css'

function Event() {
  const { eventId } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const { event, loading, demo, error, reload } = useEvent(eventId)
  const [registrationState, setRegistrationState] = useState({
    eventId: null,
    registration: null,
  })
  const [registrationOpen, setRegistrationOpen] = useState(false)
  const [now] = useState(() => Date.now())

  const createdNotice = location.state?.eventCreated
    ? `Мероприятие «${location.state.eventCreated}» создано`
    : ''

  if (loading) {
    return (
      <main className="event-page">
        <header className="event-page__header">
          <Link className="event-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="event-page__avatar" />
        </header>
        <p className="event-page__status">Загрузка мероприятия…</p>
      </main>
    )
  }

  if (error && !event) {
    return (
      <main className="event-page">
        <header className="event-page__header">
          <Link className="event-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="event-page__avatar" />
        </header>
        <section className="event-page__content">
          <div className="event-page__inner">
            <div className="event-page__state">
              <h1 className="event-page__state-title">Не удалось загрузить мероприятие</h1>
              <p className="event-page__state-text">
                {errorMessage(error, 'Проверьте адрес или попробуйте позже')}
              </p>
              <div className="event-page__state-actions">
                <button
                  className="event-page__button event-page__button--primary"
                  type="button"
                  onClick={reload}
                >
                  Повторить
                </button>
                <Link className="event-page__button event-page__button--dark" to="/">
                  На главную
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    )
  }

  if (!event) {
    return (
      <main className="event-page">
        <header className="event-page__header">
          <Link className="event-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="event-page__avatar" />
        </header>
        <section className="event-page__content">
          <div className="event-page__inner">
            <div className="event-page__state">
              <h1 className="event-page__state-title">Мероприятие не найдено</h1>
              <p className="event-page__state-text">
                Возможно, оно снято с публикации или ссылка устарела.
              </p>
              <div className="event-page__state-actions">
                <Link className="event-page__button event-page__button--primary" to="/">
                  На главную
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    )
  }

  const current = event
  const registered =
    registrationState.eventId === current.id
      ? registrationState.registration
      : (current.my_registration ?? null)
  const themeColor = eventThemeColor(current.theme_color)
  const heroBanner = mediaUrl(current.banner_url) || banner

  const tags = []
  const statusLabel = STATUS_LABELS[current.status]
  if (statusLabel) tags.push({ label: statusLabel, active: true })

  const formatLabel = FORMAT_LABELS[current.format]
  if (formatLabel) tags.push({ label: formatLabel })

  for (const tag of current.tags ?? []) {
    if (!tags.some((item) => item.label === tag)) tags.push({ label: tag })
  }

  const facts = [
    { value: formatDateTime(current.event_start), label: 'Начало мероприятия' },
    { value: formatDateTime(current.registration_end), label: 'Конец регистрации' },
    { value: formatDateTime(current.event_end), label: 'Конец мероприятия' },
    {
      value: `${current.min_team_size}-${current.max_team_size}`,
      label: 'Размер команды',
    },
  ]

  const isRegistrationOpen =
    current.status === 'registration' &&
    (!current.registration_end || new Date(current.registration_end).getTime() > now)

  const handleRegistered = (registration) => {
    setRegistrationState({ eventId: current.id, registration })
    setRegistrationOpen(false)
    reload()
  }

  return (
    <main
      className="event-page"
      style={themeColor ? { '--event-theme': themeColor } : undefined}
    >
      <header className="event-page__header">
        <Link className="event-page__logo" to="/">
          TeamFinder
        </Link>
        <UserAvatar className="event-page__avatar" />
      </header>

      <section className="event-page__hero">
        <h1 className="event-page__hero-title">{current.title}</h1>
        <img className="event-page__art" src={heroBanner} alt="" aria-hidden="true" />
      </section>

      <section className="event-page__content">
        <div className="event-page__inner">
          {demo && (
            <p className="event-page__notice event-page__notice--demo" role="status">
              Демо-режим: бэкенд недоступен, показаны примерные данные.
            </p>
          )}

          {createdNotice && (
            <p className="event-page__notice" role="status">
              {createdNotice}
            </p>
          )}

          <h2 className="event-page__title">{current.title}</h2>

          <ul className="event-page__tags">
            {tags.map((tag) => (
              <li
                className={
                  tag.active
                    ? 'event-page__tag event-page__tag--active'
                    : 'event-page__tag'
                }
                key={tag.label}
              >
                {tag.label}
              </li>
            ))}
          </ul>

          <dl className="event-page__facts">
            {facts.map((fact) => (
              <div className="event-page__fact" key={fact.label}>
                <dt className="event-page__fact-value">{fact.value}</dt>
                <dd className="event-page__fact-label">{fact.label}</dd>
              </div>
            ))}
          </dl>

          {!demo && user && (
            <div className="event-page__registration">
              {registered ? (
                <div className="event-page__registered" role="status">
                  <p className="event-page__registered-title">
                    Вы зарегистрированы на мероприятие
                  </p>
                  {registered.team_id ? (
                    <p className="event-page__registered-text">
                      Вы состоите в команде.{' '}
                      <Link className="event-page__registered-link" to={`/event/${current.id}/teams`}>
                        Открыть команду
                      </Link>
                    </p>
                  ) : (
                    <p className="event-page__registered-text">
                      Вы пока без команды — найдите подходящую или создайте свою.{' '}
                      <Link className="event-page__registered-link" to={`/event/${current.id}/teams`}>
                        Найти команду
                      </Link>
                    </p>
                  )}
                </div>
              ) : isRegistrationOpen ? (
                <button
                  className="event-page__button event-page__button--primary"
                  type="button"
                  onClick={() => setRegistrationOpen(true)}
                >
                  Зарегистрироваться на событие
                </button>
              ) : (
                <p className="event-page__registered-text">Регистрация на мероприятие закрыта.</p>
              )}
            </div>
          )}

          <div className="event-page__actions">
            <Link
              className="event-page__button event-page__button--primary"
              to={`/event/${current.id}/teams`}
            >
              Вступить в команду
            </Link>
            <Link
              className="event-page__button event-page__button--dark"
              to={`/event/${current.id}/register`}
            >
              Зарегистрировать свою команду
            </Link>
          </div>

          <div className="event-page__section">
            <h3 className="event-page__heading">О событии</h3>

            {current.description_md ? (
              <Markdown className="event-page__prose" text={current.description_md} />
            ) : (
              <div className="event-page__prose">
                <p>{current.short_description}</p>
              </div>
            )}
          </div>

          <div className="event-page__section">
            <h3 className="event-page__heading">Организатор</h3>
            <p className="event-page__contact">{current.organizer_name || 'Не указан'}</p>
          </div>
        </div>
      </section>

      {registrationOpen && user && !demo && (
        <EventRegistrationModal
          event={current}
          onClose={() => setRegistrationOpen(false)}
          onRegistered={handleRegistered}
        />
      )}
    </main>
  )
}

export default Event
