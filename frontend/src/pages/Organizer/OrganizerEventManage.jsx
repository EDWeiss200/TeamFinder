import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { getEvent } from '../../api/events.js'
import {
  broadcastEvent,
  downloadEventExcel,
  forceAssign,
  listEventParticipants,
  listEventSubmissions,
  runAutoMatch,
  updateEvent,
} from '../../api/organizer.js'
import { listTeams } from '../../api/teams.js'
import { useAuth } from '../../auth/useAuth.js'
import { formatDateRange, formatDateTime } from '../../lib/dates.js'
import {
  FORMAT_LABELS,
  STATUS_LABELS,
  specializationLabel,
  specializationRoleLabel,
} from '../../lib/labels.js'
import OrganizerLayout from './OrganizerLayout.jsx'

const TABS = [
  { id: 'overview', label: 'Обзор' },
  { id: 'participants', label: 'Участники' },
  { id: 'teams', label: 'Команды' },
  { id: 'submissions', label: 'Сабмиты' },
  { id: 'broadcast', label: 'Рассылка' },
  { id: 'settings', label: 'Настройки' },
]

const STATUS_ORDER = ['draft', 'registration', 'team_lock', 'submission', 'finished']

const AUDIENCES = [
  { value: 'all', title: 'Всем участникам', hint: 'Все зарегистрированные на хакатон' },
  { value: 'captains_only', title: 'Только капитанам', hint: 'Лидеры сформированных команд' },
  { value: 'solos_only', title: 'Только одиночкам', hint: 'Участники без команды' },
]

function pad(value) {
  return String(value).padStart(2, '0')
}

function toLocalInput(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function toIso(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

function personName(profile, fallback = 'Участник') {
  if (!profile) return fallback
  return profile.full_name || profile.nickname || fallback
}

const DIRECTORY_PAGE_SIZE = 100
const DIRECTORY_MAX_ITEMS = 2000

/**
 * Выгрузить все страницы пагинированного списка (участники, команды).
 * Ограничение защищает от бесконечного цикла при неожиданном ответе API.
 */
async function fetchAllPages(fetcher, { maxItems = DIRECTORY_MAX_ITEMS, signal } = {}) {
  const first = await fetcher({ page: 1, size: DIRECTORY_PAGE_SIZE, signal })
  const items = Array.isArray(first?.items) ? [...first.items] : []
  const total = typeof first?.total === 'number' ? first.total : items.length
  const reportedPages =
    typeof first?.pages === 'number' ? first.pages : Math.ceil(total / DIRECTORY_PAGE_SIZE)
  const lastPage = Math.min(
    reportedPages || 1,
    Math.max(1, Math.ceil(maxItems / DIRECTORY_PAGE_SIZE)),
  )

  for (let page = 2; page <= lastPage; page += 1) {
    if (signal?.aborted) break
    const next = await fetcher({ page, size: DIRECTORY_PAGE_SIZE, signal })
    if (Array.isArray(next?.items)) items.push(...next.items)
  }

  return { items, total }
}

function TeamCard({ team, minTeamSize }) {
  const members = team.members ?? []
  const membersCount = team.members_count ?? members.length
  const incomplete = membersCount < (minTeamSize ?? 1)
  const neededRoles = team.needed_roles ?? []

  return (
    <li className="organizer-team-card">
      <div className="organizer-team-card__head">
        <h3 className="organizer-team-card__name">{team.name}</h3>
        <div className="organizer-team-card__roles">
          <span className="organizer-chip">
            {membersCount}/{team.max_members} чел.
          </span>
          {incomplete && <span className="organizer-chip organizer-chip--warn">Не укомплектована</span>}
          {team.allow_auto_match ? (
            <span className="organizer-chip organizer-chip--ok">Автоматчинг вкл.</span>
          ) : (
            <span className="organizer-chip organizer-chip--muted">Автоматчинг выкл.</span>
          )}
        </div>
      </div>

      {team.description && <p className="organizer-team-card__desc">{team.description}</p>}

      {members.length > 0 ? (
        <ul className="organizer-team-card__members">
          {members.map((member) => (
            <li className="organizer-team-card__member" key={member.user_id}>
              <span>
                {personName(member, 'Участник')}
                {member.is_captain ? ' · капитан' : ''}
              </span>
              <span className="organizer-chip organizer-chip--muted">
                {specializationLabel(member.specializations?.[0])}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="organizer-section-text">В команде пока нет участников.</p>
      )}

      {neededRoles.length > 0 && (
        <div>
          <p className="organizer-team-card__desc" style={{ marginBottom: 6 }}>
            Ищут в команду:
          </p>
          <div className="organizer-team-card__roles">
            {neededRoles.map((role) => (
              <span className="organizer-chip" key={role}>
                {specializationRoleLabel(role)}
              </span>
            ))}
          </div>
        </div>
      )}
    </li>
  )
}

function ParticipantRow({ participant, teams, eventStatus, busyKey, onAssign }) {
  const user = participant.user ?? {}
  const currentTarget = participant.team_id ?? ''
  const [targetTeamId, setTargetTeamId] = useState(currentTarget)
  const [localError, setLocalError] = useState('')

  useEffect(() => {
    setTargetTeamId(currentTarget)
    setLocalError('')
  }, [currentTarget])

  const avatar = mediaUrl(user.avatar_url)
  const displayName = personName(user)
  const initial = displayName.trim().charAt(0).toUpperCase() || 'У'
  const skills = user.skills ?? []
  const specs = user.specializations ?? []
  const isFinished = eventStatus === 'finished'
  const busy = busyKey === `assign-${participant.user_id}`

  const handleMove = async () => {
    setLocalError('')
    if ((targetTeamId || '') === (currentTarget || '')) {
      setLocalError('Участник уже находится в выбранной команде')
      return
    }
    await onAssign(participant, targetTeamId || null)
  }

  return (
    <li className="organizer-person">
      <div className="organizer-person__info">
        <span className="organizer-person__avatar" aria-hidden="true">
          {avatar ? <img src={avatar} alt="" /> : initial}
        </span>
        <div>
          <p className="organizer-person__name">
            {displayName}
            {user.nickname ? ` (@${user.nickname})` : ''}
          </p>
          <div className="organizer-person__meta">
            {participant.team_name ? (
              <span className="organizer-chip">Команда: {participant.team_name}</span>
            ) : (
              <span className="organizer-chip organizer-chip--warn">Одиночка</span>
            )}
            <span>Регистрация: {formatDateTime(participant.registered_at)}</span>
            {user.telegram_username && <span>tg: @{user.telegram_username}</span>}
            {user.university && <span>{user.university}</span>}
          </div>
          {(specs.length > 0 || skills.length > 0) && (
            <div className="organizer-person__tags">
              {specs.map((spec) => (
                <span className="organizer-chip" key={`spec-${spec}`}>
                  {specializationRoleLabel(spec)}
                </span>
              ))}
              {skills.slice(0, 5).map((skill) => (
                <span className="organizer-chip organizer-chip--muted" key={`skill-${skill}`}>
                  {skill}
                </span>
              ))}
              {skills.length > 5 && (
                <span className="organizer-chip organizer-chip--muted">+{skills.length - 5}</span>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="organizer-person__assign">
        <select
          className="organizer-select"
          aria-label={`Команда для ${displayName}`}
          value={targetTeamId}
          onChange={(changeEvent) => setTargetTeamId(changeEvent.target.value)}
          disabled={isFinished || busy}
        >
          <option value="">Без команды (одиночка)</option>
          {teams.map((team) => (
            <option value={team.id} key={team.id}>
              {team.name} ({team.members_count ?? team.members?.length ?? 0}/{team.max_members})
            </option>
          ))}
        </select>
        <button
          className="organizer-btn organizer-btn--primary organizer-btn--sm"
          type="button"
          onClick={handleMove}
          disabled={isFinished || busy || (targetTeamId || '') === (currentTarget || '')}
        >
          {busy ? 'Перемещаем…' : 'Переместить'}
        </button>
        {isFinished && (
          <p className="organizer-section-text" style={{ flexBasis: '100%' }}>
            Составы завершённого мероприятия изменить нельзя.
          </p>
        )}
        {localError && (
          <p className="organizer-section-text" role="alert" style={{ flexBasis: '100%', color: '#b3261e' }}>
            {localError}
          </p>
        )}
      </div>
    </li>
  )
}

function SubmissionCard({ submission }) {
  const members = submission.members ?? []
  const captainName =
    submission.captain?.full_name ||
    members.find((member) => member.is_captain)?.full_name ||
    '—'
  const links = [
    { url: submission.github_url, label: 'GitHub-репозиторий' },
    { url: submission.presentation_url, label: 'Презентация' },
    { url: submission.demo_url, label: 'Демо' },
  ].filter((item) => Boolean(item.url))

  return (
    <li className="organizer-submission">
      <div className="organizer-submission__head">
        <div>
          <p className="organizer-submission__title">
            {submission.team_name || 'Команда без названия'}
          </p>
          <p className="organizer-section-text">
            Капитан: {captainName} · Сдано: {formatDateTime(submission.submitted_at)}
          </p>
        </div>
        <span className="organizer-chip organizer-chip--ok">Проект сдан</span>
      </div>

      {members.length > 0 && (
        <p className="organizer-section-text">
          Состав: {members.map((member) => personName(member)).join(', ')}
        </p>
      )}

      <div className="organizer-submission__links">
        {links.map((link) => (
          <a
            className="organizer-submission__link"
            href={link.url}
            target="_blank"
            rel="noreferrer"
            key={link.label}
          >
            {link.label}
          </a>
        ))}
      </div>

      {submission.comment && (
        <p className="organizer-submission__comment">{submission.comment}</p>
      )}
    </li>
  )
}

function EventSettingsForm({ event, saving, onSave }) {
  const [title, setTitle] = useState(event.title ?? '')
  const [organizerName, setOrganizerName] = useState(event.organizer_name ?? '')
  const [shortDescription, setShortDescription] = useState(event.short_description ?? '')
  const [descriptionMd, setDescriptionMd] = useState(event.description_md ?? '')
  const [status, setStatus] = useState(event.status ?? 'registration')
  const [format, setFormat] = useState(event.format ?? 'online')
  const [minTeamSize, setMinTeamSize] = useState(String(event.min_team_size ?? 1))
  const [maxTeamSize, setMaxTeamSize] = useState(String(event.max_team_size ?? 5))
  const [tags, setTags] = useState((event.tags ?? []).join(', '))
  const [registrationStart, setRegistrationStart] = useState(toLocalInput(event.registration_start))
  const [registrationEnd, setRegistrationEnd] = useState(toLocalInput(event.registration_end))
  const [eventStart, setEventStart] = useState(toLocalInput(event.event_start))
  const [submissionDeadline, setSubmissionDeadline] = useState(
    toLocalInput(event.submission_deadline),
  )
  const [eventEnd, setEventEnd] = useState(toLocalInput(event.event_end))
  const [isPublic, setIsPublic] = useState(Boolean(event.is_public))
  const [isFeatured, setIsFeatured] = useState(Boolean(event.is_featured))
  const [error, setError] = useState('')

  useEffect(() => {
    setTitle(event.title ?? '')
    setOrganizerName(event.organizer_name ?? '')
    setShortDescription(event.short_description ?? '')
    setDescriptionMd(event.description_md ?? '')
    setStatus(event.status ?? 'registration')
    setFormat(event.format ?? 'online')
    setMinTeamSize(String(event.min_team_size ?? 1))
    setMaxTeamSize(String(event.max_team_size ?? 5))
    setTags((event.tags ?? []).join(', '))
    setRegistrationStart(toLocalInput(event.registration_start))
    setRegistrationEnd(toLocalInput(event.registration_end))
    setEventStart(toLocalInput(event.event_start))
    setSubmissionDeadline(toLocalInput(event.submission_deadline))
    setEventEnd(toLocalInput(event.event_end))
    setIsPublic(Boolean(event.is_public))
    setIsFeatured(Boolean(event.is_featured))
    setError('')
  }, [event])

  const handleSubmit = async (submitEvent) => {
    submitEvent.preventDefault()
    if (saving) return

    const trimmedTitle = title.trim()
    if (trimmedTitle.length < 2) {
      setError('Название мероприятия должно содержать минимум 2 символа')
      return
    }
    if (!shortDescription.trim()) {
      setError('Добавьте краткое описание')
      return
    }
    if (!descriptionMd.trim()) {
      setError('Добавьте полное описание мероприятия')
      return
    }

    const minSize = Number(minTeamSize)
    const maxSize = Number(maxTeamSize)
    if (!Number.isInteger(minSize) || !Number.isInteger(maxSize) || minSize < 1) {
      setError('Размер команды должен быть целым положительным числом')
      return
    }
    if (minSize > maxSize) {
      setError('Минимальный размер команды не может быть больше максимального')
      return
    }
    if (maxSize > 50) {
      setError('Максимальный размер команды — 50 человек')
      return
    }

    const dates = {
      registration_start: toIso(registrationStart),
      registration_end: toIso(registrationEnd),
      event_start: toIso(eventStart),
      submission_deadline: toIso(submissionDeadline),
      event_end: toIso(eventEnd),
    }
    if (Object.values(dates).some((value) => !value)) {
      setError('Заполните все даты мероприятия корректно')
      return
    }
    if (new Date(dates.registration_start) >= new Date(dates.registration_end)) {
      setError('Начало регистрации должно быть раньше её окончания')
      return
    }
    if (new Date(dates.event_start) >= new Date(dates.event_end)) {
      setError('Начало мероприятия должно быть раньше его окончания')
      return
    }

    setError('')
    await onSave({
      title: trimmedTitle,
      organizer_name: organizerName.trim() || event.organizer_name || 'Организатор',
      short_description: shortDescription.trim(),
      description_md: descriptionMd.trim(),
      status,
      format,
      tags: tags
        .split(',')
        .map((tag) => tag.trim())
        .filter(Boolean),
      min_team_size: minSize,
      max_team_size: maxSize,
      ...dates,
      is_public: isPublic,
      is_featured: isFeatured,
    })
  }

  return (
    <form className="organizer-card" onSubmit={handleSubmit}>
      <h2 className="organizer-section-title">Настройки мероприятия</h2>
      <p className="organizer-section-text" style={{ marginBottom: 16 }}>
        Изменения сразу обновляют публичную страницу события и доступны участникам.
      </p>

      <div className="organizer-form-grid">
        <label className="organizer-field organizer-field--wide">
          <span className="organizer-field__label">Название</span>
          <input
            className="organizer-input"
            type="text"
            value={title}
            maxLength={255}
            onChange={(changeEvent) => setTitle(changeEvent.target.value)}
            disabled={saving}
          />
        </label>

        <label className="organizer-field">
          <span className="organizer-field__label">Организатор</span>
          <input
            className="organizer-input"
            type="text"
            value={organizerName}
            maxLength={255}
            onChange={(changeEvent) => setOrganizerName(changeEvent.target.value)}
            disabled={saving}
          />
        </label>

        <label className="organizer-field">
          <span className="organizer-field__label">Статус</span>
          <select
            className="organizer-select"
            value={status}
            onChange={(changeEvent) => setStatus(changeEvent.target.value)}
            disabled={saving}
          >
            {STATUS_ORDER.map((value) => (
              <option value={value} key={value}>
                {STATUS_LABELS[value] ?? value}
              </option>
            ))}
          </select>
        </label>

        <label className="organizer-field">
          <span className="organizer-field__label">Формат</span>
          <select
            className="organizer-select"
            value={format}
            onChange={(changeEvent) => setFormat(changeEvent.target.value)}
            disabled={saving}
          >
            {Object.entries(FORMAT_LABELS).map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>

        <div className="organizer-field">
          <span className="organizer-field__label">Размер команды</span>
          <div style={{ display: 'flex', gap: 10 }}>
            <input
              className="organizer-input"
              type="number"
              min="1"
              max="50"
              aria-label="Минимальный размер команды"
              value={minTeamSize}
              onChange={(changeEvent) => setMinTeamSize(changeEvent.target.value)}
              disabled={saving}
            />
            <input
              className="organizer-input"
              type="number"
              min="1"
              max="50"
              aria-label="Максимальный размер команды"
              value={maxTeamSize}
              onChange={(changeEvent) => setMaxTeamSize(changeEvent.target.value)}
              disabled={saving}
            />
          </div>
          <span className="organizer-field__hint">От минимального до максимального</span>
        </div>

        <label className="organizer-field">
          <span className="organizer-field__label">Начало регистрации</span>
          <input
            className="organizer-input"
            type="datetime-local"
            value={registrationStart}
            onChange={(changeEvent) => setRegistrationStart(changeEvent.target.value)}
            disabled={saving}
          />
        </label>
        <label className="organizer-field">
          <span className="organizer-field__label">Конец регистрации</span>
          <input
            className="organizer-input"
            type="datetime-local"
            value={registrationEnd}
            onChange={(changeEvent) => setRegistrationEnd(changeEvent.target.value)}
            disabled={saving}
          />
        </label>
        <label className="organizer-field">
          <span className="organizer-field__label">Начало мероприятия</span>
          <input
            className="organizer-input"
            type="datetime-local"
            value={eventStart}
            onChange={(changeEvent) => setEventStart(changeEvent.target.value)}
            disabled={saving}
          />
        </label>
        <label className="organizer-field">
          <span className="organizer-field__label">Дедлайн сдачи проектов</span>
          <input
            className="organizer-input"
            type="datetime-local"
            value={submissionDeadline}
            onChange={(changeEvent) => setSubmissionDeadline(changeEvent.target.value)}
            disabled={saving}
          />
        </label>
        <label className="organizer-field">
          <span className="organizer-field__label">Конец мероприятия</span>
          <input
            className="organizer-input"
            type="datetime-local"
            value={eventEnd}
            onChange={(changeEvent) => setEventEnd(changeEvent.target.value)}
            disabled={saving}
          />
        </label>
        <label className="organizer-field">
          <span className="organizer-field__label">Теги (через запятую)</span>
          <input
            className="organizer-input"
            type="text"
            value={tags}
            onChange={(changeEvent) => setTags(changeEvent.target.value)}
            disabled={saving}
          />
        </label>

        <label className="organizer-field organizer-field--wide">
          <span className="organizer-field__label">Краткое описание</span>
          <textarea
            className="organizer-textarea"
            style={{ minHeight: 84 }}
            value={shortDescription}
            maxLength={500}
            onChange={(changeEvent) => setShortDescription(changeEvent.target.value)}
            disabled={saving}
          />
        </label>

        <label className="organizer-field organizer-field--wide">
          <span className="organizer-field__label">Полное описание (Markdown)</span>
          <textarea
            className="organizer-textarea"
            value={descriptionMd}
            onChange={(changeEvent) => setDescriptionMd(changeEvent.target.value)}
            disabled={saving}
          />
        </label>
      </div>

      <div className="organizer-switches" style={{ marginTop: 14 }}>
        <label className="organizer-switch">
          <input
            type="checkbox"
            checked={isPublic}
            onChange={(changeEvent) => setIsPublic(changeEvent.target.checked)}
            disabled={saving}
          />
          Показывать в каталоге
        </label>
        <label className="organizer-switch">
          <input
            type="checkbox"
            checked={isFeatured}
            onChange={(changeEvent) => setIsFeatured(changeEvent.target.checked)}
            disabled={saving}
          />
          Выводить в слайдере на главной
        </label>
      </div>

      {error && (
        <p className="organizer-alert organizer-alert--error" style={{ marginTop: 14 }} role="alert">
          {error}
        </p>
      )}

      <div className="organizer-form-actions">
        <button className="organizer-btn organizer-btn--primary" type="submit" disabled={saving}>
          {saving ? 'Сохраняем…' : 'Сохранить изменения'}
        </button>
      </div>
    </form>
  )
}

function OrganizerEventManage() {
  const { eventId } = useParams()
  const location = useLocation()
  const { user } = useAuth()
  const [event, setEvent] = useState(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [tab, setTab] = useState('overview')

  const [participants, setParticipants] = useState([])
  const [participantsTotal, setParticipantsTotal] = useState(0)
  const [teams, setTeams] = useState([])
  const [directoryLoading, setDirectoryLoading] = useState(true)
  const [directoryError, setDirectoryError] = useState('')

  const [subPage, setSubPage] = useState(1)
  const [submissions, setSubmissions] = useState(null)
  const [subTotal, setSubTotal] = useState(0)
  const [subPages, setSubPages] = useState(0)
  const [subLoading, setSubLoading] = useState(true)
  const [subError, setSubError] = useState('')
  const [subReloadKey, setSubReloadKey] = useState(0)

  const [busyKey, setBusyKey] = useState('')
  const [downloading, setDownloading] = useState(false)
  const [actionError, setActionError] = useState('')
  const [actionNotice, setActionNotice] = useState('')
  const [autoMatchResult, setAutoMatchResult] = useState(null)

  const [participantSearch, setParticipantSearch] = useState('')
  const [participantFilter, setParticipantFilter] = useState('all')

  const [audience, setAudience] = useState('all')
  const [broadcastText, setBroadcastText] = useState('')
  const [broadcastResult, setBroadcastResult] = useState(null)

  const createdNotice = location.state?.eventCreated
    ? `Мероприятие «${location.state.eventCreated}» создано. Настройте его и пригласите участников.`
    : ''

  const canManage = Boolean(
    event && user && (user.is_superuser || event.organizer_id === user.id),
  )

  useEffect(() => {
    setEvent(null)
    setLoading(true)
    setParticipants([])
    setParticipantsTotal(0)
    setTeams([])
    setSubmissions(null)
    setSubTotal(0)
    setSubPages(0)
    setDirectoryError('')
    setSubError('')
    setActionError('')
    setActionNotice('')
    setAutoMatchResult(null)
    setBroadcastResult(null)
    setBroadcastText('')
    setParticipantSearch('')
    setParticipantFilter('all')
    setSubPage(1)
  }, [eventId])

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setLoading(true)

    getEvent(eventId, { signal: controller.signal })
      .then((data) => {
        if (!alive) return
        setEvent(data)
        setLoadError('')
      })
      .catch((loadErrorValue) => {
        if (!alive || loadErrorValue?.name === 'AbortError') return
        setLoadError(errorMessage(loadErrorValue, 'Не удалось загрузить мероприятие'))
        setEvent(null)
      })
      .finally(() => {
        if (alive) setLoading(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [eventId, reloadKey])

  useEffect(() => {
    if (!canManage) return undefined

    const controller = new AbortController()
    let alive = true
    setDirectoryLoading(true)

    Promise.all([
      fetchAllPages(
        (params) => listEventParticipants(eventId, { ...params, signal: controller.signal }),
        { signal: controller.signal },
      ),
      fetchAllPages(
        (params) => listTeams(eventId, { ...params, signal: controller.signal }),
        { signal: controller.signal },
      ),
    ])
      .then(([participantsResult, teamsResult]) => {
        if (!alive) return
        setParticipants(participantsResult.items)
        setParticipantsTotal(
          participantsResult.total || participantsResult.items.length,
        )
        setTeams(teamsResult.items)
        setDirectoryError('')
      })
      .catch((loadErrorValue) => {
        if (!alive || loadErrorValue?.name === 'AbortError') return
        setDirectoryError(
          errorMessage(loadErrorValue, 'Не удалось загрузить участников и команды'),
        )
      })
      .finally(() => {
        if (alive) setDirectoryLoading(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [eventId, reloadKey, canManage])

  useEffect(() => {
    if (!canManage) return undefined

    const controller = new AbortController()
    let alive = true
    setSubLoading(true)

    listEventSubmissions(eventId, { page: subPage, size: 10, signal: controller.signal })
      .then((page) => {
        if (!alive) return
        const items = Array.isArray(page?.items) ? page.items : []
        setSubmissions(items)
        setSubTotal(typeof page?.total === 'number' ? page.total : items.length)
        setSubPages(typeof page?.pages === 'number' ? page.pages : 0)
        setSubError('')
      })
      .catch((loadErrorValue) => {
        if (!alive || loadErrorValue?.name === 'AbortError') return
        setSubError(errorMessage(loadErrorValue, 'Не удалось загрузить сабмиты'))
        setSubmissions([])
      })
      .finally(() => {
        if (alive) setSubLoading(false)
      })

    return () => {
      alive = false
      controller.abort()
    }
  }, [eventId, subPage, subReloadKey, canManage])

  const filteredParticipants = useMemo(() => {
    const query = participantSearch.trim().toLowerCase()
    return participants.filter((participant) => {
      if (participantFilter === 'solo' && participant.team_id) return false
      if (participantFilter === 'team' && !participant.team_id) return false
      if (!query) return true

      const user = participant.user ?? {}
      const haystack = [
        user.full_name,
        user.nickname,
        user.university,
        user.telegram_username,
        participant.team_name,
        ...(user.skills ?? []),
        ...(user.specializations ?? []).map((value) => specializationLabel(value)),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()

      return haystack.includes(query)
    })
  }, [participants, participantFilter, participantSearch])

  const refreshAll = () => {
    setActionError('')
    setReloadKey((key) => key + 1)
    setSubReloadKey((key) => key + 1)
  }

  const handleAutoMatch = async () => {
    if (busyKey) return
    setBusyKey('auto-match')
    setActionError('')
    setActionNotice('')

    try {
      const result = await runAutoMatch(eventId)
      setAutoMatchResult(result ?? null)
      setActionNotice('Умный матчинг выполнен — данные обновлены.')
      setReloadKey((key) => key + 1)
    } catch (matchError) {
      setActionError(errorMessage(matchError, 'Не удалось запустить умный матчинг'))
    } finally {
      setBusyKey('')
    }
  }

  const handleForceAssign = async (participant, targetTeamId) => {
    if (busyKey) return
    setBusyKey(`assign-${participant.user_id}`)
    setActionError('')
    setActionNotice('')

    try {
      await forceAssign(eventId, {
        userId: participant.user_id,
        teamId: targetTeamId,
      })
      const team = teams.find((item) => item.id === targetTeamId)
      setActionNotice(
        targetTeamId
          ? `Участник ${personName(participant.user)} перемещён в команду «${team?.name ?? 'Команда'}».`
          : `Участник ${personName(participant.user)} переведён в одиночки.`,
      )
      setReloadKey((key) => key + 1)
    } catch (assignError) {
      setActionError(errorMessage(assignError, 'Не удалось переместить участника'))
    } finally {
      setBusyKey('')
    }
  }

  const handleDownloadExcel = async () => {
    if (downloading) return
    setDownloading(true)
    setActionError('')
    setActionNotice('')

    try {
      const { blob, filename } = await downloadEventExcel(eventId)
      const url = URL.createObjectURL(blob)
      const link = document.createElement('a')
      link.href = url
      link.download = filename || 'event_report.xlsx'
      document.body.appendChild(link)
      link.click()
      link.remove()
      URL.revokeObjectURL(url)
      setActionNotice('Excel-отчет скачан.')
    } catch (downloadError) {
      setActionError(errorMessage(downloadError, 'Не удалось скачать Excel-отчет'))
    } finally {
      setDownloading(false)
    }
  }

  const handleBroadcast = async (submitEvent) => {
    submitEvent.preventDefault()
    if (busyKey) return

    const messageText = broadcastText.trim()
    if (!messageText) {
      setActionError('Введите текст рассылки')
      return
    }

    setBusyKey('broadcast')
    setActionError('')
    setActionNotice('')

    try {
      const result = await broadcastEvent(eventId, {
        audience,
        messageText,
      })
      const queued = typeof result?.queued_count === 'number' ? result.queued_count : 0
      setBroadcastResult({ queued, audience })
      setBroadcastText('')
      setActionNotice(
        queued > 0
          ? `Рассылка поставлена в очередь для ${queued} получателей.`
          : 'Нет получателей с привязанным Telegram для выбранной аудитории.',
      )
    } catch (broadcastError) {
      setActionError(errorMessage(broadcastError, 'Не удалось отправить рассылку'))
    } finally {
      setBusyKey('')
    }
  }

  const handleSaveSettings = async (payload) => {
    if (busyKey) return
    setBusyKey('settings')
    setActionError('')
    setActionNotice('')

    try {
      const updated = await updateEvent(eventId, payload)
      if (updated) {
        setEvent((current) => (current ? { ...current, ...updated } : updated))
      }
      setActionNotice('Настройки мероприятия сохранены.')
      setReloadKey((key) => key + 1)
    } catch (saveError) {
      setActionError(errorMessage(saveError, 'Не удалось сохранить настройки'))
    } finally {
      setBusyKey('')
    }
  }

  const handleStatusChange = async (nextStatus) => {
    if (!event || event.status === nextStatus || busyKey) return
    if (
      nextStatus === 'team_lock' &&
      !window.confirm(
        'При переходе в статус «Команды сформированы» все активные заявки и приглашения будут отменены. Продолжить?',
      )
    ) {
      return
    }

    setBusyKey(`status-${nextStatus}`)
    setActionError('')
    setActionNotice('')

    try {
      const updated = await updateEvent(eventId, { status: nextStatus })
      if (updated) {
        setEvent((current) => (current ? { ...current, ...updated } : updated))
      }
      setActionNotice(`Статус мероприятия изменён: ${STATUS_LABELS[nextStatus] ?? nextStatus}.`)
      setReloadKey((key) => key + 1)
    } catch (statusError) {
      setActionError(errorMessage(statusError, 'Не удалось изменить статус мероприятия'))
    } finally {
      setBusyKey('')
    }
  }

  const handleCopyInviteCode = async () => {
    if (!event?.invite_code) return
    try {
      await navigator.clipboard.writeText(event.invite_code)
      setActionNotice('Код приглашения скопирован.')
    } catch {
      setActionError('Не удалось скопировать код — выделите его вручную.')
    }
  }

  if (loading && !event) {
    return (
      <OrganizerLayout>
        <div className="organizer-card">
          <p className="organizer-section-text">Загрузка мероприятия…</p>
        </div>
      </OrganizerLayout>
    )
  }

  if (loadError && !event) {
    return (
      <OrganizerLayout>
        <div className="organizer-card">
          <h1 className="organizer-section-title">Не удалось загрузить мероприятие</h1>
          <p className="organizer-section-text">{loadError}</p>
          <div className="organizer-form-actions">
            <button className="organizer-btn organizer-btn--primary" type="button" onClick={refreshAll}>
              Повторить
            </button>
            <Link className="organizer-btn organizer-btn--ghost" to="/organizer">
              К моим хакатонам
            </Link>
          </div>
        </div>
      </OrganizerLayout>
    )
  }

  if (!event) {
    return (
      <OrganizerLayout>
        <div className="organizer-card">
          <h1 className="organizer-section-title">Мероприятие не найдено</h1>
          <p className="organizer-section-text">
            Возможно, оно удалено или у вас нет прав на управление им.
          </p>
          <div className="organizer-form-actions">
            <Link className="organizer-btn organizer-btn--primary" to="/organizer">
              К моим хакатонам
            </Link>
          </div>
        </div>
      </OrganizerLayout>
    )
  }

  if (!canManage) {
    return (
      <OrganizerLayout>
        <div className="organizer-denied-card">
          <span className="organizer-denied-card__role">Чужое мероприятие</span>
          <h1 className="organizer-denied-card__title">Нет доступа к управлению</h1>
          <p className="organizer-denied-card__text">
            Мероприятие «{event.title}» принадлежит другому организатору. Вы можете открыть
            его публичную страницу, но управлять участниками, командами и настройками
            могут только владелец события и администратор.
          </p>
          <div className="organizer-denied-card__actions">
            <Link className="organizer-btn organizer-btn--primary" to="/organizer">
              К моим хакатонам
            </Link>
            <Link className="organizer-btn organizer-btn--ghost" to={`/event/${event.id}`}>
              Публичная страница
            </Link>
          </div>
        </div>
      </OrganizerLayout>
    )
  }

  const minTeamSize = event.min_team_size ?? 1
  const solosCount = participants.filter((participant) => !participant.team_id).length
  const incompleteTeams = teams.filter((team) => {
    const count = team.members_count ?? team.members?.length ?? 0
    return count < minTeamSize
  }).length
  const statusLabel = STATUS_LABELS[event.status] ?? event.status
  const isFinished = event.status === 'finished'
  const canAutoMatch = event.status === 'registration' || event.status === 'team_lock'

  return (
    <OrganizerLayout>
      <div className="organizer-event-head">
        <div>
          <Link className="organizer-event-head__back" to="/organizer">
            ← Все хакатоны
          </Link>
          <div className="organizer-event-head__title-row">
            <h1 className="organizer-event-head__title">{event.title}</h1>
            <span className={`organizer-status organizer-status--${event.status || 'draft'}`}>
              {statusLabel}
            </span>
          </div>
          <p className="organizer-event-head__subtitle">
            {FORMAT_LABELS[event.format] ?? event.format} ·{' '}
            {formatDateRange(event.event_start, event.event_end)} · команда {event.min_team_size}–
            {event.max_team_size} чел.
          </p>
        </div>
        <div className="organizer-event-head__actions">
          <Link
            className="organizer-btn organizer-btn--ghost organizer-btn--sm"
            to={`/event/${event.id}`}
          >
            Страница события
          </Link>
          <button
            className="organizer-btn organizer-btn--ghost organizer-btn--sm"
            type="button"
            onClick={refreshAll}
          >
            Обновить
          </button>
          <button
            className="organizer-btn organizer-btn--primary organizer-btn--sm"
            type="button"
            onClick={handleDownloadExcel}
            disabled={downloading}
          >
            {downloading ? 'Готовим файл…' : 'Скачать Excel'}
          </button>
        </div>
      </div>

      {createdNotice && (
        <div className="organizer-alert organizer-alert--info" role="status">
          {createdNotice}
        </div>
      )}
      {actionError && (
        <div className="organizer-alert organizer-alert--error" role="alert">
          {actionError}
        </div>
      )}
      {actionNotice && (
        <div className="organizer-alert organizer-alert--success" role="status">
          {actionNotice}
        </div>
      )}

      <div className="organizer-tabs" role="tablist" aria-label="Разделы мероприятия">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={`organizer-tab${tab === item.id ? ' is-active' : ''}`}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
          >
            {item.id === 'participants'
              ? `${item.label} (${participantsTotal})`
              : item.id === 'teams'
                ? `${item.label} (${teams.length})`
                : item.id === 'submissions'
                  ? `${item.label} (${subTotal})`
                  : item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <>
          <div className="organizer-grid organizer-grid--stats">
            <div className="organizer-stat">
              <p className="organizer-stat__value">{participantsTotal}</p>
              <p className="organizer-stat__label">Участников</p>
            </div>
            <div className="organizer-stat">
              <p className="organizer-stat__value">{teams.length}</p>
              <p className="organizer-stat__label">Команд</p>
            </div>
            <div className="organizer-stat">
              <p className="organizer-stat__value">{solosCount}</p>
              <p className="organizer-stat__label">Одиночек</p>
            </div>
            <div className="organizer-stat">
              <p className="organizer-stat__value">{subTotal}</p>
              <p className="organizer-stat__label">Сданных проектов</p>
            </div>
          </div>

          {!directoryLoading && incompleteTeams > 0 && (
            <div className="organizer-alert organizer-alert--info" role="status">
              Неукомплектованных команд: {incompleteTeams}. Их можно дополнить вручную во
              вкладке «Участники» или запустить умный матчинг.
            </div>
          )}

          <div className="organizer-grid">
            <section className="organizer-card">
              <h2 className="organizer-section-title">Состояние мероприятия</h2>
              <dl className="organizer-kv">
                <div className="organizer-kv__item">
                  <dt className="organizer-kv__label">Регистрация</dt>
                  <dd className="organizer-kv__value">
                    {formatDateRange(event.registration_start, event.registration_end)}
                  </dd>
                </div>
                <div className="organizer-kv__item">
                  <dt className="organizer-kv__label">Мероприятие</dt>
                  <dd className="organizer-kv__value">
                    {formatDateRange(event.event_start, event.event_end)}
                  </dd>
                </div>
                <div className="organizer-kv__item">
                  <dt className="organizer-kv__label">Дедлайн сдачи проектов</dt>
                  <dd className="organizer-kv__value">{formatDateTime(event.submission_deadline)}</dd>
                </div>
                <div className="organizer-kv__item">
                  <dt className="organizer-kv__label">Код приглашения</dt>
                  <dd className="organizer-kv__value">
                    <span className="organizer-copy-row">
                      <code>{event.invite_code}</code>
                      <button
                        className="organizer-btn organizer-btn--ghost organizer-btn--sm"
                        type="button"
                        onClick={handleCopyInviteCode}
                      >
                        Копировать
                      </button>
                    </span>
                  </dd>
                </div>
              </dl>

              <p className="organizer-field__label" style={{ marginTop: 16 }}>
                Статус мероприятия
              </p>
              <div className="organizer-status-flow">
                {STATUS_ORDER.map((statusValue) => (
                  <button
                    key={statusValue}
                    className={`organizer-status-step${event.status === statusValue ? ' is-current' : ''}`}
                    type="button"
                    onClick={() => handleStatusChange(statusValue)}
                    disabled={
                      Boolean(busyKey) ||
                      event.status === statusValue ||
                      statusValue === 'draft'
                    }
                    title={statusValue === 'draft' ? 'Черновик задаётся при создании' : undefined}
                  >
                    {STATUS_LABELS[statusValue] ?? statusValue}
                  </button>
                ))}
              </div>
              {isFinished && (
                <p className="organizer-note" style={{ marginTop: 12 }}>
                  Мероприятие завершено: менять составы команд через God Mode нельзя, но
                  можно просматривать участников, сабмиты и скачивать отчет.
                </p>
              )}
            </section>

            <section className="organizer-card">
              <h2 className="organizer-section-title">Умный матчинг команд</h2>
              <p className="organizer-section-text">
                Алгоритм распределит одиночек по командам с учётом ролей, навыков и
                свободных мест. Неделимый остаток можно разобрать вручную.
              </p>
              <div className="organizer-form-actions">
                <button
                  className="organizer-btn organizer-btn--lime"
                  type="button"
                  onClick={handleAutoMatch}
                  disabled={Boolean(busyKey) || !canAutoMatch}
                >
                  {busyKey === 'auto-match' ? 'Собираем команды…' : 'Собрать команды'}
                </button>
              </div>
              {!canAutoMatch && (
                <p className="organizer-field__hint" style={{ marginTop: 10 }}>
                  Автоматическое распределение доступно только в статусах «Регистрация» и
                  «Команды сформированы». Текущий статус: {statusLabel}.
                </p>
              )}
              {autoMatchResult && (
                <div className="organizer-grid" style={{ marginTop: 14 }}>
                  <div className="organizer-kv__item">
                    <p className="organizer-kv__label">Распределено в команды</p>
                    <p className="organizer-kv__value">
                      {autoMatchResult.distributed_to_existing ?? 0}
                    </p>
                  </div>
                  <div className="organizer-kv__item">
                    <p className="organizer-kv__label">Создано новых команд</p>
                    <p className="organizer-kv__value">{autoMatchResult.new_teams_created ?? 0}</p>
                  </div>
                  <div className="organizer-kv__item">
                    <p className="organizer-kv__label">Осталось одиночек</p>
                    <p className="organizer-kv__value">
                      {autoMatchResult.unmatched_solos_count ?? 0}
                    </p>
                  </div>
                </div>
              )}
            </section>

            <section className="organizer-card">
              <h2 className="organizer-section-title">Рассылка участникам</h2>
              <p className="organizer-section-text">
                Отправьте объявление всем участникам, только капитанам или одиночкам через
                Telegram-бота.
              </p>
              <div className="organizer-form-actions">
                <button
                  className="organizer-btn organizer-btn--ghost"
                  type="button"
                  onClick={() => setTab('broadcast')}
                >
                  Перейти к рассылке
                </button>
              </div>
            </section>

            <section className="organizer-card">
              <h2 className="organizer-section-title">Отчеты и проекты</h2>
              <p className="organizer-section-text">
                Скачайте Excel-таблицу со списками команд участников и контактами либо
                откройте сданные проекты для оценки.
              </p>
              <div className="organizer-form-actions">
                <button
                  className="organizer-btn organizer-btn--primary"
                  type="button"
                  onClick={handleDownloadExcel}
                  disabled={downloading}
                >
                  {downloading ? 'Готовим файл…' : 'Скачать Excel'}
                </button>
                <button
                  className="organizer-btn organizer-btn--ghost"
                  type="button"
                  onClick={() => setTab('submissions')}
                >
                  Сданные проекты ({subTotal})
                </button>
              </div>
            </section>
          </div>
        </>
      )}

      {tab === 'participants' && (
        <>
          <div className="organizer-toolbar">
            <input
              className="organizer-input"
              type="search"
              placeholder="Поиск по имени, команде, навыкам…"
              aria-label="Поиск участников"
              value={participantSearch}
              onChange={(changeEvent) => setParticipantSearch(changeEvent.target.value)}
            />
            <select
              className="organizer-select"
              aria-label="Фильтр участников"
              value={participantFilter}
              onChange={(changeEvent) => setParticipantFilter(changeEvent.target.value)}
            >
              <option value="all">Все участники</option>
              <option value="team">В командах</option>
              <option value="solo">Одиночки</option>
            </select>
            <button
              className="organizer-btn organizer-btn--ghost organizer-btn--sm"
              type="button"
              onClick={refreshAll}
            >
              Обновить
            </button>
            <span className="organizer-chip organizer-chip--muted">
              Показано: {filteredParticipants.length} из {participantsTotal}
            </span>
          </div>

          {directoryError && (
            <div className="organizer-alert organizer-alert--error" role="alert">
              {directoryError}
            </div>
          )}

          {directoryLoading ? (
            <div className="organizer-card">
              <p className="organizer-section-text">Загружаем участников…</p>
            </div>
          ) : filteredParticipants.length === 0 ? (
            <div className="organizer-empty">
              <p className="organizer-empty__title">Участники не найдены</p>
              <p className="organizer-empty__text">
                {participantsTotal === 0
                  ? 'На мероприятие ещё никто не зарегистрировался. Поделитесь ссылкой или кодом приглашения.'
                  : 'Попробуйте изменить поисковый запрос или фильтр.'}
              </p>
            </div>
          ) : (
            <ul className="organizer-list">
              {filteredParticipants.map((participant) => (
                <ParticipantRow
                  key={participant.id}
                  participant={participant}
                  teams={teams}
                  eventStatus={event.status}
                  busyKey={busyKey}
                  onAssign={handleForceAssign}
                />
              ))}
            </ul>
          )}
        </>
      )}

      {tab === 'teams' && (
        <>
          <div className="organizer-toolbar">
            <button
              className="organizer-btn organizer-btn--lime"
              type="button"
              onClick={handleAutoMatch}
              disabled={Boolean(busyKey) || !canAutoMatch}
              title={
                canAutoMatch
                  ? undefined
                  : 'Доступно только в статусах «Регистрация» и «Команды сформированы»'
              }
            >
              {busyKey === 'auto-match' ? 'Собираем команды…' : 'Собрать команды'}
            </button>
            <button
              className="organizer-btn organizer-btn--ghost organizer-btn--sm"
              type="button"
              onClick={refreshAll}
            >
              Обновить
            </button>
            <span className="organizer-chip organizer-chip--muted">
              Команд: {teams.length}
            </span>
            {incompleteTeams > 0 && (
              <span className="organizer-chip organizer-chip--warn">
                Неукомплектованных: {incompleteTeams}
              </span>
            )}
          </div>

          {autoMatchResult && (
            <div className="organizer-alert organizer-alert--success" role="status">
              Матчинг: распределено в команды — {autoMatchResult.distributed_to_existing ?? 0},
              создано новых команд — {autoMatchResult.new_teams_created ?? 0}, осталось
              одиночек — {autoMatchResult.unmatched_solos_count ?? 0}.
            </div>
          )}

          {directoryError && (
            <div className="organizer-alert organizer-alert--error" role="alert">
              {directoryError}
            </div>
          )}

          {directoryLoading ? (
            <div className="organizer-card">
              <p className="organizer-section-text">Загружаем команды…</p>
            </div>
          ) : teams.length === 0 ? (
            <div className="organizer-empty">
              <p className="organizer-empty__title">Команд пока нет</p>
              <p className="organizer-empty__text">
                Участники ещё не объединились. Запустите умный матчинг, чтобы автоматически
                собрать команды из одиночек.
              </p>
              <div className="organizer-empty__actions">
                <button
                  className="organizer-btn organizer-btn--primary"
                  type="button"
                  onClick={handleAutoMatch}
                  disabled={Boolean(busyKey) || !canAutoMatch}
                >
                  Собрать команды
                </button>
              </div>
            </div>
          ) : (
            <ul className="organizer-team-grid">
              {teams.map((team) => (
                <TeamCard key={team.id} team={team} minTeamSize={minTeamSize} />
              ))}
            </ul>
          )}

          <section className="organizer-card" style={{ marginTop: 16 }}>
            <h2 className="organizer-section-title">God Mode — ручное распределение</h2>
            <p className="organizer-section-text">
              Переместить любого участника в нужную команду или вернуть в одиночки можно на
              вкладке «Участники» с помощью выпадающего списка рядом с участником.
              {isFinished && ' Для завершённого мероприятия операция недоступна.'}
            </p>
            <div className="organizer-form-actions">
              <button
                className="organizer-btn organizer-btn--ghost"
                type="button"
                onClick={() => setTab('participants')}
              >
                Открыть участников
              </button>
            </div>
          </section>
        </>
      )}

      {tab === 'submissions' && (
        <>
          <div className="organizer-toolbar">
            <button
              className="organizer-btn organizer-btn--ghost organizer-btn--sm"
              type="button"
              onClick={() => setSubReloadKey((key) => key + 1)}
              disabled={subLoading}
            >
              Обновить сабмиты
            </button>
            <span className="organizer-chip organizer-chip--muted">
              Всего сдано: {subTotal}
            </span>
          </div>

          {subError && (
            <div className="organizer-alert organizer-alert--error" role="alert">
              {subError}
            </div>
          )}

          {subLoading ? (
            <div className="organizer-card">
              <p className="organizer-section-text">Загружаем сданные проекты…</p>
            </div>
          ) : !submissions || submissions.length === 0 ? (
            <div className="organizer-empty">
              <p className="organizer-empty__title">Пока нет сданных проектов</p>
              <p className="organizer-empty__text">
                Когда команды загрузят ссылки на решения, они появятся здесь для оценки
                жюри.
              </p>
            </div>
          ) : (
            <>
              <ul className="organizer-list">
                {submissions.map((submission) => (
                  <SubmissionCard key={submission.id} submission={submission} />
                ))}
              </ul>
              {subPages > 1 && (
                <div className="organizer-pagination">
                  <button
                    className="organizer-btn organizer-btn--ghost organizer-btn--sm"
                    type="button"
                    onClick={() => setSubPage((page) => Math.max(1, page - 1))}
                    disabled={subPage <= 1 || subLoading}
                  >
                    ← Назад
                  </button>
                  <span>
                    Страница {subPage} из {Math.max(subPages, 1)}
                  </span>
                  <button
                    className="organizer-btn organizer-btn--ghost organizer-btn--sm"
                    type="button"
                    onClick={() => setSubPage((page) => Math.min(subPages, page + 1))}
                    disabled={subPage >= subPages || subLoading}
                  >
                    Вперед →
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}

      {tab === 'broadcast' && (
        <form className="organizer-card organizer-broadcast" onSubmit={handleBroadcast}>
          <div>
            <h2 className="organizer-section-title">Рассылка через Telegram-бота</h2>
            <p className="organizer-section-text">
              Сообщение получат только те участники, у которых привязан Telegram и активен
              бот. К тексту автоматически добавляется название хакатона и пометка, что это
              сообщение от организатора. Отправка выполняется в фоне.
            </p>
          </div>

          <div className="organizer-audience" role="radiogroup" aria-label="Аудитория рассылки">
            {AUDIENCES.map((item) => (
              <label
                key={item.value}
                className={`organizer-audience__option${audience === item.value ? ' is-active' : ''}`}
              >
                <input
                  type="radio"
                  name="broadcast-audience"
                  value={item.value}
                  checked={audience === item.value}
                  onChange={(changeEvent) => setAudience(changeEvent.target.value)}
                  disabled={busyKey === 'broadcast'}
                />
                <span className="organizer-audience__title">{item.title}</span>
                <span className="organizer-audience__hint">{item.hint}</span>
              </label>
            ))}
          </div>

          <label className="organizer-field">
            <span className="organizer-field__label">Текст сообщения</span>
            <textarea
              className="organizer-textarea"
              maxLength={4096}
              placeholder="Например: Чекпоинт №1 начнётся через 15 минут…"
              value={broadcastText}
              onChange={(changeEvent) => setBroadcastText(changeEvent.target.value)}
              disabled={busyKey === 'broadcast'}
            />
            <span className="organizer-field__hint">{broadcastText.length} / 4096</span>
          </label>

          <div className="organizer-form-actions">
            <button
              className="organizer-btn organizer-btn--primary"
              type="submit"
              disabled={busyKey === 'broadcast' || !broadcastText.trim()}
            >
              {busyKey === 'broadcast' ? 'Отправляем…' : 'Отправить рассылку'}
            </button>
          </div>

          {broadcastResult && (
            <div
              className={`organizer-alert ${
                broadcastResult.queued > 0
                  ? 'organizer-alert--success'
                  : 'organizer-alert--info'
              }`}
              role="status"
              style={{ marginBottom: 0 }}
            >
              {broadcastResult.queued > 0
                ? `Рассылка поставлена в очередь: ${broadcastResult.queued} получателей.`
                : 'Рассылка не отправлена: нет получателей с привязанным Telegram.'}
            </div>
          )}
        </form>
      )}

      {tab === 'settings' && (
        <EventSettingsForm
          event={event}
          saving={busyKey === 'settings'}
          onSave={handleSaveSettings}
        />
      )}
    </OrganizerLayout>
  )
}

export default OrganizerEventManage
