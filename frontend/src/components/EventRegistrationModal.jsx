import { useEffect, useState } from 'react'
import { errorMessage } from '../api/client.js'
import { getEvent, registerForEvent } from '../api/events.js'
import { normalizeCustomFields } from '../lib/customFields.js'
import './EventRegistrationModal.css'

function initialValue(field) {
  return field.type === 'checkbox' ? false : ''
}

function validateAndBuildAnswers(fields, rawAnswers) {
  const answers = {}
  const errors = {}

  for (const field of fields) {
    const raw = rawAnswers[field.id]
    const isEmpty =
      field.type === 'checkbox'
        ? raw !== true
        : raw === undefined || raw === null || String(raw).trim() === ''

    if (field.required && isEmpty) {
      errors[field.id] = `Заполните поле «${field.label}»`
      continue
    }

    if (isEmpty) continue

    if (field.type === 'number') {
      const numberValue = Number(raw)
      if (!Number.isFinite(numberValue)) {
        errors[field.id] = 'Введите число'
        continue
      }
      answers[field.id] = numberValue
      continue
    }

    if (field.type === 'select') {
      const value = String(raw)
      if (field.options.length > 0 && !field.options.some((option) => option.value === value)) {
        errors[field.id] = 'Выберите значение из списка'
        continue
      }
      answers[field.id] = value
      continue
    }

    if (field.type === 'checkbox') {
      answers[field.id] = true
      continue
    }

    answers[field.id] = String(raw).trim()
  }

  return { answers, errors }
}

function EventRegistrationModal({ event, onClose, onRegistered, title = 'Регистрация на событие' }) {
  const fields = normalizeCustomFields(event?.custom_fields_schema)
  const [answers, setAnswers] = useState(() =>
    Object.fromEntries(fields.map((field) => [field.id, initialValue(field)])),
  )
  const [fieldErrors, setFieldErrors] = useState({})
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    const handleKeyDown = (keyboardEvent) => {
      if (keyboardEvent.key === 'Escape' && !submitting) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, submitting])

  const setAnswer = (fieldId, value) => {
    setAnswers((current) => ({ ...current, [fieldId]: value }))
    setFieldErrors((current) => {
      if (!current[fieldId]) return current
      const next = { ...current }
      delete next[fieldId]
      return next
    })
  }

  const handleSubmit = async (submitEvent) => {
    submitEvent.preventDefault()
    if (submitting) return

    const { answers: payload, errors } = validateAndBuildAnswers(fields, answers)
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      setError('Заполните обязательные поля анкеты')
      return
    }

    setError('')
    setFieldErrors({})
    setSubmitting(true)

    try {
      const registration = await registerForEvent(event.id, payload)
      onRegistered(registration)
    } catch (requestError) {
      if (requestError?.status === 400) {
        try {
          const fresh = await getEvent(event.id)
          if (fresh?.my_registration) {
            onRegistered(fresh.my_registration)
            return
          }
        } catch {
          // Покажем исходную ошибку регистрации.
        }
      }
      setError(errorMessage(requestError, 'Не удалось зарегистрироваться на событие'))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div
      className="event-reg-modal"
      role="presentation"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget && !submitting) onClose()
      }}
    >
      <div
        className="event-reg-modal__dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-reg-modal-title"
      >
        <header className="event-reg-modal__header">
          <div>
            <h2 className="event-reg-modal__title" id="event-reg-modal-title">
              {title}
            </h2>
            <p className="event-reg-modal__subtitle">{event?.title}</p>
          </div>
          <button
            className="event-reg-modal__close"
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            disabled={submitting}
          >
            ×
          </button>
        </header>

        <form className="event-reg-modal__form" onSubmit={handleSubmit}>
          {fields.length > 0 ? (
            <p className="event-reg-modal__hint">
              Организатор просит ответить на несколько вопросов. Поля со звёздочкой обязательны.
            </p>
          ) : (
            <p className="event-reg-modal__hint">
              Подтвердите регистрацию, чтобы продолжить работу с командами.
            </p>
          )}

          {fields.map((field) => {
            const fieldId = `event-reg-${field.id}`
            const value = answers[field.id]
            const fieldError = fieldErrors[field.id]
            const label = (
              <span className="event-reg-modal__label">
                {field.label}
                {field.required && <span aria-hidden="true"> *</span>}
              </span>
            )

            if (field.type === 'select') {
              return (
                <label className="event-reg-modal__field" key={field.id} htmlFor={fieldId}>
                  {label}
                  <select
                    className="event-reg-modal__control"
                    id={fieldId}
                    value={value}
                    onChange={(changeEvent) => setAnswer(field.id, changeEvent.target.value)}
                    disabled={submitting}
                    aria-invalid={Boolean(fieldError)}
                  >
                    <option value="">Выберите вариант</option>
                    {field.options.map((option) => (
                      <option value={option.value} key={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                  {field.description && (
                    <span className="event-reg-modal__description">{field.description}</span>
                  )}
                  {fieldError && (
                    <span className="event-reg-modal__field-error" role="alert">
                      {fieldError}
                    </span>
                  )}
                </label>
              )
            }

            if (field.type === 'checkbox') {
              return (
                <div className="event-reg-modal__field" key={field.id}>
                  <label className="event-reg-modal__checkbox" htmlFor={fieldId}>
                    <input
                      id={fieldId}
                      type="checkbox"
                      checked={Boolean(value)}
                      onChange={(changeEvent) => setAnswer(field.id, changeEvent.target.checked)}
                      disabled={submitting}
                    />
                    <span>
                      {field.label}
                      {field.required && <span aria-hidden="true"> *</span>}
                    </span>
                  </label>
                  {field.description && (
                    <span className="event-reg-modal__description">{field.description}</span>
                  )}
                  {fieldError && (
                    <span className="event-reg-modal__field-error" role="alert">
                      {fieldError}
                    </span>
                  )}
                </div>
              )
            }

            if (field.type === 'textarea') {
              return (
                <label className="event-reg-modal__field" key={field.id} htmlFor={fieldId}>
                  {label}
                  <textarea
                    className="event-reg-modal__control event-reg-modal__control--textarea"
                    id={fieldId}
                    placeholder={field.placeholder}
                    value={value}
                    onChange={(changeEvent) => setAnswer(field.id, changeEvent.target.value)}
                    disabled={submitting}
                    aria-invalid={Boolean(fieldError)}
                  />
                  {field.description && (
                    <span className="event-reg-modal__description">{field.description}</span>
                  )}
                  {fieldError && (
                    <span className="event-reg-modal__field-error" role="alert">
                      {fieldError}
                    </span>
                  )}
                </label>
              )
            }

            return (
              <label className="event-reg-modal__field" key={field.id} htmlFor={fieldId}>
                {label}
                <input
                  className="event-reg-modal__control"
                  id={fieldId}
                  type={field.type === 'number' ? 'number' : 'text'}
                  placeholder={field.placeholder}
                  value={value}
                  onChange={(changeEvent) => setAnswer(field.id, changeEvent.target.value)}
                  disabled={submitting}
                  aria-invalid={Boolean(fieldError)}
                />
                {field.description && (
                  <span className="event-reg-modal__description">{field.description}</span>
                )}
                {fieldError && (
                  <span className="event-reg-modal__field-error" role="alert">
                    {fieldError}
                  </span>
                )}
              </label>
            )
          })}

          {error && (
            <p className="event-reg-modal__error" role="alert">
              {error}
            </p>
          )}

          <div className="event-reg-modal__actions">
            <button
              className="event-reg-modal__cancel"
              type="button"
              onClick={onClose}
              disabled={submitting}
            >
              Отмена
            </button>
            <button className="event-reg-modal__submit" type="submit" disabled={submitting}>
              {submitting ? 'Регистрируем…' : 'Зарегистрироваться'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default EventRegistrationModal
