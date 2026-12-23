import { useEffect, useId, useState } from 'react'
import { errorMessage, mediaUrl } from '../api/client.js'
import { getTeam } from '../api/teams.js'
import { specializationLabel } from '../lib/labels.js'
import './DetailsModal.css'

function personName(profile, fallback = 'Участник') {
  if (!profile) return fallback
  return profile.nickname || profile.full_name || fallback
}

function TeamDetailsModal({ teamId, initialTeam = null, onClose }) {
  const titleId = useId()
  const [team, setTeam] = useState(initialTeam)
  const [loading, setLoading] = useState(Boolean(teamId) && !initialTeam)
  const [error, setError] = useState(
    teamId || initialTeam ? '' : 'Команда не найдена',
  )
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  useEffect(() => {
    if (!teamId) return undefined
    if (initialTeam && String(teamId).startsWith('demo-')) return undefined

    const controller = new AbortController()
    let alive = true

    getTeam(teamId, { signal: controller.signal })
      .then((data) => {
        if (!alive) return
        if (data) setTeam(data)
        setError('')
      })
      .catch((loadError) => {
        if (!alive || loadError?.name === 'AbortError') return
        if (initialTeam) {
          setTeam(initialTeam)
          setError('')
        } else {
          setError(errorMessage(loadError, 'Не удалось загрузить команду'))
        }
      })
      .finally(() => {
        if (alive) setLoading(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [teamId, initialTeam, reloadKey])

  const members = team?.members ?? []
  const membersCount = team?.members_count ?? members.length
  const captainMember =
    members.find((member) => member.is_captain) ??
    members.find((member) => member.user_id === team?.captain_id)
  const captainName = captainMember ? personName(captainMember, 'Капитан') : '—'
  const neededRoles = team?.needed_roles ?? []

  return (
    <div
      className="info-modal"
      role="presentation"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget) onClose()
      }}
    >
      <div
        className="info-modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="info-modal__header">
          <div>
            <p className="info-modal__eyebrow">Команда</p>
            <h2 className="info-modal__title" id={titleId}>
              {team?.name || 'Информация о команде'}
            </h2>
          </div>
          <button
            className="info-modal__close"
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <div className="info-modal__body">
          {loading && !team ? (
            <p className="info-modal__state">Загрузка команды…</p>
          ) : error && !team ? (
            <>
              <p className="info-modal__error" role="alert">
                {error}
              </p>
              <button
                className="info-modal__retry"
                type="button"
                onClick={() => {
                  setLoading(true)
                  setError('')
                  setReloadKey((key) => key + 1)
                }}
              >
                Повторить
              </button>
            </>
          ) : team ? (
            <>
              <div className="info-modal__section">
                <h3 className="info-modal__section-title">О команде</h3>
                {team.description ? (
                  <p className="info-modal__description">{team.description}</p>
                ) : (
                  <p className="info-modal__description info-modal__description--empty">
                    Команда пока не добавила описание.
                  </p>
                )}
              </div>

              <p className="info-modal__meta">
                <span>
                  Состав: {membersCount}/{team.max_members ?? membersCount}
                </span>
                <span>Капитан: {captainName}</span>
                {typeof team.allow_auto_match === 'boolean' && (
                  <span>
                    Автораспределение:{' '}
                    {team.allow_auto_match ? 'включено' : 'выключено'}
                  </span>
                )}
              </p>

              {neededRoles.length > 0 && (
                <section className="info-modal__section">
                  <h3 className="info-modal__section-title">Ищем</h3>
                  <ul className="info-modal__chips">
                    {neededRoles.map((role) => (
                      <li
                        className="info-modal__chip info-modal__chip--role"
                        key={role}
                      >
                        {specializationLabel(role)}
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <section className="info-modal__section">
                <h3 className="info-modal__section-title">Состав команды</h3>
                {members.length > 0 ? (
                  <ul className="team-details__members">
                    {members.map((member, index) => {
                      const avatar = mediaUrl(member.avatar_url)
                      const memberName = personName(member)
                      const isCaptain =
                        member.is_captain || member.user_id === team.captain_id
                      const roles = (member.specializations ?? [])
                        .map(specializationLabel)
                        .join(', ')
                      const skills = (member.skills ?? []).slice(0, 8)

                      return (
                        <li
                          className="team-details__member"
                          key={member.user_id ?? `${team.id}-${index}`}
                        >
                          <span
                            className="team-details__avatar"
                            aria-hidden="true"
                            style={
                              avatar
                                ? { backgroundImage: `url("${avatar}")` }
                                : undefined
                            }
                          >
                            {!avatar &&
                              memberName.trim().charAt(0).toUpperCase()}
                          </span>
                          <div className="team-details__member-info">
                            <p className="team-details__member-name">
                              {memberName}
                              {isCaptain && (
                                <span className="team-details__captain-badge">
                                  Капитан
                                </span>
                              )}
                            </p>
                            <p className="team-details__member-meta">
                              {roles || 'Специализация не указана'}
                            </p>
                            {skills.length > 0 && (
                              <ul className="team-details__skills">
                                {skills.map((skill, skillIndex) => (
                                  <li
                                    className="team-details__skill"
                                    key={`${member.user_id ?? index}-${skill}-${skillIndex}`}
                                  >
                                    {skill}
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                ) : (
                  <p className="info-modal__muted">В команде пока нет участников</p>
                )}
              </section>
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default TeamDetailsModal
