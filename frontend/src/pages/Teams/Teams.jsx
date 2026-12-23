import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import banner from '../Home/images/Banner.svg'
import loupe from '../Home/images/loupe.svg'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { ensureEventRegistration, getEvent } from '../../api/events.js'
import { applyToTeam, getTeam, listMyRequests, listTeams } from '../../api/teams.js'
import { demoTeams } from '../../api/mockData.js'
import { useAuth } from '../../auth/useAuth.js'
import { useEvent } from '../../hooks/useEvent.js'
import { hasCustomFields } from '../../lib/customFields.js'
import {
  eventThemeColor,
  SPECIALIZATIONS,
  specializationLabel,
} from '../../lib/labels.js'
import ApplyTeamModal from '../../components/ApplyTeamModal.jsx'
import EventRegistrationModal from '../../components/EventRegistrationModal.jsx'
import ParticipantDetailsModal from '../../components/ParticipantDetailsModal.jsx'
import TeamDetailsModal from '../../components/TeamDetailsModal.jsx'
import UserAvatar from '../../components/UserAvatar.jsx'
import MyTeamPanel from './MyTeamPanel.jsx'
import RequestsPanel from './RequestsPanel.jsx'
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
  const {
    event,
    loading: eventLoading,
    demo,
    error: eventError,
    reload: reloadEvent,
  } = useEvent(eventId)

  const [query, setQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('')
  const [freeSlotsOnly, setFreeSlotsOnly] = useState(false)

  const [teams, setTeams] = useState(null)
  const [teamsError, setTeamsError] = useState('')

  const [requests, setRequests] = useState([])
  const [requestsLoading, setRequestsLoading] = useState(false)
  const [requestsError, setRequestsError] = useState('')
  const [appliedIds, setAppliedIds] = useState(() => new Set())

  const [registrationState, setRegistrationState] = useState({
    eventId: null,
    registration: null,
  })
  const myRegistration =
    event && registrationState.eventId === event.id
      ? registrationState.registration
      : (event?.my_registration ?? null)
  const [myTeam, setMyTeam] = useState(null)
  const [myTeamLoading, setMyTeamLoading] = useState(false)
  const [myTeamError, setMyTeamError] = useState('')

  const [errors, setErrors] = useState({})
  const [applyingId, setApplyingId] = useState(null)
  const [registrationModal, setRegistrationModal] = useState(null)
  const [applyModal, setApplyModal] = useState(null)
  const [teamModal, setTeamModal] = useState(null)
  const [userModal, setUserModal] = useState(null)
  const [syncKey, setSyncKey] = useState(0)
  const [notice] = useState(() =>
    location.state?.teamCreated ? `Команда «${location.state.teamCreated}» создана` : '',
  )

  const refreshAll = useCallback(() => setSyncKey((key) => key + 1), [])

  // Список команд: серверные фильтры needed_role / has_free_slots.
  useEffect(() => {
    if (!event || demo) return undefined

    const controller = new AbortController()
    let alive = true

    setTeams(null)
    setTeamsError('')

    listTeams(event.id, {
      neededRole: roleFilter || undefined,
      hasFreeSlots: freeSlotsOnly ? true : undefined,
      size: 100,
      signal: controller.signal,
    })
      .then((page) => {
        if (!alive) return
        setTeams(Array.isArray(page?.items) ? page.items : [])
      })
      .catch((loadError) => {
        if (!alive || loadError?.name === 'AbortError') return
        setTeams([])
        setTeamsError(errorMessage(loadError, 'Не удалось загрузить команды'))
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [event, demo, roleFilter, freeSlotsOnly, syncKey])

  // Мои заявки и приглашения.
  useEffect(() => {
    if (!event || demo || !user) {
      setRequests([])
      setRequestsError('')
      setRequestsLoading(false)
      setAppliedIds(new Set())
      return undefined
    }

    const controller = new AbortController()
    let alive = true

    setRequestsLoading(true)
    setRequestsError('')

    listMyRequests(event.id, { signal: controller.signal })
      .then((list) => {
        if (!alive) return
        const items = Array.isArray(list) ? list : []
        setRequests(items)

        const pendingTeamIds = new Set(
          items
            .filter(
              (item) =>
                item.user_id === user.id &&
                item.request_type === 'application' &&
                (item.status === 'pending_captain' || item.status === 'pending_user'),
            )
            .map((item) => item.team_id),
        )
        setAppliedIds(pendingTeamIds)
      })
      .catch((loadError) => {
        if (!alive || loadError?.name === 'AbortError') return
        setRequestsError(errorMessage(loadError, 'Не удалось загрузить заявки'))
      })
      .finally(() => {
        if (alive) setRequestsLoading(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [event, demo, user, syncKey])

  // Актуальная регистрация и детальная карточка моей команды.
  useEffect(() => {
    if (!event || demo || !user) {
      setMyTeam(null)
      setMyTeamError('')
      setMyTeamLoading(false)
      return undefined
    }

    const controller = new AbortController()
    let alive = true

    setMyTeamLoading(true)
    setMyTeamError('')

    async function loadMyTeam() {
      let registration = event.my_registration ?? null

      try {
        const fresh = await getEvent(event.id, { signal: controller.signal })
        registration = fresh?.my_registration ?? null
      } catch (refreshError) {
        if (refreshError?.name === 'AbortError') return
      }

      if (!alive) return
      setRegistrationState({ eventId: event.id, registration })

      if (!registration?.team_id) {
        setMyTeam(null)
        setMyTeamLoading(false)
        return
      }

      try {
        const team = await getTeam(registration.team_id, { signal: controller.signal })
        if (!alive) return
        setMyTeam(team)
      } catch (teamError) {
        if (teamError?.name === 'AbortError') return
        if (alive) {
          setMyTeam(null)
          setMyTeamError(errorMessage(teamError, 'Не удалось загрузить вашу команду'))
        }
      } finally {
        if (alive) setMyTeamLoading(false)
      }
    }

    loadMyTeam()

    return () => {
      alive = false
      controller.abort()
    }
  }, [event, demo, user, syncKey])

  const myActiveApplications = useMemo(() => {
    const map = new Map()
    if (!user) return map
    for (const request of requests) {
      if (
        request.user_id === user.id &&
        request.request_type === 'application' &&
        (request.status === 'pending_captain' || request.status === 'pending_user')
      ) {
        map.set(request.team_id, request.status)
      }
    }
    return map
  }, [requests, user])

  const baseTeams = demo ? demoTeams : teams
  const search = query.trim().toLowerCase()

  const filteredTeams = useMemo(() => {
    return (baseTeams ?? []).filter((team) => {
      if (roleFilter && !(team.needed_roles ?? []).includes(roleFilter)) return false

      const members = team.members ?? []
      const membersCount = team.members_count ?? members.length

      if (freeSlotsOnly && membersCount >= (team.max_members ?? membersCount)) return false

      if (!search) return true

      const roleLabels = members.flatMap((member) =>
        (member.specializations ?? []).map(specializationLabel),
      )

      const haystack = [
        team.name,
        team.description,
        `${membersCount}/${team.max_members}`,
        ...(team.needed_roles ?? []).map(specializationLabel),
        ...roleLabels,
        ...members.map((member) => member.full_name),
        ...members.flatMap((member) => member.skills ?? []),
      ]
        .join(' ')
        .toLowerCase()

      return haystack.includes(search)
    })
  }, [baseTeams, roleFilter, freeSlotsOnly, search])

  const openTeam = useCallback((teamId, initialTeam = null) => {
    if (!teamId) return
    setTeamModal({ teamId, initialTeam })
  }, [])

  const openUser = useCallback((userId, initialUser = null) => {
    if (!userId) return
    setUserModal({ userId, initialUser })
  }, [])

  const openApplyModal = useCallback((team) => {
    setErrors((current) => {
      if (!current[team.id]) return current
      const next = { ...current }
      delete next[team.id]
      return next
    })
    setApplyModal({ team })
  }, [])

  const performApply = async (team, message = '') => {
    setApplyingId(team.id)
    setErrors((current) => {
      const next = { ...current }
      delete next[team.id]
      return next
    })

    try {
      if (!myRegistration) {
        const registration = await ensureEventRegistration(event)
        setRegistrationState({ eventId: event.id, registration })
      }

      const targetRole = pickTargetRole(team, user)
      const payload = {}
      if (targetRole) payload.target_role = targetRole
      const trimmedMessage = typeof message === 'string' ? message.trim() : ''
      if (trimmedMessage) payload.message = trimmedMessage

      const request = await applyToTeam(team.id, payload)

      setApplyModal(null)
      if (request?.status === 'accepted') {
        refreshAll()
      } else {
        setAppliedIds((current) => new Set(current).add(team.id))
        refreshAll()
      }
    } catch (applyError) {
      setErrors((current) => ({
        ...current,
        [team.id]: errorMessage(applyError, 'Не удалось отправить заявку'),
      }))
    } finally {
      setApplyingId(null)
    }
  }

  const handleContact = (team) => {
    if (!user) {
      navigate('/login', { state: { from: location.pathname } })
      return
    }

    if (!event || demo) {
      setErrors((current) => ({
        ...current,
        [team.id]: 'Демо-режим: бэкенд недоступен, заявку отправить нельзя',
      }))
      return
    }

    if (!myRegistration && hasCustomFields(event)) {
      setRegistrationModal({ team })
      return
    }

    openApplyModal(team)
  }

  const handleRegistered = (registration) => {
    const pendingTeam = registrationModal?.team
    setRegistrationModal(null)
    if (event) setRegistrationState({ eventId: event.id, registration })
    if (pendingTeam) openApplyModal(pendingTeam)
  }

  const handleTeamUpdate = useCallback(
    (team) => {
      setMyTeam(team)
      setSyncKey((key) => key + 1)
    },
    [],
  )

  const handleTeamRemoved = useCallback(() => {
    setMyTeam(null)
    setSyncKey((key) => key + 1)
  }, [])

  if (eventLoading) {
    return (
      <main className="teams-page">
        <header className="teams-page__header">
          <Link className="teams-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="teams-page__avatar" />
        </header>
        <p className="teams-page__status">Загрузка мероприятия…</p>
      </main>
    )
  }

  if (eventError && !event) {
    return (
      <main className="teams-page">
        <header className="teams-page__header">
          <Link className="teams-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="teams-page__avatar" />
        </header>
        <section className="teams-page__content">
          <div className="teams-page__inner">
            <div className="teams-page__state">
              <h1 className="teams-page__state-title">Не удалось загрузить мероприятие</h1>
              <p className="teams-page__state-text">
                {errorMessage(eventError, 'Проверьте адрес или попробуйте позже')}
              </p>
              <div className="teams-page__state-actions">
                <button
                  className="teams-page__state-button"
                  type="button"
                  onClick={reloadEvent}
                >
                  Повторить
                </button>
                <Link className="teams-page__state-link" to="/">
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
      <main className="teams-page">
        <header className="teams-page__header">
          <Link className="teams-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="teams-page__avatar" />
        </header>
        <section className="teams-page__content">
          <div className="teams-page__inner">
            <div className="teams-page__state">
              <h1 className="teams-page__state-title">Мероприятие не найдено</h1>
              <p className="teams-page__state-text">
                Возможно, оно снято с публикации или ссылка устарела.
              </p>
              <div className="teams-page__state-actions">
                <Link className="teams-page__state-link" to="/">
                  На главную
                </Link>
              </div>
            </div>
          </div>
        </section>
      </main>
    )
  }

  const themeColor = eventThemeColor(event.theme_color)
  const heroBanner = mediaUrl(event.banner_url) || banner
  const hasActiveFilters = Boolean(query.trim() || roleFilter || freeSlotsOnly)

  return (
    <main
      className="teams-page"
      style={themeColor ? { '--teams-theme': themeColor } : undefined}
    >
      <header className="teams-page__header">
        <Link className="teams-page__logo" to="/">
          TeamFinder
        </Link>
        <UserAvatar className="teams-page__avatar" />
      </header>

      <section className="teams-page__hero">
        <h1 className="teams-page__hero-title">{event.title}</h1>
        <img className="teams-page__art" src={heroBanner} alt="" aria-hidden="true" />
      </section>

      <section className="teams-page__content">
        <div className="teams-page__inner">
          {demo && (
            <p className="teams__notice teams__notice--demo" role="status">
              Демо-режим: бэкенд недоступен, показаны примерные данные.
            </p>
          )}

          {notice && (
            <p className="teams__notice" role="status">
              {notice}
            </p>
          )}

          <h2 className="teams-page__title">{event.title}</h2>

          {!demo && user && myTeamError && (
            <div className="teams__error" role="alert">
              <p>{myTeamError}</p>
              <button className="teams__retry" type="button" onClick={refreshAll}>
                Повторить
              </button>
            </div>
          )}

          {!demo && user && myTeamLoading && !myTeam && !myTeamError && (
            <p className="teams__loading">Проверяем вашу команду…</p>
          )}

          {!demo && user && (
            <div className="teams-page__panels">
              {myTeam && (
                <MyTeamPanel
                  event={event}
                  team={myTeam}
                  user={user}
                  requests={requests}
                  onTeamUpdate={handleTeamUpdate}
                  onTeamRemoved={handleTeamRemoved}
                  onLeft={handleTeamRemoved}
                  onRequestsChanged={refreshAll}
                  onOpenUser={openUser}
                />
              )}

              <RequestsPanel
                requests={requests}
                loading={requestsLoading}
                error={requestsError}
                user={user}
                myTeam={myTeam}
                onRefresh={refreshAll}
                onOpenTeam={openTeam}
                onOpenUser={openUser}
              />
            </div>
          )}

          {!demo && user && !myRegistration && (
            <p className="teams__hint">
              Вы ещё не зарегистрированы на мероприятие — при первом отклике регистрация
              произойдёт автоматически.
            </p>
          )}

          <div className="teams__toolbar">
            <form
              className="teams__search"
              role="search"
              onSubmit={(submitEvent) => submitEvent.preventDefault()}
            >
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

            <div className="teams__filters">
              <label className="teams__filter">
                <span className="teams__filter-label">Ищут роль</span>
                <select
                  className="teams__select"
                  value={roleFilter}
                  onChange={(changeEvent) => setRoleFilter(changeEvent.target.value)}
                >
                  <option value="">Любую</option>
                  {SPECIALIZATIONS.map((role) => (
                    <option value={role.value} key={role.value}>
                      {role.label}
                    </option>
                  ))}
                </select>
              </label>

              <label className="teams__checkbox">
                <input
                  type="checkbox"
                  checked={freeSlotsOnly}
                  onChange={(changeEvent) => setFreeSlotsOnly(changeEvent.target.checked)}
                />
                <span>Только со свободными местами</span>
              </label>
            </div>
          </div>

          {teamsError ? (
            <div className="teams__error" role="alert">
              <p>{teamsError}</p>
              <button className="teams__retry" type="button" onClick={refreshAll}>
                Повторить
              </button>
            </div>
          ) : !demo && teams === null ? (
            <p className="teams__empty">Загрузка команд…</p>
          ) : filteredTeams.length > 0 ? (
            <ul className="teams__grid">
              {filteredTeams.map((team) => {
                const members = team.members ?? []
                const membersCount = team.members_count ?? members.length
                const effectiveLimit = Math.min(
                  team.max_members ?? membersCount,
                  event.max_team_size ?? team.max_members ?? membersCount,
                )
                const isFull = effectiveLimit > 0 && membersCount >= effectiveLimit
                const pendingStatus = myActiveApplications.get(team.id)
                const isApplied = appliedIds.has(team.id) || Boolean(pendingStatus)
                const isMember =
                  Boolean(user) &&
                  (myRegistration?.team_id === team.id ||
                    members.some((member) => member.user_id === user.id))
                const inAnotherTeam =
                  Boolean(user) &&
                  Boolean(myRegistration?.team_id) &&
                  myRegistration.team_id !== team.id
                const isApplying = applyingId === team.id

                let contactLabel = 'Связаться'
                if (isMember) contactLabel = 'Вы в команде'
                else if (pendingStatus === 'pending_user') contactLabel = 'Подтвердите вступление'
                else if (isApplied) contactLabel = 'Заявка отправлена'
                else if (inAnotherTeam) contactLabel = 'Вы уже в другой команде'
                else if (isFull) contactLabel = 'Мест нет'
                else if (isApplying) contactLabel = 'Отправка…'

                return (
                  <li
                    className="team-card team-card--clickable"
                    key={team.id}
                    onClick={(clickEvent) => {
                      if (
                        clickEvent.target.closest(
                          'button, a, input, textarea, select',
                        )
                      ) {
                        return
                      }
                      openTeam(team.id, team)
                    }}
                  >
                    <div className="team-card__header">
                      <h3 className="team-card__name">
                        <button
                          className="team-card__name-button"
                          type="button"
                          onClick={() => openTeam(team.id, team)}
                        >
                          {team.name}
                        </button>
                      </h3>
                      <span className="team-card__size">
                        {membersCount}/{team.max_members} человек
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
                        disabled={
                          isMember || isApplied || inAnotherTeam || isFull || isApplying
                        }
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
          ) : (
            <p className="teams__empty">
              {hasActiveFilters ? 'Команды не найдены' : 'Команды пока не созданы'}
            </p>
          )}
        </div>
      </section>

      {registrationModal && (
        <EventRegistrationModal
          event={event}
          title="Анкета участника"
          onClose={() => setRegistrationModal(null)}
          onRegistered={handleRegistered}
        />
      )}

      {applyModal && (
        <ApplyTeamModal
          key={applyModal.team.id}
          team={applyModal.team}
          targetRole={pickTargetRole(applyModal.team, user)}
          submitting={applyingId === applyModal.team.id}
          error={errors[applyModal.team.id] || ''}
          onSubmit={(message) => performApply(applyModal.team, message)}
          onClose={() => {
            if (applyingId !== applyModal.team.id) setApplyModal(null)
          }}
        />
      )}

      {teamModal && (
        <TeamDetailsModal
          key={teamModal.teamId}
          teamId={teamModal.teamId}
          initialTeam={teamModal.initialTeam}
          onClose={() => setTeamModal(null)}
        />
      )}

      {userModal && (
        <ParticipantDetailsModal
          key={userModal.userId}
          userId={userModal.userId}
          initialUser={userModal.initialUser}
          onClose={() => setUserModal(null)}
        />
      )}
    </main>
  )
}

export default Teams
