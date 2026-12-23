import { useEffect, useId, useState } from 'react'
import { errorMessage, mediaUrl } from '../api/client.js'
import { getUser } from '../api/users.js'
import { specializationRoleLabel } from '../lib/labels.js'
import './DetailsModal.css'

function personName(profile) {
  if (!profile) return 'Участник'
  return profile.nickname || profile.full_name || 'Участник'
}

function normalizeUrl(value) {
  if (!value) return null
  const trimmed = String(value).trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://${trimmed.replace(/^\/+/, '')}`
}

function urlHandle(value) {
  if (!value) return ''
  try {
    const parsed = new URL(normalizeUrl(value))
    const segments = parsed.pathname.split('/').filter(Boolean)
    return segments.at(-1) ?? parsed.hostname
  } catch {
    return value
  }
}

function ParticipantDetailsModal({ userId, initialUser = null, onClose }) {
  const titleId = useId()
  const [profile, setProfile] = useState(initialUser)
  const [loading, setLoading] = useState(Boolean(userId) && !initialUser)
  const [error, setError] = useState(
    userId || initialUser ? '' : 'Участник не найден',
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
    if (!userId) return undefined
    if (initialUser && String(userId).startsWith('demo-')) return undefined

    const controller = new AbortController()
    let alive = true

    getUser(userId, { signal: controller.signal })
      .then((data) => {
        if (!alive) return
        if (data) setProfile(data)
        setError('')
      })
      .catch((loadError) => {
        if (!alive || loadError?.name === 'AbortError') return
        if (initialUser) {
          setProfile(initialUser)
          setError('')
        } else {
          setError(errorMessage(loadError, 'Не удалось загрузить профиль участника'))
        }
      })
      .finally(() => {
        if (alive) setLoading(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [userId, initialUser, reloadKey])

  const displayName = personName(profile)
  const avatar = mediaUrl(profile?.avatar_url)
  const initial = displayName.trim().charAt(0).toUpperCase() || 'У'
  const specializations = profile?.specializations ?? []
  const skills = profile?.skills ?? []

  const education = [
    profile?.university,
    profile?.study_group ? `Группа ${profile.study_group}` : null,
    profile?.course ? `${profile.course} курс` : null,
  ].filter(Boolean)

  const contacts = []
  if (profile?.telegram_username) {
    const username = profile.telegram_username.replace(/^@/, '')
    contacts.push({
      key: 'telegram',
      label: 'Telegram',
      value: `@${username}`,
      href: `https://t.me/${username}`,
    })
  }
  if (profile?.vk_url) {
    contacts.push({
      key: 'vk',
      label: 'VK',
      value: urlHandle(profile.vk_url),
      href: normalizeUrl(profile.vk_url),
    })
  }
  if (profile?.github_url) {
    contacts.push({
      key: 'github',
      label: 'GitHub',
      value: urlHandle(profile.github_url),
      href: normalizeUrl(profile.github_url),
    })
  }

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
            <p className="info-modal__eyebrow">Профиль участника</p>
            <h2 className="info-modal__title" id={titleId}>
              {profile ? displayName : 'Участник'}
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
          {loading && !profile ? (
            <p className="info-modal__state">Загрузка профиля…</p>
          ) : error && !profile ? (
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
          ) : profile ? (
            <>
              <div className="participant-details__head">
                <span
                  className="participant-details__avatar"
                  aria-hidden="true"
                  style={avatar ? { backgroundImage: `url("${avatar}")` } : undefined}
                >
                  {!avatar && initial}
                </span>
                <div className="participant-details__head-info">
                  {profile.nickname &&
                    profile.full_name &&
                    profile.nickname !== profile.full_name && (
                      <p className="participant-details__full-name">{profile.full_name}</p>
                    )}

                  {specializations.length > 0 ? (
                    <ul className="info-modal__chips">
                      {specializations.map((spec) => (
                        <li
                          className="info-modal__chip info-modal__chip--role"
                          key={spec}
                        >
                          {specializationRoleLabel(spec)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="info-modal__muted">Специализация не указана</p>
                  )}
                </div>
              </div>

              {education.length > 0 && (
                <section className="info-modal__section">
                  <h3 className="info-modal__section-title">Образование</h3>
                  <p className="info-modal__meta">
                    {education.map((item) => (
                      <span key={item}>{item}</span>
                    ))}
                  </p>
                </section>
              )}

              <section className="info-modal__section">
                <h3 className="info-modal__section-title">О себе</h3>
                {profile.bio ? (
                  <p className="info-modal__description">{profile.bio}</p>
                ) : (
                  <p className="info-modal__description info-modal__description--empty">
                    Участник пока не заполнил описание.
                  </p>
                )}
              </section>

              <section className="info-modal__section">
                <h3 className="info-modal__section-title">Навыки</h3>
                {skills.length > 0 ? (
                  <ul className="info-modal__chips">
                    {skills.map((skill, index) => (
                      <li className="info-modal__chip" key={`${skill}-${index}`}>
                        {skill}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="info-modal__muted">Навыки не указаны</p>
                )}
              </section>

              {contacts.length > 0 && (
                <section className="info-modal__section">
                  <h3 className="info-modal__section-title">Контакты</h3>
                  <ul className="participant-details__contacts">
                    {contacts.map((contact) => (
                      <li key={contact.key}>
                        {contact.href ? (
                          <a
                            className="participant-details__contact"
                            href={contact.href}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <span className="participant-details__contact-label">
                              {contact.label}
                            </span>
                            <span>{contact.value}</span>
                          </a>
                        ) : (
                          <span className="participant-details__contact">
                            <span className="participant-details__contact-label">
                              {contact.label}
                            </span>
                            <span>{contact.value}</span>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  )
}

export default ParticipantDetailsModal
