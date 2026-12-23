import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import banner from '../Home/images/Banner.svg'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { ensureEventRegistration } from '../../api/events.js'
import { createTeam } from '../../api/teams.js'
import { useAuth } from '../../auth/useAuth.js'
import { useEvent } from '../../hooks/useEvent.js'
import { hasCustomFields } from '../../lib/customFields.js'
import { eventThemeColor, SPECIALIZATIONS } from '../../lib/labels.js'
import EventRegistrationModal from '../../components/EventRegistrationModal.jsx'
import UserAvatar from '../../components/UserAvatar.jsx'
import './Register.css'

function Register() {
  const { eventId } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { event, loading, demo, error: eventError, reload } = useEvent(eventId)

  const [registrationState, setRegistrationState] = useState({
    eventId: null,
    registration: null,
  })
  const [registrationOpen, setRegistrationOpen] = useState(false)
  const [name, setName] = useState('')
  const [size, setSize] = useState('')
  const [selectedRoles, setSelectedRoles] = useState([])
  const [description, setDescription] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  if (loading) {
    return (
      <main className="register-page">
        <header className="register-page__header">
          <Link className="register-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="register-page__avatar" />
        </header>
        <p className="register-page__status">Загрузка мероприятия…</p>
      </main>
    )
  }

  if (eventError && !event) {
    return (
      <main className="register-page">
        <header className="register-page__header">
          <Link className="register-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="register-page__avatar" />
        </header>
        <section className="register-page__content">
          <div className="register-page__inner">
            <div className="register-page__state">
              <h1 className="register-page__state-title">Не удалось загрузить мероприятие</h1>
              <p className="register-page__state-text">
                {errorMessage(eventError, 'Проверьте адрес или попробуйте позже')}
              </p>
              <div className="register-page__state-actions">
                <button
                  className="register-page__state-button"
                  type="button"
                  onClick={reload}
                >
                  Повторить
                </button>
                <Link className="register-page__state-link" to="/">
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
      <main className="register-page">
        <header className="register-page__header">
          <Link className="register-page__logo" to="/">
            TeamFinder
          </Link>
          <UserAvatar className="register-page__avatar" />
        </header>
        <section className="register-page__content">
          <div className="register-page__inner">
            <div className="register-page__state">
              <h1 className="register-page__state-title">Мероприятие не найдено</h1>
              <Link className="register-page__state-link" to="/">
                На главную
              </Link>
            </div>
          </div>
        </section>
      </main>
    )
  }

  const current = event
  const registered =
    registrationState.eventId === current.id
      ? registrationState.registration
      : (current.my_registration ?? null)
  const themeColor = eventThemeColor(current.theme_color)
  const heroBanner = mediaUrl(current.banner_url) || banner
  const maxRoles = Math.max(0, current.max_team_size - 1)

  const toggleRole = (role) => {
    setSelectedRoles((roles) =>
      roles.includes(role) ? roles.filter((item) => item !== role) : [...roles, role],
    )
  }

  const submitTeam = async (registrationOverride = null) => {
    setError('')
    setSubmitting(true)

    try {
      const registration = registrationOverride ?? registered
      if (!registration) {
        const fresh = await ensureEventRegistration(current)
        setRegistrationState({ eventId: current.id, registration: fresh })
      }

      await createTeam(current.id, {
        name: name.trim(),
        description: description.trim() || null,
        max_members: Number.parseInt(size, 10),
        needed_roles: selectedRoles,
        allow_auto_match: true,
      })

      navigate(`/event/${current.id}/teams`, { state: { teamCreated: name.trim() } })
    } catch (requestError) {
      setError(errorMessage(requestError, 'Не удалось создать команду'))
    } finally {
      setSubmitting(false)
    }
  }

  const handleSubmit = async (submitEvent) => {
    submitEvent.preventDefault()

    if (submitting) return

    const teamName = name.trim()

    if (teamName.length < 2) {
      setError('Название команды должно содержать минимум 2 символа')
      return
    }

    const maxMembers = Number.parseInt(size, 10)

    if (
      !Number.isInteger(maxMembers) ||
      maxMembers < current.min_team_size ||
      maxMembers > current.max_team_size
    ) {
      setError(
        `Количество участников — от ${current.min_team_size} до ${current.max_team_size}`,
      )
      return
    }

    if (selectedRoles.length > Math.max(0, maxMembers - 1)) {
      setError(`Можно выбрать не больше ${Math.max(0, maxMembers - 1)} ролей`)
      return
    }

    if (!user) {
      navigate('/login', { state: { from: location.pathname } })
      return
    }

    if (demo) {
      setError('Демо-режим: бэкенд недоступен, команду создать нельзя')
      return
    }

    if (!registered && hasCustomFields(current)) {
      setRegistrationOpen(true)
      return
    }

    await submitTeam()
  }

  const handleRegistered = (registration) => {
    setRegistrationState({ eventId: current.id, registration })
    setRegistrationOpen(false)
    submitTeam(registration)
  }

  return (
    <main
      className="register-page"
      style={themeColor ? { '--event-theme': themeColor } : undefined}
    >
      <header className="register-page__header">
        <Link className="register-page__logo" to="/">
          TeamFinder
        </Link>
        <UserAvatar className="register-page__avatar" />
      </header>

      <section className="register-page__hero">
        <h1 className="register-page__hero-title">{current.title}</h1>
        <img className="register-page__art" src={heroBanner} alt="" aria-hidden="true" />
      </section>

      <section className="register-page__content">
        <div className="register-page__inner">
          <h2 className="register-page__title">{current.title}</h2>

          {demo && (
            <p className="register-page__notice" role="status">
              Демо-режим: бэкенд недоступен, показаны примерные данные.
            </p>
          )}

          <form className="register-card" onSubmit={handleSubmit}>
            <h3 className="register-card__title">Регистрация команды</h3>

            <input
              className="register-card__input"
              type="text"
              name="team-name"
              placeholder="Название"
              aria-label="Название команды"
              value={name}
              onChange={(changeEvent) => setName(changeEvent.target.value)}
              disabled={submitting}
            />

            <input
              className="register-card__input register-card__input--members"
              type="text"
              inputMode="numeric"
              name="team-size"
              placeholder="Количество участников"
              aria-label="Количество участников"
              value={size}
              onChange={(changeEvent) => setSize(changeEvent.target.value)}
              disabled={submitting}
            />

            <div className="register-card__roles">
              <p className="register-card__label">Отметьте требуемые роли</p>
              <p className="register-card__hint">
                Можно выбрать не больше {maxRoles}, участники — от {current.min_team_size} до{' '}
                {current.max_team_size} человек
              </p>

              <ul className="register-card__role-list">
                {SPECIALIZATIONS.map((role) => {
                  const isSelected = selectedRoles.includes(role.value)

                  return (
                    <li key={role.value}>
                      <button
                        className="register-role"
                        type="button"
                        aria-pressed={isSelected}
                        disabled={submitting}
                        onClick={() => toggleRole(role.value)}
                      >
                        {role.label}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>

            <textarea
              className="register-card__textarea"
              name="description"
              placeholder="Описание"
              aria-label="Описание команды"
              value={description}
              onChange={(changeEvent) => setDescription(changeEvent.target.value)}
              disabled={submitting}
            />

            {!registered && hasCustomFields(current) && !demo && (
              <p className="register-card__hint">
                Перед созданием команды нужно будет ответить на вопросы организатора.
              </p>
            )}

            {error && (
              <p className="register-card__error" role="alert">
                {error}
              </p>
            )}

            <button className="register-card__submit" type="submit" disabled={submitting}>
              {submitting ? 'Создаём команду…' : 'Зарегистрировать'}
            </button>
          </form>
        </div>
      </section>

      {registrationOpen && user && !demo && (
        <EventRegistrationModal
          event={current}
          title="Анкета участника"
          onClose={() => setRegistrationOpen(false)}
          onRegistered={handleRegistered}
        />
      )}
    </main>
  )
}

export default Register
