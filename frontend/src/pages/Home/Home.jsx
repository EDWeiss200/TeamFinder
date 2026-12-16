import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import banner from './images/Banner.svg'
import posterItone from './images/poster-itone.svg'
import posterMotopika from './images/poster-motopika.svg'
import { listEvents } from '../../api/events.js'
import { mediaUrl } from '../../api/client.js'
import { demoEvent, demoHomeEvents } from '../../api/mockData.js'
import { formatDateRange, formatMonthYear } from '../../lib/dates.js'
import UserAvatar from '../../components/UserAvatar.jsx'
import './Home.css'

const fallbackPosters = [posterMotopika, posterItone, posterItone, posterMotopika]

function Home() {
  const [events, setEvents] = useState(null)
  const [isDemo, setIsDemo] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let alive = true

    listEvents({ size: 12, signal: controller.signal })
      .then((page) => {
        if (!alive) return
        setEvents(Array.isArray(page?.items) ? page.items : [])
      })
      .catch((error) => {
        if (!alive || error?.name === 'AbortError') return
        setIsDemo(true)
        setEvents(demoHomeEvents)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [])

  const featured = isDemo
    ? demoEvent
    : (events?.find((item) => item.is_featured) ?? events?.[0] ?? demoEvent)
  const monthLabel = formatMonthYear(events?.[0]?.event_start ?? featured.event_start)

  return (
    <main className="home">
      <header className="home__header">
        <Link className="home__logo" to="/">
          Drill Flex
        </Link>
        <UserAvatar className="home__avatar" />
      </header>

      <section className="home__hero">
        <h1 className="home__title">{featured.title}</h1>
        <img className="home__art" src={banner} alt="" aria-hidden="true" />

        <div className="home__hero-bottom">
          <span className="home__pill">
            {formatDateRange(featured.event_start, featured.event_end)}
          </span>

          <div className="home__dots" aria-hidden="true">
            <span className="home__dot home__dot--active" />
            <span className="home__dot" />
            <span className="home__dot" />
          </div>

          <Link className="home__pill home__pill--action" to={`/event/${featured.id}`}>
            К событию
          </Link>
        </div>
      </section>

      <section className="home__events" id="events">
        <h2 className="home__events-title">Все события</h2>
        <p className="home__month">{monthLabel}</p>

        {events !== null && events.length === 0 ? (
          <p className="home__empty">События скоро появятся</p>
        ) : (
          <ul className="home__grid">
            {(events ?? []).map((event, index) => {
              const poster = mediaUrl(event.banner_url) || fallbackPosters[index % fallbackPosters.length]

              return (
                <li key={event.id}>
                  <Link className="event-card" to={`/event/${event.id}`}>
                    <img className="event-card__poster" src={poster} alt="" loading="lazy" />
                    <div className="event-card__body">
                      <h3 className="event-card__title">{event.title}</h3>
                      <div className="event-card__meta">
                        <span>
                          Регистрация:{' '}
                          {formatDateRange(event.registration_start, event.registration_end)}
                        </span>
                        <span>
                          Мероприятие: {formatDateRange(event.event_start, event.event_end)}
                        </span>
                        <span>
                          Команда: {event.min_team_size} — {event.max_team_size} человек
                        </span>
                      </div>
                    </div>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
      </section>
    </main>
  )
}

export default Home
