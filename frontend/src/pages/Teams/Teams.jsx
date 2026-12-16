import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import banner from '../Home/images/Banner.svg'
import loupe from '../Home/images/loupe.svg'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { ensureEventRegistration } from '../../api/events.js'
import { applyToTeam, listMyRequests, listTeams } from '../../api/teams.js'
import { demoTeams } from '../../api/mockData.js'
import { useAuth } from '../../auth/useAuth.js'
import { useEvent } from '../../hooks/useEvent.js'
import { specializationLabel } from '../../lib/labels.js'
import UserAvatar from '../../components/UserAvatar.jsx'
import '../../components/TeamCard.css'
import './Teams.css'

function pickTargetRole(team, user) {
  const needed = team.needed_roles ?? []
  const specializations = user?.specializations ?? []
  return needed.find((role) => specializations.includes(role)) ?? needed[0] ?? null
}

function Teams() {
  const { eventId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { event } = useEvent(eventId)

  const [teamsState, setTeamsState] = useState({ eventId: null, items: null })
  const [query, setQuery] = useState('')
  const [appliedIds, setAppliedIds] = useState(() => new Set())
  const [errors, setErrors] = useState({})
  const [applyingId, setApplyingId] = useState(null)
  const [notice] = useState(
    location.state?.teamCreated ? `Команда «${location.state.teamCreated}» создана` : '',
  )

  useEffect(() => {
    if (!event || event.demo) return undefined

    const controller = new AbortController()
    let alive = true

    listTeams(event.id, { size: 100, signal: controller.signal })
      .then((page) => {
        if (!alive) return
        setTeamsState({
          eventId: event.id,
          items: Array.isArray(page?.items) ? page.items : [],
        })
      })
      .catch((error) => {
        if (!alive || error?.name === 'AbortError') return
        setTeamsState({ eventId: event.id, items: demoTeams })
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [event])

  // Восстанавливаем статус «Заявка отправлена» после перезагрузки страницы.
  useEffect(() => {
    if (!event || event.demo || !user) return undefined

    const controller = new AbortController()
    let alive = true

    listMyRequests(event.id, { signal: controller.signal })
      .then((requests) => {
        if (!alive || !Array.isArray(requests)) return

        const pendingTeamIds = requests
          .filter(
            (item) =>
              item.request_type === 'application' &&
              item.user_id === user.id &&
              (item.status === 'pending_captain' || item.status === 'pending_user'),
          )
          .map((item) => item.team_id)

        if (pendingTeamIds.length === 0) return

        setAppliedIds((current) => {
          const next = new Set(current)
          for (const id of pendingTeamIds) next.add(id)
          return next
        })
      })
      .catch(() => {
        // Список заявок недоступен — кнопки просто останутся активными.
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [event, user])

  const teams = !event
    ? null
    : event.demo
      ? demoTeams
      : teamsState.eventId === event.id
        ? teamsState.items
        : null

  const search = query.trim().toLowerCase()
  const filteredTeams = (teams ?? []).filter((team) => {
    const roleLabels = (team.members ?? []).flatMap((member) =>
      (member.specializations ?? []).map(specializationLabel),
    )

    const haystack = [
      team.name,
      `${team.members_count}/${team.max_members}`,
      ...(team.needed_roles ?? []).map(specializationLabel),
      ...roleLabels,
      ...(team.members ?? []).map((member) => member.full_name),
      ...(team.members ?? []).flatMap((member) => member.skills ?? []),
    ]
      .join(' ')
      .toLowerCase()

    return haystack.includes(search)
  })

  const handleContact = async (team) => {
    if (!user) {
      navigate('/login', { state: { from: location.pathname } })
      return
    }

    if (!event || event.demo) {
      setErrors((current) => ({
        ...current,
        [team.id]: 'Демо-режим: бэкенд недоступен, заявку отправить нельзя',
      }))
      return
    }

    setApplyingId(team.id)
    setErrors((current) => {
      const next = { ...current }
      delete next[team.id]
      return next
    })

    try {
      await ensureEventRegistration(event)
      const targetRole = pickTargetRole(team, user)
      await applyToTeam(team.id, targetRole ? { target_role: targetRole } : {})
      setAppliedIds((current) => new Set(current).add(team.id))
    } catch (error) {
      setErrors((current) => ({
        ...current,
        [team.id]: errorMessage(error, 'Не удалось отправить заявку'),
      }))
    } finally {
      setApplyingId(null)
    }
  }

  return (
    <main className="teams-page">
      <header className="teams-page__header">
        <Link className="teams-page__logo" to="/">
          Drill Flex
        </Link>
        <UserAvatar className="teams-page__avatar" />
      </header>

      <section className="teams-page__hero">
        <h1 className="teams-page__hero-title">{event?.title ?? 'О! Хакатон'}</h1>
        <img className="teams-page__art" src={banner} alt="" aria-hidden="true" />
      </section>

      <section className="teams-page__content">
        <div className="teams-page__inner">
          <h2 className="teams-page__title">{event?.title ?? 'О! Хакатон'}</h2>

          <form className="teams__search" role="search" onSubmit={(event) => event.preventDefault()}>
            <img className="teams__search-icon" src={loupe} alt="" aria-hidden="true" />
            <input
              className="teams__search-input"
              type="search"
              name="team-search"
              placeholder="Поиск команды"
              aria-label="Поиск команды"
              value={query}
              onChange={(changeEvent) => setQuery(changeEvent.target.value)}
            />
          </form>

          {notice && <p className="teams__notice">{notice}</p>}

          {teams === null ? (
            <p className="teams__empty">Загрузка команд…</p>
          ) : filteredTeams.length > 0 ? (
            <ul className="teams__grid">
              {filteredTeams.map((team) => {
                const members = team.members ?? []
                const isMember = Boolean(user) && members.some((member) => member.user_id === user.id)
                const isFull = team.members_count >= team.max_members
                const isApplied = appliedIds.has(team.id)
                const isApplying = applyingId === team.id

                let contactLabel = 'Связаться'
                if (isMember) contactLabel = 'Вы в команде'
                else if (isApplied) contactLabel = 'Заявка отправлена'
                else if (isFull) contactLabel = 'Мест нет'
                else if (isApplying) contactLabel = 'Отправка…'

                return (
                  <li className="team-card" key={team.id}>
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
                            const role = member.specializations?.[0]

                            return (
                              <li
                                className="team-role"
                                key={`${team.id}-${member.user_id ?? index}`}
                              >
                                <span
                                  className="team-role__avatar"
                                  aria-hidden="true"
                                  style={
                                    avatar
                                      ? { backgroundImage: `url("${avatar}")` }
                                      : undefined
                                  }
                                />
                                {specializationLabel(role)}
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
                                {specializationLabel(role)}
                              </li>
                            ))}
                          </ul>
                        </>
                      )}

                      <button
                        className="team-card__contact"
                        type="button"
                        disabled={isMember || isApplied || isFull || isApplying}
                        onClick={() => handleContact(team)}
                      >
                        {contactLabel}
                      </button>

                      {errors[team.id] && (
                        <p className="team-card__error" role="alert">
                          {errors[team.id]}
                        </p>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : teams.length === 0 ? (
            <p className="teams__empty">Команды пока не созданы</p>
          ) : (
            <p className="teams__empty">Команды не найдены</p>
          )}
        </div>
      </section>
    </main>
  )
}

export default Teams
