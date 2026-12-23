import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import banner from './images/Banner.svg'
import posterItone from './images/poster-itone.svg'
import posterMotopika from './images/poster-motopika.svg'
import { listEvents } from '../../api/events.js'
import { errorMessage, isBackendUnavailable, mediaUrl } from '../../api/client.js'
import { demoEvent, demoHomeEvents } from '../../api/mockData.js'
import { formatDateRange, formatMonthYear } from '../../lib/dates.js'
import { eventThemeColor } from '../../lib/labels.js'
import UserAvatar from '../../components/UserAvatar.jsx'
import './Home.css'

const fallbackPosters = [posterMotopika, posterItone, posterItone, posterMotopika]

const HERO_SLIDE_LIMIT = 6
const HERO_INTERVAL = 5000

const TABS = [
  { id: 'all', label: 'Все события', status: undefined },
  { id: 'registration', label: 'Доступны для регистрации', status: 'registration' },
]

function buildHeroSlides(items) {
  if (!Array.isArray(items) || items.length === 0) return []
  const featuredItems = items.filter((item) => item.is_featured)
  const otherItems = items.filter((item) => !item.is_featured)
  return [...featuredItems, ...otherItems].slice(0, HERO_SLIDE_LIMIT)
}

function Home() {
  const [events, setEvents] = useState(null)
  const [activeTab, setActiveTab] = useState('all')
  const [heroSlides, setHeroSlides] = useState([])
  const [slideIndex, setSlideIndex] = useState(0)
  const [isDemo, setIsDemo] = useState(false)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    const status = TABS.find((tab) => tab.id === activeTab)?.status

    listEvents({ size: 12, status, signal: controller.signal })
      .then((page) => {
        if (!alive) return
        const items = Array.isArray(page?.items) ? page.items : []
        setError('')
        setIsDemo(false)
        setEvents(items)
        if (activeTab === 'all') {
          setHeroSlides(buildHeroSlides(items))
          setSlideIndex(0)
        }
      })
      .catch((requestError) => {
        if (!alive || requestError?.name === 'AbortError') return

        if (isBackendUnavailable(requestError)) {
          setIsDemo(true)
          setError('')
          setHeroSlides([demoEvent, ...demoHomeEvents])
          setSlideIndex(0)
          setEvents(
            activeTab === 'registration'
              ? demoHomeEvents.filter((item) => item.status === 'registration')
              : demoHomeEvents,
          )
          return
        }

        setError(errorMessage(requestError, 'Не удалось загрузить события'))
        setIsDemo(false)
        setEvents([])
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [reloadKey, activeTab])

  useEffect(() => {
    if (heroSlides.length <= 1) return undefined

    const timer = window.setTimeout(() => {
      setSlideIndex((index) => (index + 1) % heroSlides.length)
    }, HERO_INTERVAL)

    return () => window.clearTimeout(timer)
  }, [heroSlides.length, slideIndex])

  const reload = useCallback(() => {
    setEvents(null)
    setError('')
    setReloadKey((key) => key + 1)
  }, [])

  const handleTabChange = (tabId) => {
    if (tabId === activeTab) return
    setEvents(null)
    setError('')
    setActiveTab(tabId)
  }

  const normalizedSlideIndex = heroSlides.length
    ? slideIndex % heroSlides.length
    : 0
  const activeSlide = heroSlides[normalizedSlideIndex] ?? null
  const heroImage = activeSlide
    ? mediaUrl(activeSlide.banner_url) || banner
    : banner
  const monthLabel = formatMonthYear(events?.[0]?.event_start ?? activeSlide?.event_start)
  const themeColor = eventThemeColor(activeSlide?.theme_color)

  return (
    <main
      className="home"
      style={themeColor ? { '--home-theme': themeColor } : undefined}
    >
      <header className="home__header">
        <Link className="home__logo" to="/">
          TeamFinder
        </Link>
        <UserAvatar className="home__avatar" />
      </header>

      {activeSlide ? (
        <section
          className="home__hero"
          aria-roledescription="carousel"
          aria-label="Рекомендуемые события"
        >
          <img
            key={activeSlide.id}
            className="home__art"
            src={heroImage}
            alt=""
            aria-hidden="true"
          />
          <h1 className="home__title">{activeSlide.title}</h1>

          <div className="home__hero-bottom">
            <span className="home__pill">
              {formatDateRange(activeSlide.event_start, activeSlide.event_end)}
            </span>

            <div className="home__dots" role="group" aria-label="Слайды событий">
              {heroSlides.map((slide, index) => {
                const isActive = index === normalizedSlideIndex

                return (
                  <button
                    key={slide.id}
                    className={`home__dot${isActive ? ' home__dot--active' : ''}`}
                    type="button"
                    aria-label={`Показать событие «${slide.title}»`}
                    aria-current={isActive ? 'true' : undefined}
                    onClick={() => setSlideIndex(index)}
                  />
                )
              })}
            </div>

            <Link
              className="home__pill home__pill--action"
              to={`/event/${activeSlide.id}`}
            >
              К событию
            </Link>
          </div>
        </section>
      ) : (
        <section className="home__hero home__hero--empty">
          <img className="home__art" src={banner} alt="" aria-hidden="true" />
        </section>
      )}

      <section className="home__events" id="events">
        <div className="home__tabs" role="tablist" aria-label="Каталог событий">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              id={`home-tab-${tab.id}`}
              className={`home__tab${activeTab === tab.id ? ' home__tab--active' : ''}`}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              aria-controls="home-events-panel"
              onClick={() => handleTabChange(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div
          className="home__events-panel"
          id="home-events-panel"
          role="tabpanel"
          aria-labelledby={`home-tab-${activeTab}`}
        >
          {monthLabel && <p className="home__month">{monthLabel}</p>}

          {isDemo && (
            <p className="home__demo-notice" role="status">
              Демо-режим: бэкенд недоступен, показаны примерные события.
            </p>
          )}

          {error ? (
            <div className="home__error" role="alert">
              <p className="home__error-text">{error}</p>
              <button className="home__retry" type="button" onClick={reload}>
                Повторить
              </button>
            </div>
          ) : events === null ? (
            <p className="home__empty">Загрузка событий…</p>
          ) : events.length === 0 ? (
            <p className="home__empty">
              {activeTab === 'registration'
                ? 'Сейчас нет событий, доступных для регистрации'
                : 'События скоро появятся'}
            </p>
          ) : (
            <ul className="home__grid">
              {events.map((event, index) => {
                const poster =
                  mediaUrl(event.banner_url) || fallbackPosters[index % fallbackPosters.length]
                const cardTheme = eventThemeColor(event.theme_color)

                return (
                  <li key={event.id}>
                    <Link
                      className="event-card"
                      to={`/event/${event.id}`}
                      style={cardTheme ? { borderTopColor: cardTheme } : undefined}
                    >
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
        </div>
      </section>
    </main>
  )
}

export default Home
