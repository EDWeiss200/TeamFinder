import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { getTeam } from '../../api/teams.js'
import { getMyEvents } from '../../api/users.js'
import { useAuth } from '../../auth/useAuth.js'
import { formatDateRange } from '../../lib/dates.js'
import { specializationRoleLabel } from '../../lib/labels.js'
import posterItone from '../Home/images/poster-itone.svg'
import posterMotopika from '../Home/images/poster-motopika.svg'
import UserAvatar from '../../components/UserAvatar.jsx'
import '../../components/TeamCard.css'
import EditProfileModal from './EditProfileModal.jsx'
import './Profile.css'

function normalizeUrl(value) {
  if (!value) return null
  if (/^https?:\/\//i.test(value)) return value
  return `https://${value.replace(/^\/+/, '')}`
}

function urlHandle(url) {
  if (!url) return ''
  try {
    const parsed = new URL(normalizeUrl(url))
    const segments = parsed.pathname.split('/').filter(Boolean)
    return segments.at(-1) ?? parsed.hostname
  } catch {
    return url
  }
}

function TelegramIcon() {
  return (
    <svg className="profile-social__icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M21.9 4.3 18.7 19c-.2 1-.9 1.3-1.9.8l-5.2-3.8-2.5 2.4c-.3.3-.5.5-1 .5l.4-5.3L18 5.1c.4-.4-.1-.6-.6-.3L6.1 12.2l-5.1-1.6c-1.1-.3-1.1-1.1.2-1.6L20.5 2.8c.9-.3 1.7.2 1.4 1.5Z"
      />
    </svg>
  )
}

function VkIcon() {
  return (
    <svg className="profile-social__icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12.8 17.4c-6 0-9.4-4.1-9.5-10.9h3c.1 5 2.3 7.1 4 7.5V6.5h2.8v4.3c1.7-.2 3.5-2.1 4.1-4.3h2.8c-.5 2.7-2.4 4.6-3.8 5.4 1.4.6 3.6 2.3 4.4 5.5h-3.1c-.6-2-2.2-3.6-4.2-3.8v3.8h-1.5Z"
      />
    </svg>
  )
}

function GithubIcon() {
  return (
    <svg className="profile-social__icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="currentColor"
        d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.2.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.7 1.3 3.4 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.4-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.2 0 0 1-.3 3.3 1.2a11.3 11.3 0 0 1 6 0c2.3-1.5 3.3-1.2 3.3-1.2.6 1.7.2 2.9.1 3.2.7.8 1.2 1.8 1.2 3.1 0 4.5-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .4.2.7.8.6A11.5 11.5 0 0 0 12 .5Z"
      />
    </svg>
  )
}

function EventCard({ event, poster, withMeta = false }) {
  return (
    <Link className="profile-event-card" to={`/event/${event.id}`}>
      <img className="profile-event-card__poster" src={poster} alt="" loading="lazy" />
      <div className="profile-event-card__body">
        <h3 className="profile-event-card__title">{event.title}</h3>
        {withMeta && (
          <div className="profile-event-card__meta">
            <span>
              Регистрация: {formatDateRange(event.registration_start, event.registration_end)}
            </span>
            <span>Мероприятие: {formatDateRange(event.event_start, event.event_end)}</span>
            <span>
              Команда: {event.min_team_size} - {event.max_team_size} человек
            </span>
          </div>
        )}
      </div>
    </Link>
  )
}

function ProfileTeamCard({ team }) {
  const members = team.members ?? []

  return (
    <article className="team-card profile-team-card">
      <div className="team-card__header">
        <h3 className="team-card__name">{team.name}</h3>
        <span className="team-card__size">
          {team.members_count}/{team.max_members} человек
        </span>
      </div>

      <div className="team-card__body">
        {members.length > 0 && (
          <ul className="team-card__roles">
            {members.map((member, index) => {
              const avatar = mediaUrl(member.avatar_url)
              return (
                <li className="team-role" key={`${team.id}-${member.user_id ?? index}`}>
                  <span
                    className="team-role__avatar"
                    aria-hidden="true"
                    style={avatar ? { backgroundImage: `url("${avatar}")` } : undefined}
                  />
                  {specializationRoleLabel(member.specializations?.[0])}
                </li>
              )
            })}
          </ul>
        )}

        {(team.needed_roles ?? []).length > 0 && (
          <>
            <p className="team-card__label">Ищем</p>
            <ul className="team-card__skills">
              {team.needed_roles.map((role) => (
                <li className="team-skill" key={`${team.id}-${role}`}>
                  {specializationRoleLabel(role)}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </article>
  )
}

function Profile() {
  const { user, loading } = useAuth()
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState('')
  const [myEvents, setMyEvents] = useState(null)
  const [teamsById, setTeamsById] = useState({})
  const [eventsError, setEventsError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [now] = useState(() => Date.now())

  const userId = user?.id

  useEffect(() => {
    if (!userId) return undefined

    const controller = new AbortController()
    let alive = true

    async function loadEvents() {
      try {
        const items = await getMyEvents({ signal: controller.signal })
        if (!alive) return

        const list = Array.isArray(items) ? items : []
        setMyEvents(list)

        const teamIds = [
          ...new Set(list.map((item) => item.registration?.team_id).filter(Boolean)),
        ]

        const loadedTeams = await Promise.all(
          teamIds.map(async (teamId) => {
            try {
              const team = await getTeam(teamId, { signal: controller.signal })
              return [teamId, team]
            } catch {
              return [teamId, null]
            }
          }),
        )

        if (!alive) return

        const map = {}
        for (const [teamId, team] of loadedTeams) {
          if (team) map[teamId] = team
        }
        setTeamsById(map)
      } catch (error) {
        if (!alive || error?.name === 'AbortError') return
        setEventsError(errorMessage(error, 'Не удалось загрузить ваши мероприятия'))
        setMyEvents([])
      }
    }

    loadEvents()

    return () => {
      alive = false
      controller.abort()
    }
  }, [userId, reloadKey])

  if (loading) {
    return (
      <main className="profile-page">
        <header className="profile-page__header">
          <Link className="profile-page__logo" to="/">
            Drill Flex
          </Link>
          <UserAvatar className="profile-page__avatar" />
        </header>
        <p className="profile-page__status">Загрузка профиля…</p>
      </main>
    )
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: '/profile' }} />
  }

  const displayName = user.nickname || user.full_name || 'Участник'
  const initial = displayName.trim().charAt(0).toUpperCase() || 'У'
  const avatar = mediaUrl(user.avatar_url)
  const role = user.specializations?.[0]
  const chips = [...(user.skills ?? [])]
  if (user.university) chips.push(user.university)

  const items = myEvents ?? []

  const isCurrent = (item) => {
    const event = item.event
    if (!event || event.status === 'finished') return false
    const end = new Date(event.event_end).getTime()
    return !Number.isFinite(end) || end >= now
  }

  const currentItems = items.filter(isCurrent)
  const pastItems = items.filter((item) => !isCurrent(item))
  const eventsLoading = myEvents === null && !eventsError

  return (
    <main className="profile-page">
      <header className="profile-page__header">
        <Link className="profile-page__logo" to="/">
          Drill Flex
        </Link>
        <UserAvatar className="profile-page__avatar" />
      </header>

      <div className="profile-page__inner">
        {notice && (
          <p className="profile-page__notice" role="status">
            {notice}
          </p>
        )}

        <section className="profile-card">
          <div className="profile-card__avatar">
            {avatar ? (
              <img className="profile-card__avatar-image" src={avatar} alt="" />
            ) : (
              <span className="profile-card__avatar-initial">{initial}</span>
            )}
          </div>

          <div className="profile-card__info">
            <div className="profile-card__heading">
              <h1 className="profile-card__name">{displayName}</h1>
              {role && <span className="profile-card__role">{specializationRoleLabel(role)}</span>}
            </div>

            {chips.length > 0 && (
              <ul className="profile-card__chips">
                {chips.map((chip, index) => (
                  <li className="profile-chip-static" key={`${chip}-${index}`}>
                    {chip}
                  </li>
                ))}
              </ul>
            )}

            {user.bio ? (
              <p className="profile-card__bio">{user.bio}</p>
            ) : (
              <p className="profile-card__bio profile-card__bio--empty">
                Расскажите о себе — добавьте описание в профиле
              </p>
            )}

            {(user.telegram_username || user.vk_url || user.github_url) && (
              <div className="profile-card__socials">
                {user.telegram_username && (
                  <a
                    className="profile-social"
                    href={`https://t.me/${user.telegram_username.replace(/^@/, '')}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <TelegramIcon />
                    tg: @{user.telegram_username.replace(/^@/, '')}
                  </a>
                )}
                {user.vk_url && (
                  <a
                    className="profile-social"
                    href={normalizeUrl(user.vk_url)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <VkIcon />
                    vk: {urlHandle(user.vk_url)}
                  </a>
                )}
                {user.github_url && (
                  <a
                    className="profile-social"
                    href={normalizeUrl(user.github_url)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <GithubIcon />
                    gh: {urlHandle(user.github_url)}
                  </a>
                )}
              </div>
            )}
          </div>

          <button className="profile-card__edit" type="button" onClick={() => setEditing(true)}>
            Редактировать
          </button>
        </section>

        <div className="profile-page__sections">
          {eventsLoading ? (
            <p className="profile-page__status">Загрузка мероприятий…</p>
          ) : eventsError ? (
            <div className="profile-page__events-error" role="alert">
              <p>{eventsError}</p>
              <button
                className="profile-page__retry"
                type="button"
                onClick={() => {
                  setEventsError('')
                  setMyEvents(null)
                  setReloadKey((key) => key + 1)
                }}
              >
                Повторить
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="profile-empty">
              <p className="profile-empty__text">Вы пока не участвуете ни в одном мероприятии</p>
              <Link className="profile-empty__link" to="/">
                Перейти к событиям
              </Link>
            </div>
          ) : (
            <>
              {currentItems.length > 0 && (
                <section className="profile-section">
                  <h2 className="profile-section__title">Сейчас участвуете</h2>

                  <div className="profile-current">
                    {currentItems.map((item) => {
                      const event = item.event
                      const teamId = item.registration?.team_id
                      const team = teamId ? teamsById[teamId] : null
                      const poster = mediaUrl(event.banner_url) || posterMotopika

                      return (
                        <div className="profile-current__row" key={event.id}>
                          <EventCard event={event} poster={poster} />

                          {team ? (
                            <ProfileTeamCard team={team} />
                          ) : teamId ? (
                            <p className="profile-team-placeholder">Загрузка команды…</p>
                          ) : (
                            <div className="team-card profile-team-card">
                              <div className="team-card__body profile-team-empty">
                                <p className="team-card__label">Вы пока в одиночку</p>
                                <p className="profile-team-empty__text">
                                  Найдите команду на странице мероприятия или создайте свою.
                                </p>
                                <Link
                                  className="team-card__contact profile-team-empty__link"
                                  to={`/event/${event.id}/teams`}
                                >
                                  Найти команду
                                </Link>
                              </div>
                            </div>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {pastItems.length > 0 && (
                <section className="profile-section">
                  <h2 className="profile-section__title">Прошедшие события</h2>

                  <div className="profile-past">
                    {pastItems.map((item) => {
                      const event = item.event
                      const poster = mediaUrl(event.banner_url) || posterItone
                      return (
                        <EventCard key={event.id} event={event} poster={poster} withMeta />
                      )
                    })}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>

      {editing && (
        <EditProfileModal
          user={user}
          onClose={() => setEditing(false)}
          onSaved={() => {
            setEditing(false)
            setNotice('Профиль сохранён')
          }}
        />
      )}
    </main>
  )
}

export default Profile
