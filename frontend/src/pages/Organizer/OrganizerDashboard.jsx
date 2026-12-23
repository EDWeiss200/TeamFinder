import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { listOrganizerEvents } from '../../api/organizer.js'
import { formatDateRange } from '../../lib/dates.js'
import { FORMAT_LABELS, STATUS_LABELS } from '../../lib/labels.js'
import posterMotopika from '../Home/images/poster-motopika.svg'
import OrganizerLayout from './OrganizerLayout.jsx'

function statusClass(status) {
  return `organizer-status organizer-status--${status || 'draft'}`
}

function OrganizerDashboard() {
  const [events, setEvents] = useState(null)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let alive = true

    listOrganizerEvents({ size: 100, signal: controller.signal })
      .then((page) => {
        if (!alive) return
        setEvents({
          items: Array.isArray(page?.items) ? page.items : [],
          total: typeof page?.total === 'number' ? page.total : 0,
        })
        setError('')
      })
      .catch((loadError) => {
        if (!alive || loadError?.name === 'AbortError') return
        setError(errorMessage(loadError, 'Не удалось загрузить ваши хакатоны'))
        setEvents({ items: [], total: 0 })
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [reloadKey])

  const reload = useCallback(() => {
    setEvents(null)
    setError('')
    setReloadKey((key) => key + 1)
  }, [])

  const items = events?.items ?? []
  const total = events?.total ?? items.length
  const activeCount = items.filter(
    (event) => event.status !== 'finished' && event.status !== 'draft',
  ).length
  const draftCount = items.filter((event) => event.status === 'draft').length

  return (
    <OrganizerLayout>
      <div className="organizer-page-head">
        <div>
          <h1 className="organizer-page-head__title">Мои хакатоны</h1>
          <p className="organizer-page-head__subtitle">
            Создавайте мероприятия, собирайте команды, следите за участниками и
            сданными проектами — всё в одном месте.
          </p>
        </div>
        <div className="organizer-page-head__actions">
          <Link className="organizer-btn organizer-btn--primary" to="/organizer/events/new">
            + Создать хакатон
          </Link>
        </div>
      </div>

      {error && (
        <div className="organizer-alert organizer-alert--error" role="alert">
          <p>{error}</p>
          <button className="organizer-btn organizer-btn--ghost organizer-btn--sm" type="button" onClick={reload}>
            Повторить
          </button>
        </div>
      )}

      {events !== null && !error && (
        <div className="organizer-stats">
          <div className="organizer-stat">
            <p className="organizer-stat__value">{total}</p>
            <p className="organizer-stat__label">Всего хакатонов</p>
          </div>
          <div className="organizer-stat">
            <p className="organizer-stat__value">{activeCount}</p>
            <p className="organizer-stat__label">Активных сейчас</p>
          </div>
          <div className="organizer-stat">
            <p className="organizer-stat__value">{draftCount}</p>
            <p className="organizer-stat__label">Черновиков</p>
          </div>
        </div>
      )}

      {events === null && !error ? (
        <div className="organizer-card">
          <p className="organizer-section-text">Загрузка ваших хакатонов…</p>
        </div>
      ) : !error && items.length === 0 ? (
        <div className="organizer-empty">
          <p className="organizer-empty__title">У вас пока нет хакатонов</p>
          <p className="organizer-empty__text">
            Создайте первое мероприятие, настройте даты, формат и размер команд — после
            этого здесь появится панель управления им.
          </p>
          <div className="organizer-empty__actions">
            <Link className="organizer-btn organizer-btn--primary" to="/organizer/events/new">
              Создать хакатон
            </Link>
          </div>
        </div>
      ) : !error ? (
        <>
          <ul className="organizer-event-list">
            {items.map((event) => {
              const banner = mediaUrl(event.banner_url)
              const initial = (event.title || 'Х').trim().charAt(0).toUpperCase()

              return (
                <li key={event.id}>
                  <article className="organizer-event-card">
                    <Link
                      className="organizer-event-card__cover"
                      to={`/organizer/events/${event.id}`}
                      aria-label={`Управлять: ${event.title}`}
                    >
                      <img
                        src={banner || posterMotopika}
                        alt=""
                        loading="lazy"
                        onError={(imageEvent) => {
                          imageEvent.currentTarget.style.display = 'none'
                        }}
                      />
                      {!banner && (
                        <span className="organizer-event-card__cover-letter" aria-hidden="true">
                          {initial}
                        </span>
                      )}
                    </Link>

                    <div className="organizer-event-card__body">
                      <div className="organizer-event-card__top">
                        <h2 className="organizer-event-card__title">{event.title}</h2>
                        <span className={statusClass(event.status)}>
                          {STATUS_LABELS[event.status] ?? event.status}
                        </span>
                      </div>

                      {event.short_description && (
                        <p className="organizer-event-card__desc">{event.short_description}</p>
                      )}

                      <div className="organizer-event-card__meta">
                        <span>
                          Регистрация: {formatDateRange(event.registration_start, event.registration_end)}
                        </span>
                        <span>
                          Мероприятие: {formatDateRange(event.event_start, event.event_end)}
                        </span>
                        <span>
                          Команда: {event.min_team_size}–{event.max_team_size} чел.
                        </span>
                        <span>{FORMAT_LABELS[event.format] ?? event.format}</span>
                        <span>{event.is_public ? 'Публичное' : 'Приватное'}</span>
                      </div>

                      <div className="organizer-event-card__footer">
                        <Link
                          className="organizer-btn organizer-btn--primary organizer-btn--sm"
                          to={`/organizer/events/${event.id}`}
                        >
                          Управлять
                        </Link>
                        <Link
                          className="organizer-btn organizer-btn--ghost organizer-btn--sm"
                          to={`/event/${event.id}`}
                        >
                          Страница события
                        </Link>
                        {event.invite_code && (
                          <span className="organizer-chip organizer-chip--muted">
                            Код: {event.invite_code}
                          </span>
                        )}
                      </div>
                    </div>
                  </article>
                </li>
              )
            })}
          </ul>

          {total > items.length && (
            <p className="organizer-section-text" style={{ marginTop: 14 }}>
              Показаны первые {items.length} из {total} мероприятий.
            </p>
          )}
        </>
      ) : null}
    </OrganizerLayout>
  )
}

export default OrganizerDashboard
