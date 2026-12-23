import { useState } from 'react'
import { errorMessage } from '../../api/client.js'
import {
  captainApproveRequest,
  rejectRequest,
  userConfirmRequest,
} from '../../api/teams.js'
import { formatDateTime } from '../../lib/dates.js'
import {
  REQUEST_STATUS_LABELS,
  REQUEST_TYPE_LABELS,
  specializationLabel,
} from '../../lib/labels.js'

function personName(profile) {
  if (!profile) return 'Участник'
  return profile.nickname || profile.full_name || 'Участник'
}

function RequestMeta({ request }) {
  const parts = []
  if (request.target_role) parts.push(`Роль: ${specializationLabel(request.target_role)}`)
  if (request.user?.specializations?.length) {
    parts.push(
      `Специализации: ${request.user.specializations.map(specializationLabel).join(', ')}`,
    )
  }
  if (request.created_at) parts.push(formatDateTime(request.created_at))

  if (parts.length === 0) return null

  return <p className="request-card__meta">{parts.join(' · ')}</p>
}

function RequestsPanel({
  requests,
  loading,
  error,
  user,
  myTeam,
  onRefresh,
  onOpenTeam,
  onOpenUser,
}) {
  const [busyId, setBusyId] = useState(null)
  const [actionErrors, setActionErrors] = useState({})

  const myId = user?.id
  const isCaptain = Boolean(myTeam?.is_user_captain)

  const renderTeamTitle = (request) => {
    const title = request.team_name || 'Команда'
    if (!request.team_id || !onOpenTeam) return title
    return (
      <button
        className="request-card__title-button"
        type="button"
        onClick={() => onOpenTeam(request.team_id)}
      >
        {title}
      </button>
    )
  }

  const renderPerson = (profile, userId) => {
    const name = personName(profile)
    if (!userId || !onOpenUser) return name
    return (
      <button
        className="request-card__person-button"
        type="button"
        onClick={() => onOpenUser(userId, profile)}
      >
        {name}
      </button>
    )
  }

  const active = (requests ?? []).filter((request) =>
    ['pending_captain', 'pending_user'].includes(request.status),
  )
  const history = (requests ?? []).filter((request) =>
    ['accepted', 'rejected', 'cancelled'].includes(request.status),
  )

  const incomingApplications = active.filter(
    (request) =>
      isCaptain &&
      myTeam &&
      request.team_id === myTeam.id &&
      request.user_id !== myId &&
      request.request_type === 'application' &&
      request.status === 'pending_captain',
  )

  const offersToMe = active.filter(
    (request) => request.user_id === myId && request.status === 'pending_user',
  )

  const myPendingApplications = active.filter(
    (request) =>
      request.user_id === myId &&
      request.request_type === 'application' &&
      request.status === 'pending_captain',
  )

  const sentOffers = active.filter(
    (request) =>
      isCaptain &&
      myTeam &&
      request.team_id === myTeam.id &&
      request.user_id !== myId &&
      request.status === 'pending_user',
  )

  const runAction = async (requestId, action, failureText) => {
    if (busyId) return
    setBusyId(requestId)
    setActionErrors((current) => {
      if (!current[requestId]) return current
      const next = { ...current }
      delete next[requestId]
      return next
    })

    try {
      await action(requestId)
      onRefresh()
    } catch (actionError) {
      setActionErrors((current) => ({
        ...current,
        [requestId]: errorMessage(actionError, failureText),
      }))
    } finally {
      setBusyId(null)
    }
  }

  const renderCard = (request, body, actions) => (
    <li className="request-card" key={request.id}>
      <div className="request-card__head">
        <div>
          <p className="request-card__title">{renderTeamTitle(request)}</p>
          <p className="request-card__type">
            {REQUEST_TYPE_LABELS[request.request_type] ?? request.request_type}
            {' · '}
            {REQUEST_STATUS_LABELS[request.status] ?? request.status}
          </p>
        </div>
      </div>
      {body}
      {request.message && <p className="request-card__message">«{request.message}»</p>}
      {actions && actions.length > 0 && (
        <div className="request-card__actions">
          {actions.map((action) => (
            <button
              className={`request-card__button${action.variant ? ` request-card__button--${action.variant}` : ''}`}
              key={action.label}
              type="button"
              disabled={busyId === request.id}
              onClick={() => runAction(request.id, action.run, action.failure)}
            >
              {busyId === request.id ? 'Подождите…' : action.label}
            </button>
          ))}
        </div>
      )}
      {actionErrors[request.id] && (
        <p className="request-card__error" role="alert">
          {actionErrors[request.id]}
        </p>
      )}
    </li>
  )

  const hasActive =
    incomingApplications.length +
      offersToMe.length +
      myPendingApplications.length +
      sentOffers.length >
    0

  return (
    <section className="teams-panel requests-panel" aria-labelledby="requests-panel-title">
      <div className="teams-panel__head">
        <h3 className="teams-panel__title" id="requests-panel-title">
          Заявки и приглашения
        </h3>
      </div>

      {loading && <p className="teams-panel__muted">Загружаем заявки…</p>}
      {error && (
        <p className="teams-panel__error" role="alert">
          {error}
        </p>
      )}

      {!loading && !error && !hasActive && history.length === 0 && (
        <p className="teams-panel__muted">Заявок и приглашений пока нет.</p>
      )}

      {!error && hasActive && (
        <div className="requests-panel__groups">
          {incomingApplications.length > 0 && (
            <div className="requests-panel__group">
              <h4 className="requests-panel__subtitle">Отклики в мою команду</h4>
              <ul className="requests-panel__list">
                {incomingApplications.map((request) =>
                  renderCard(
                    request,
                    <>
                      <p className="request-card__person">
                        Кандидат: {renderPerson(request.user, request.user_id)}
                      </p>
                      <RequestMeta request={request} />
                    </>,
                    [
                      {
                        label: 'Одобрить',
                        variant: 'primary',
                        run: captainApproveRequest,
                        failure: 'Не удалось одобрить заявку',
                      },
                      {
                        label: 'Отклонить',
                        variant: 'danger',
                        run: rejectRequest,
                        failure: 'Не удалось отклонить заявку',
                      },
                    ],
                  ),
                )}
              </ul>
            </div>
          )}

          {offersToMe.length > 0 && (
            <div className="requests-panel__group">
              <h4 className="requests-panel__subtitle">Вам предлагают вступить</h4>
              <ul className="requests-panel__list">
                {offersToMe.map((request) =>
                  renderCard(
                    request,
                    <>
                      <p className="request-card__person">
                        {request.request_type === 'invite'
                          ? 'Приглашение от команды'
                          : 'Капитан одобрил ваш отклик'}
                      </p>
                      <RequestMeta request={request} />
                    </>,
                    [
                      {
                        label: 'Подтвердить вступление',
                        variant: 'primary',
                        run: userConfirmRequest,
                        failure: 'Не удалось подтвердить вступление',
                      },
                      {
                        label: 'Отклонить',
                        variant: 'danger',
                        run: rejectRequest,
                        failure: 'Не удалось отклонить предложение',
                      },
                    ],
                  ),
                )}
              </ul>
            </div>
          )}

          {myPendingApplications.length > 0 && (
            <div className="requests-panel__group">
              <h4 className="requests-panel__subtitle">Мои отклики</h4>
              <ul className="requests-panel__list">
                {myPendingApplications.map((request) =>
                  renderCard(
                    request,
                    <p className="request-card__person">Ожидает решения капитана команды.</p>,
                    [
                      {
                        label: 'Отозвать',
                        variant: 'danger',
                        run: rejectRequest,
                        failure: 'Не удалось отозвать заявку',
                      },
                    ],
                  ),
                )}
              </ul>
            </div>
          )}

          {sentOffers.length > 0 && (
            <div className="requests-panel__group">
              <h4 className="requests-panel__subtitle">Отправленные приглашения</h4>
              <ul className="requests-panel__list">
                {sentOffers.map((request) =>
                  renderCard(
                    request,
                    <>
                      <p className="request-card__person">
                        Кому: {renderPerson(request.user, request.user_id)}
                      </p>
                      <RequestMeta request={request} />
                    </>,
                    [
                      {
                        label: 'Отозвать',
                        variant: 'danger',
                        run: rejectRequest,
                        failure: 'Не удалось отозвать приглашение',
                      },
                    ],
                  ),
                )}
              </ul>
            </div>
          )}
        </div>
      )}

      {history.length > 0 && (
        <details className="requests-panel__history">
          <summary className="requests-panel__summary">
            История заявок ({history.length})
          </summary>
          <ul className="requests-panel__list requests-panel__list--history">
            {history.map((request) => (
              <li className="request-card request-card--history" key={request.id}>
                <p className="request-card__title">{renderTeamTitle(request)}</p>
                <p className="request-card__meta">
                  {REQUEST_TYPE_LABELS[request.request_type] ?? request.request_type}
                  {' · '}
                  {REQUEST_STATUS_LABELS[request.status] ?? request.status}
                  {request.user_id !== myId && (
                    <>
                      {' · '}
                      {renderPerson(request.user, request.user_id)}
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  )
}

export default RequestsPanel
