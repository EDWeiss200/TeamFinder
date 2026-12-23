import { useEffect, useMemo, useState } from 'react'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { listSoloParticipants } from '../../api/events.js'
import {
  inviteUserToTeam,
  kickTeamMember,
  leaveTeam,
  regenerateInviteToken,
  updateTeam,
} from '../../api/teams.js'
import { SPECIALIZATIONS, specializationLabel } from '../../lib/labels.js'

function personName(profile, fallback = 'Участник') {
  if (!profile) return fallback
  return profile.nickname || profile.full_name || fallback
}

function soloFiltersKey(eventId, filters, reloadKey) {
  return `${eventId ?? ''}|${filters.specialization}|${filters.skills.join(',')}|${reloadKey}`
}

function pickInviteRole(team, participant) {
  const needed = team?.needed_roles ?? []
  const specializations = participant?.user?.specializations ?? []
  return (
    needed.find((role) => specializations.includes(role)) ??
    needed[0] ??
    specializations[0] ??
    null
  )
}

async function copyText(text) {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.select()
  const copied = document.execCommand('copy')
  document.body.removeChild(textarea)
  if (!copied) throw new Error('copy failed')
}

function MyTeamPanel({
  event,
  team,
  user,
  requests = [],
  onTeamUpdate,
  onTeamRemoved,
  onLeft,
  onRequestsChanged,
  onOpenUser,
}) {
  const [panelError, setPanelError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyAction, setBusyAction] = useState(null)
  const [kickBusyId, setKickBusyId] = useState(null)

  const [editing, setEditing] = useState(false)
  const [editName, setEditName] = useState('')
  const [editDescription, setEditDescription] = useState('')
  const [editMaxMembers, setEditMaxMembers] = useState('')
  const [editRoles, setEditRoles] = useState([])
  const [editAutoMatch, setEditAutoMatch] = useState(true)
  const [editError, setEditError] = useState('')

  const [soloFilters, setSoloFilters] = useState({ specialization: '', skills: [] })
  const [specDraft, setSpecDraft] = useState('')
  const [skillsDraft, setSkillsDraft] = useState('')
  const [soloState, setSoloState] = useState({
    key: '',
    items: [],
    total: 0,
    error: '',
  })
  const [soloReloadKey, setSoloReloadKey] = useState(0)
  const [invitingId, setInvitingId] = useState(null)
  const [inviteErrors, setInviteErrors] = useState({})
  const [invitedIds, setInvitedIds] = useState(() => new Set())
  const [inviteMessage, setInviteMessage] = useState('')

  const isCaptain = Boolean(team?.is_user_captain)
  const eventId = event?.id ?? team?.event_id
  const soloRequestKey = soloFiltersKey(eventId, soloFilters, soloReloadKey)
  const soloCurrent =
    soloState.key === soloRequestKey
      ? { ...soloState, loading: false }
      : {
          loading: Boolean(isCaptain && eventId),
          items: [],
          total: 0,
          error: '',
        }

  useEffect(() => {
    if (!isCaptain || !eventId) return undefined

    const controller = new AbortController()
    let alive = true
    const requestKey = soloFiltersKey(eventId, soloFilters, soloReloadKey)

    listSoloParticipants(eventId, {
      specialization: soloFilters.specialization || undefined,
      skills: soloFilters.skills,
      size: 50,
      signal: controller.signal,
    })
      .then((page) => {
        if (!alive) return
        setSoloState({
          key: requestKey,
          items: Array.isArray(page?.items) ? page.items : [],
          total: page?.total ?? page?.items?.length ?? 0,
          error: '',
        })
      })
      .catch((loadError) => {
        if (!alive || loadError?.name === 'AbortError') return
        setSoloState({
          key: requestKey,
          items: [],
          total: 0,
          error: errorMessage(loadError, 'Не удалось загрузить свободных участников'),
        })
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [isCaptain, eventId, soloFilters, soloReloadKey])

  const sentOfferUserIds = useMemo(() => {
    return new Set(
      (requests ?? [])
        .filter((request) => request.team_id === team?.id && request.status === 'pending_user')
        .map((request) => request.user_id),
    )
  }, [requests, team?.id])

  const activeInvitedIds = useMemo(() => {
    const result = new Set()
    for (const userId of invitedIds) {
      const hasFinished = (requests ?? []).some(
        (request) =>
          request.team_id === team?.id &&
          request.user_id === userId &&
          request.status !== 'pending_user',
      )
      if (!hasFinished) result.add(userId)
    }
    return result
  }, [invitedIds, requests, team?.id])

  if (!team) return null

  const members = team.members ?? []
  const membersCount = team.members_count ?? members.length
  const effectiveLimit = Math.min(
    team.max_members ?? membersCount,
    event?.max_team_size ?? team.max_members ?? membersCount,
  )
  const isFull = membersCount >= effectiveLimit && effectiveLimit > 0
  const inviteLink = team.invite_token
    ? `${window.location.origin}/event/${team.event_id}/join-team?token=${encodeURIComponent(
        team.invite_token,
      )}`
    : ''

  const captainMember = members.find((member) => member.is_captain)
  const captainName = captainMember
    ? personName(captainMember, 'Капитан')
    : team.is_user_captain
      ? personName(user, 'Вы')
      : '—'

  const clearMessages = () => {
    setPanelError('')
    setNotice('')
  }

  const openEdit = () => {
    clearMessages()
    setEditName(team.name ?? '')
    setEditDescription(team.description ?? '')
    setEditMaxMembers(String(team.max_members ?? ''))
    setEditRoles([...(team.needed_roles ?? [])])
    setEditAutoMatch(Boolean(team.allow_auto_match))
    setEditError('')
    setEditing(true)
  }

  const toggleEditRole = (role) => {
    setEditRoles((current) =>
      current.includes(role) ? current.filter((item) => item !== role) : [...current, role],
    )
  }

  const handleSaveEdit = async (submitEvent) => {
    submitEvent.preventDefault()
    if (busyAction) return

    const trimmedName = editName.trim()
    if (trimmedName.length < 2) {
      setEditError('Название команды должно содержать минимум 2 символа')
      return
    }

    const maxMembers = Number.parseInt(editMaxMembers, 10)
    const minSize = event?.min_team_size ?? 1
    const maxSize = event?.max_team_size ?? 50

    if (!Number.isInteger(maxMembers) || maxMembers < minSize || maxMembers > maxSize) {
      setEditError(`Количество участников — от ${minSize} до ${maxSize}`)
      return
    }

    if (maxMembers < membersCount) {
      setEditError(`Нельзя установить размер меньше числа участников (${membersCount})`)
      return
    }

    if (editRoles.length > Math.max(0, maxMembers - 1)) {
      setEditError(`Можно выбрать не больше ${Math.max(0, maxMembers - 1)} ролей`)
      return
    }

    setEditError('')
    setPanelError('')
    setNotice('')
    setBusyAction('edit')

    try {
      const updated = await updateTeam(team.id, {
        name: trimmedName,
        description: editDescription.trim() || null,
        max_members: maxMembers,
        needed_roles: editRoles,
        allow_auto_match: editAutoMatch,
      })
      setEditing(false)
      setNotice('Данные команды сохранены')
      onTeamUpdate(updated)
    } catch (saveError) {
      setEditError(errorMessage(saveError, 'Не удалось сохранить команду'))
    } finally {
      setBusyAction(null)
    }
  }

  const handleLeave = async () => {
    if (busyAction) return

    const question =
      team.is_user_captain && membersCount > 1
        ? 'Выйти из команды? Капитанство перейдёт самому раннему участнику.'
        : team.is_user_captain
          ? 'Выйти из команды? Команда будет удалена.'
          : 'Выйти из команды?'

    if (!window.confirm(question)) return

    clearMessages()
    setBusyAction('leave')

    try {
      await leaveTeam(team.id)
      onLeft()
    } catch (leaveError) {
      setPanelError(errorMessage(leaveError, 'Не удалось выйти из команды'))
    } finally {
      setBusyAction(null)
    }
  }

  const handleKick = async (member) => {
    if (kickBusyId) return
    const name = personName(member, 'участника')
    if (!window.confirm(`Исключить участника «${name}» из команды?`)) return

    clearMessages()
    setKickBusyId(member.user_id)

    try {
      const updated = await kickTeamMember(team.id, member.user_id)
      if (updated) onTeamUpdate(updated)
      else onTeamRemoved()
    } catch (kickError) {
      setPanelError(errorMessage(kickError, 'Не удалось исключить участника'))
    } finally {
      setKickBusyId(null)
    }
  }

  const handleCopyLink = async () => {
    if (!inviteLink) return
    clearMessages()
    try {
      await copyText(inviteLink)
      setNotice('Ссылка-приглашение скопирована')
    } catch {
      setPanelError('Не удалось скопировать ссылку — выделите её и скопируйте вручную')
    }
  }

  const handleRegenerate = async () => {
    if (busyAction) return
    if (!window.confirm('Перевыпустить ссылку? Старая ссылка перестанет работать.')) return

    clearMessages()
    setBusyAction('regenerate')

    try {
      const result = await regenerateInviteToken(team.id)
      if (result?.invite_token) {
        onTeamUpdate({ ...team, invite_token: result.invite_token })
      }
      setNotice('Новая ссылка-приглашение создана. Старая больше не действует.')
    } catch (regenerateError) {
      setPanelError(errorMessage(regenerateError, 'Не удалось перевыпустить ссылку'))
    } finally {
      setBusyAction(null)
    }
  }

  const applySoloFilters = (submitEvent) => {
    submitEvent.preventDefault()
    const skills = skillsDraft
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean)
    setSoloFilters({ specialization: specDraft, skills })
  }

  const resetSoloFilters = () => {
    setSpecDraft('')
    setSkillsDraft('')
    setSoloFilters({ specialization: '', skills: [] })
  }

  const handleInvite = async (participant) => {
    if (!isCaptain || invitingId || isFull) return
    const userId = participant.user_id
    if (!userId) return

    setInviteErrors((current) => {
      if (!current[userId]) return current
      const next = { ...current }
      delete next[userId]
      return next
    })
    setInvitingId(userId)

    try {
      const role = pickInviteRole(team, participant)
      const payload = {}
      if (role) payload.target_role = role
      if (inviteMessage.trim()) payload.message = inviteMessage.trim()

      await inviteUserToTeam(team.id, userId, payload)
      setInvitedIds((current) => new Set(current).add(userId))
      onRequestsChanged?.()
    } catch (inviteError) {
      setInviteErrors((current) => ({
        ...current,
        [userId]: errorMessage(inviteError, 'Не удалось отправить приглашение'),
      }))
    } finally {
      setInvitingId(null)
    }
  }

  const soloFiltersActive = Boolean(soloFilters.specialization || soloFilters.skills.length > 0)

  return (
    <section className="teams-panel my-team-panel" aria-labelledby="my-team-title">
      <div className="teams-panel__head">
        <div>
          <p className="my-team__eyebrow">Моя команда</p>
          <h3 className="teams-panel__title" id="my-team-title">
            {team.name}
          </h3>
        </div>

        {!editing && (
          <div className="my-team__head-actions">
            {isCaptain && (
              <button
                className="my-team__button my-team__button--ghost"
                type="button"
                onClick={openEdit}
                disabled={Boolean(busyAction)}
              >
                Редактировать
              </button>
            )}
            <button
              className="my-team__button my-team__button--danger"
              type="button"
              onClick={handleLeave}
              disabled={Boolean(busyAction)}
            >
              {busyAction === 'leave' ? 'Выходим…' : 'Покинуть команду'}
            </button>
          </div>
        )}
      </div>

      {notice && (
        <p className="my-team__notice" role="status">
          {notice}
        </p>
      )}
      {panelError && (
        <p className="teams-panel__error" role="alert">
          {panelError}
        </p>
      )}

      {editing ? (
        <form className="my-team__form" onSubmit={handleSaveEdit}>
          <label className="my-team__field">
            <span className="my-team__label">Название команды</span>
            <input
              className="my-team__input"
              type="text"
              value={editName}
              onChange={(changeEvent) => setEditName(changeEvent.target.value)}
              maxLength={150}
              disabled={busyAction === 'edit'}
            />
          </label>

          <label className="my-team__field">
            <span className="my-team__label">Описание</span>
            <textarea
              className="my-team__input my-team__textarea"
              value={editDescription}
              onChange={(changeEvent) => setEditDescription(changeEvent.target.value)}
              maxLength={1000}
              disabled={busyAction === 'edit'}
            />
          </label>

          <div className="my-team__field">
            <span className="my-team__label">Количество участников</span>
            <input
              className="my-team__input my-team__input--small"
              type="number"
              min={event?.min_team_size ?? 1}
              max={event?.max_team_size ?? 50}
              value={editMaxMembers}
              onChange={(changeEvent) => setEditMaxMembers(changeEvent.target.value)}
              disabled={busyAction === 'edit'}
            />
            <span className="my-team__hint">
              В команде сейчас {membersCount}{' '}
              {membersCount === 1 ? 'участник' : 'участников'}.
            </span>
          </div>

          <div className="my-team__field">
            <span className="my-team__label">Кого ищем</span>
            <ul className="my-team__role-options">
              {SPECIALIZATIONS.map((role) => {
                const active = editRoles.includes(role.value)
                return (
                  <li key={role.value}>
                    <button
                      className="my-team__role-toggle"
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleEditRole(role.value)}
                      disabled={busyAction === 'edit'}
                    >
                      {role.label}
                    </button>
                  </li>
                )
              })}
            </ul>
          </div>

          <label className="my-team__checkbox">
            <input
              type="checkbox"
              checked={editAutoMatch}
              onChange={(changeEvent) => setEditAutoMatch(changeEvent.target.checked)}
              disabled={busyAction === 'edit'}
            />
            <span>Разрешить автораспределение свободных участников</span>
          </label>

          {editError && (
            <p className="my-team__error" role="alert">
              {editError}
            </p>
          )}

          <div className="my-team__form-actions">
            <button
              className="my-team__button my-team__button--ghost"
              type="button"
              onClick={() => setEditing(false)}
              disabled={busyAction === 'edit'}
            >
              Отмена
            </button>
            <button
              className="my-team__button my-team__button--primary"
              type="submit"
              disabled={busyAction === 'edit'}
            >
              {busyAction === 'edit' ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </div>
        </form>
      ) : (
        <>
          {team.description && <p className="my-team__desc">{team.description}</p>}

          <div className="my-team__meta-row">
            <span>
              Состав: {membersCount}/{team.max_members ?? membersCount}
            </span>
            <span>Капитан: {captainName}</span>
            <span>
              Автораспределение: {team.allow_auto_match ? 'включено' : 'выключено'}
            </span>
          </div>

          {(team.needed_roles ?? []).length > 0 && (
            <div className="my-team__seeking">
              <span className="my-team__label">Ищем:</span>
              <ul className="team-card__skills">
                {team.needed_roles.map((role) => (
                  <li className="team-skill" key={role}>
                    {specializationLabel(role)}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}

      <div className="my-team__section">
        <h4 className="my-team__section-title">Состав команды</h4>
        <ul className="my-team__members">
          {members.map((member) => {
            const avatar = mediaUrl(member.avatar_url)
            const roles = (member.specializations ?? []).map(specializationLabel).join(', ')
            const isSelf = member.user_id === user?.id
            const canKick = isCaptain && !member.is_captain && !isSelf

            return (
              <li className="my-team__member" key={member.user_id}>
                <span
                  className="my-team__avatar"
                  aria-hidden="true"
                  style={avatar ? { backgroundImage: `url("${avatar}")` } : undefined}
                >
                  {!avatar && personName(member, 'У').trim().charAt(0).toUpperCase()}
                </span>
                <div className="my-team__member-info">
                  <p className="my-team__member-name">
                    {personName(member)}
                    {member.is_captain && (
                      <span className="my-team__captain-badge">Капитан</span>
                    )}
                    {isSelf && <span className="my-team__self-badge">Вы</span>}
                  </p>
                  <p className="my-team__member-meta">
                    {[
                      roles || 'Специализация не указана',
                      ...(member.skills ?? []).slice(0, 4),
                    ].join(' · ')}
                  </p>
                </div>
                {canKick && (
                  <button
                    className="my-team__kick"
                    type="button"
                    onClick={() => handleKick(member)}
                    disabled={kickBusyId === member.user_id}
                  >
                    {kickBusyId === member.user_id ? 'Исключаем…' : 'Исключить'}
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      </div>

      <div className="my-team__section my-team__invite">
        <h4 className="my-team__section-title">Ссылка-приглашение</h4>
        {inviteLink ? (
          <>
            <div className="my-team__link-row">
              <input
                className="my-team__link-input"
                type="text"
                readOnly
                value={inviteLink}
                aria-label="Ссылка-приглашение в команду"
                onFocus={(focusEvent) => focusEvent.target.select()}
              />
              <button
                className="my-team__button my-team__button--primary"
                type="button"
                onClick={handleCopyLink}
              >
                Скопировать
              </button>
              {isCaptain && (
                <button
                  className="my-team__button my-team__button--ghost"
                  type="button"
                  onClick={handleRegenerate}
                  disabled={Boolean(busyAction)}
                >
                  {busyAction === 'regenerate' ? 'Перевыпускаем…' : 'Перевыпустить'}
                </button>
              )}
            </div>
            <p className="my-team__hint">
              Любой пользователь с этой ссылкой сможет вступить в команду. Если он ещё не
              регистрировался на мероприятие, регистрация создастся автоматически.
            </p>
          </>
        ) : (
          <p className="teams-panel__muted">Ссылка-приглашение пока недоступна.</p>
        )}
      </div>

      {isCaptain && (
        <div className="my-team__section my-team__solo">
          <h4 className="my-team__section-title">Свободные участники</h4>
          <p className="my-team__hint">
            Найдите подходящего участника без команды и отправьте ему приглашение.
          </p>

          <form className="solo-filter" onSubmit={applySoloFilters}>
            <label className="solo-filter__field">
              <span className="my-team__label">Специализация</span>
              <select
                className="solo-filter__select"
                value={specDraft}
                onChange={(changeEvent) => setSpecDraft(changeEvent.target.value)}
              >
                <option value="">Любая</option>
                {SPECIALIZATIONS.map((role) => (
                  <option value={role.value} key={role.value}>
                    {role.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="solo-filter__field solo-filter__field--grow">
              <span className="my-team__label">Навыки (через запятую)</span>
              <input
                className="solo-filter__input"
                type="text"
                placeholder="React, Python, Figma"
                value={skillsDraft}
                onChange={(changeEvent) => setSkillsDraft(changeEvent.target.value)}
              />
            </label>

            <div className="solo-filter__actions">
              <button className="solo-filter__submit" type="submit">
                Найти
              </button>
              {soloFiltersActive && (
                <button
                  className="solo-filter__reset"
                  type="button"
                  onClick={resetSoloFilters}
                >
                  Сбросить
                </button>
              )}
            </div>
          </form>

          <label className="solo__message-field">
            <span className="my-team__label">Сообщение к приглашению (необязательно)</span>
            <input
              className="solo-filter__input"
              type="text"
              placeholder="Например: привет! Ищем фронтендера в команду"
              value={inviteMessage}
              onChange={(changeEvent) => setInviteMessage(changeEvent.target.value)}
              maxLength={1000}
            />
          </label>

          {soloCurrent.loading ? (
            <p className="teams-panel__muted">Загружаем свободных участников…</p>
          ) : soloCurrent.error ? (
            <div className="my-team__error" role="alert">
              <p>{soloCurrent.error}</p>
              <button
                className="my-team__button my-team__button--ghost"
                type="button"
                onClick={() => setSoloReloadKey((key) => key + 1)}
              >
                Повторить
              </button>
            </div>
          ) : soloCurrent.items.length === 0 ? (
            <p className="teams-panel__muted">
              {soloFiltersActive
                ? 'Свободных участников с такими фильтрами не найдено.'
                : 'Свободных участников пока нет.'}
            </p>
          ) : (
            <>
              <p className="my-team__hint">Найдено участников: {soloCurrent.total}</p>
              <ul className="solo-list">
                {soloCurrent.items.map((participant) => {
                  const profile = participant.user ?? {}
                  const userId = participant.user_id ?? profile.id
                  const avatar = mediaUrl(profile.avatar_url)
                  const isInvited =
                    sentOfferUserIds.has(userId) || activeInvitedIds.has(userId)
                  const isInviting = invitingId === userId
                  const specs = (profile.specializations ?? [])
                    .map(specializationLabel)
                    .join(', ')
                  const meta = [specs, profile.university].filter(Boolean).join(' · ')
                  const skills = (profile.skills ?? []).slice(0, 8)
                  const inviteError = inviteErrors[userId]

                  let buttonLabel = 'Пригласить'
                  if (isInvited) buttonLabel = 'Приглашение отправлено'
                  else if (isFull) buttonLabel = 'Мест нет'
                  else if (isInviting) buttonLabel = 'Отправляем…'

                  return (
                    <li
                      className={`solo-card${onOpenUser ? ' solo-card--clickable' : ''}`}
                      key={userId}
                      onClick={(clickEvent) => {
                        if (!onOpenUser || !userId) return
                        if (
                          clickEvent.target.closest(
                            'button, a, input, textarea, select',
                          )
                        ) {
                          return
                        }
                        onOpenUser(userId, profile)
                      }}
                    >
                      <span
                        className="solo-card__avatar"
                        aria-hidden="true"
                        style={avatar ? { backgroundImage: `url("${avatar}")` } : undefined}
                      >
                        {!avatar && personName(profile, 'У').trim().charAt(0).toUpperCase()}
                      </span>
                      <div className="solo-card__body">
                        <p className="solo-card__name">
                          {onOpenUser && userId ? (
                            <button
                              className="solo-card__name-button"
                              type="button"
                              onClick={() => onOpenUser(userId, profile)}
                            >
                              {personName(profile)}
                            </button>
                          ) : (
                            personName(profile)
                          )}
                        </p>
                        {meta && <p className="solo-card__meta">{meta}</p>}
                        {skills.length > 0 && (
                          <ul className="solo-card__skills">
                            {skills.map((skill, index) => (
                              <li className="solo-card__skill" key={`${userId}-${skill}-${index}`}>
                                {skill}
                              </li>
                            ))}
                          </ul>
                        )}
                        {inviteError && (
                          <p className="solo-card__error" role="alert">
                            {inviteError}
                          </p>
                        )}
                      </div>
                      <button
                        className="solo-card__invite"
                        type="button"
                        onClick={() => handleInvite(participant)}
                        disabled={isInvited || isFull || isInviting || !isCaptain}
                      >
                        {buttonLabel}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </>
          )}
        </div>
      )}
    </section>
  )
}

export default MyTeamPanel
