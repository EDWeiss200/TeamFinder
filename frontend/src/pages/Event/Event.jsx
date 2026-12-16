import { Link, useLocation, useParams } from 'react-router-dom'
import banner from '../Home/images/Banner.svg'
import { demoEvent } from '../../api/mockData.js'
import { useEvent } from '../../hooks/useEvent.js'
import { formatDateTime } from '../../lib/dates.js'
import { FORMAT_LABELS, STATUS_LABELS } from '../../lib/labels.js'
import Markdown from '../../components/Markdown.jsx'
import UserAvatar from '../../components/UserAvatar.jsx'
import './Event.css'

function Event() {
  const { eventId } = useParams()
  const location = useLocation()
  const { event } = useEvent(eventId)
  const current = event ?? demoEvent
  const createdNotice = location.state?.eventCreated
    ? `Мероприятие «${location.state.eventCreated}» создано`
    : ''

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

  return (
    <main className="event-page">
      <header className="event-page__header">
        <Link className="event-page__logo" to="/">
          Drill Flex
        </Link>
        <UserAvatar className="event-page__avatar" />
      </header>

      <section className="event-page__hero">
        <h1 className="event-page__hero-title">{current.title}</h1>
        <img className="event-page__art" src={banner} alt="" aria-hidden="true" />
      </section>

      <section className="event-page__content">
        <div className="event-page__inner">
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
            <h3 className="event-page__heading">Контакты</h3>
            <a className="event-page__contact" href="mailto:DrillFlex@gmail.com">
              DrillFlex@gmail.com
            </a>
          </div>
        </div>
      </section>
    </main>
  )
}

export default Event
