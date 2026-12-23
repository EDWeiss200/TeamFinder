import { useEffect, useId, useState } from 'react'
import { specializationLabel } from '../lib/labels.js'
import './DetailsModal.css'

function ApplyTeamModal({ team, targetRole, submitting = false, error = '', onSubmit, onClose }) {
  const titleId = useId()
  const messageId = useId()
  const [message, setMessage] = useState('')

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape' && !submitting) onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose, submitting])

  const handleSubmit = (submitEvent) => {
    submitEvent.preventDefault()
    if (submitting) return
    onSubmit(message)
  }

  return (
    <div
      className="info-modal"
      role="presentation"
      onMouseDown={(mouseEvent) => {
        if (mouseEvent.target === mouseEvent.currentTarget && !submitting) onClose()
      }}
    >
      <div
        className="info-modal__dialog info-modal__dialog--narrow"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <header className="info-modal__header">
          <div>
            <p className="info-modal__eyebrow">Отклик в команду</p>
            <h2 className="info-modal__title" id={titleId}>
              {team?.name || 'Команда'}
            </h2>
            {targetRole && (
              <p className="info-modal__subtitle">
                Роль: {specializationLabel(targetRole)}
              </p>
            )}
          </div>
          <button
            className="info-modal__close"
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
            disabled={submitting}
          >
            ×
          </button>
        </header>

        <form className="info-modal__body" onSubmit={handleSubmit}>
          <p className="info-modal__hint">
            Капитан увидит сообщение вместе с откликом. Поле можно оставить пустым.
          </p>

          <label className="apply-modal__field" htmlFor={messageId}>
            <span className="apply-modal__label">Сообщение к отклику (необязательно)</span>
            <textarea
              className="apply-modal__textarea"
              id={messageId}
              placeholder="Например: привет! Готов присоединиться к команде и помочь с фронтендом"
              value={message}
              onChange={(changeEvent) => setMessage(changeEvent.target.value)}
              maxLength={1000}
              rows={4}
              disabled={submitting}
            />
            <span className="apply-modal__counter">{message.length} / 1000</span>
          </label>

          {error && (
            <p className="info-modal__error" role="alert">
              {error}
            </p>
          )}

          <div className="info-modal__actions">
            <button
              className="info-modal__cancel"
              type="button"
              onClick={onClose}
              disabled={submitting}
            >
              Отмена
            </button>
            <button className="info-modal__submit" type="submit" disabled={submitting}>
              {submitting ? 'Отправляем…' : 'Отправить отклик'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}

export default ApplyTeamModal
