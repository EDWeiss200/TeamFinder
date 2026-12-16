import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { createEvent } from '../../api/organizer.js'
import { uploadImage } from '../../api/upload.js'
import { useAuth } from '../../auth/useAuth.js'
import { FORMAT_LABELS } from '../../lib/labels.js'
import UserAvatar from '../../components/UserAvatar.jsx'
import './OrganizerEvent.css'

const MAX_IMAGE_SIZE = 5 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']
const ORGANIZER_ROLES = ['organizer', 'admin']

function parseSizeRange(value) {
  const match = value.trim().match(/^(\d+)\s*[-–—]\s*(\d+)$/)
  if (!match) return null
  return { min: Number(match[1]), max: Number(match[2]) }
}

function makeShortDescription(description, title) {
  const text = description
    .replace(/[#*_`>[\]()!-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()

  if (!text) return title.trim().slice(0, 500)
  if (text.length <= 300) return text
  return `${text.slice(0, 297)}…`
}

function DateField({ label, value, onChange, disabled }) {
  return (
    <label className="organizer-form__date">
      <input
        className={`organizer-form__date-input${value ? '' : ' is-empty'}`}
        type="datetime-local"
        value={value}
        aria-label={label}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
      />
      {!value && <span className="organizer-form__date-placeholder">{label}</span>}
    </label>
  )
}

function UploadBox({ label, previewUrl, uploading, disabled, error, onFile }) {
  return (
    <div className="organizer-form__upload-wrap">
      <label className="organizer-form__upload">
        <input
          className="organizer-form__upload-input"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={onFile}
          disabled={uploading || disabled}
        />
        {previewUrl ? (
          <>
            <img className="organizer-form__upload-preview" src={previewUrl} alt="" />
            <span className="organizer-form__upload-caption">
              {uploading ? 'Загружаем…' : 'Заменить изображение'}
            </span>
          </>
        ) : (
          <span className="organizer-form__upload-label">
            {uploading ? 'Загружаем…' : label}
          </span>
        )}
      </label>
      {error && (
        <p className="organizer-form__upload-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}

function OrganizerEvent() {
  const { user, loading } = useAuth()
  const navigate = useNavigate()

  const [title, setTitle] = useState('')
  const [sizeRange, setSizeRange] = useState('')
  const [registrationStart, setRegistrationStart] = useState('')
  const [registrationEnd, setRegistrationEnd] = useState('')
  const [eventStart, setEventStart] = useState('')
  const [eventEnd, setEventEnd] = useState('')
  const [access, setAccess] = useState('open')
  const [format, setFormat] = useState('offline')
  const [description, setDescription] = useState('')

  const [banner, setBanner] = useState(null)
  const [cover, setCover] = useState(null)
  const [uploading, setUploading] = useState({ banner: false, cover: false })
  const [uploadErrors, setUploadErrors] = useState({ banner: '', cover: '' })

  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const handleUpload = async (kind, changeEvent) => {
    const file = changeEvent.target.files?.[0]
    changeEvent.target.value = ''
    if (!file) return

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
      setUploadErrors((current) => ({
        ...current,
        [kind]: 'Поддерживаются только JPEG, PNG и WebP',
      }))
      return
    }

    if (file.size > MAX_IMAGE_SIZE) {
      setUploadErrors((current) => ({ ...current, [kind]: 'Файл больше 5 МБ' }))
      return
    }

    setUploadErrors((current) => ({ ...current, [kind]: '' }))
    setUploading((current) => ({ ...current, [kind]: true }))

    try {
      const result = await uploadImage(file)
      if (!result?.url) throw new Error('empty url')
      const setter = kind === 'banner' ? setBanner : setCover
      setter({ url: result.url })
    } catch (uploadError) {
      setUploadErrors((current) => ({
        ...current,
        [kind]: errorMessage(uploadError, 'Не удалось загрузить изображение'),
      }))
    } finally {
      setUploading((current) => ({ ...current, [kind]: false }))
    }
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (submitting) return

    const trimmedTitle = title.trim()
    if (trimmedTitle.length < 2) {
      setError('Название мероприятия должно содержать минимум 2 символа')
      return
    }

    const sizes = parseSizeRange(sizeRange)
    if (!sizes) {
      setError('Укажите размер команды в формате «от-до», например 3-5')
      return
    }

    if (sizes.min < 1 || sizes.max < sizes.min) {
      setError('Минимальный размер команды не может быть больше максимального')
      return
    }

    if (sizes.max > 50) {
      setError('Максимальный размер команды — 50 человек')
      return
    }

    if (!registrationStart || !registrationEnd || !eventStart || !eventEnd) {
      setError('Заполните все даты мероприятия')
      return
    }

    const registrationStartDate = new Date(registrationStart)
    const registrationEndDate = new Date(registrationEnd)
    const eventStartDate = new Date(eventStart)
    const eventEndDate = new Date(eventEnd)

    if (
      [registrationStartDate, registrationEndDate, eventStartDate, eventEndDate].some((date) =>
        Number.isNaN(date.getTime()),
      )
    ) {
      setError('Проверьте корректность дат')
      return
    }

    if (registrationStartDate >= registrationEndDate) {
      setError('Начало регистрации должно быть раньше её окончания')
      return
    }

    if (registrationEndDate > eventStartDate) {
      setError('Регистрация должна закончиться до начала мероприятия')
      return
    }

    if (eventStartDate >= eventEndDate) {
      setError('Начало мероприятия должно быть раньше его окончания')
      return
    }

    if (uploading.banner || uploading.cover) {
      setError('Дождитесь окончания загрузки изображений')
      return
    }

    if (!description.trim()) {
      setError('Добавьте описание мероприятия')
      return
    }

    setError('')
    setSubmitting(true)

    const payload = {
      title: trimmedTitle,
      short_description: makeShortDescription(description, trimmedTitle),
      description_md: description.trim(),
      organizer_name: user.full_name || user.nickname || 'Организатор',
      format,
      tags: [],
      theme_color: '#4B69EF',
      banner_url: banner?.url ?? cover?.url ?? null,
      is_public: access === 'open',
      is_featured: false,
      min_team_size: sizes.min,
      max_team_size: sizes.max,
      registration_start: registrationStartDate.toISOString(),
      registration_end: registrationEndDate.toISOString(),
      event_start: eventStartDate.toISOString(),
      submission_deadline: eventEndDate.toISOString(),
      event_end: eventEndDate.toISOString(),
      custom_fields_schema: [],
      status: 'registration',
    }

    try {
      const created = await createEvent(payload)
      if (created?.id) {
        navigate(`/event/${created.id}`, {
          state: { eventCreated: created.title ?? trimmedTitle },
        })
      } else {
        navigate('/')
      }
    } catch (createError) {
      setError(errorMessage(createError, 'Не удалось создать мероприятие'))
    } finally {
      setSubmitting(false)
    }
  }

  if (loading) {
    return (
      <main className="organizer-page">
        <header className="organizer-page__header">
          <Link className="organizer-page__logo" to="/">
            Drill Flex
          </Link>
          <UserAvatar className="organizer-page__avatar" />
        </header>
        <p className="organizer-page__status">Загрузка…</p>
      </main>
    )
  }

  if (!user) {
    return (
      <Navigate to="/login" replace state={{ from: '/organizer/events/new' }} />
    )
  }

  const isOrganizer = user.is_superuser || ORGANIZER_ROLES.includes(user.role)

  if (!isOrganizer) {
    return (
      <main className="organizer-page">
        <header className="organizer-page__header">
          <Link className="organizer-page__logo" to="/">
            Drill Flex
          </Link>
          <UserAvatar className="organizer-page__avatar" />
        </header>
        <section className="organizer-page__content">
          <div className="organizer-page__inner">
            <div className="organizer-denied">
              <h1 className="organizer-form__title">Регистрация мероприятия</h1>
              <p className="organizer-denied__text">
                Создавать мероприятия могут только организаторы. Войдите под аккаунтом
                организатора или попросите администратора выдать эту роль.
              </p>
              <Link className="organizer-denied__link" to="/">
                На главную
              </Link>
            </div>
          </div>
        </section>
      </main>
    )
  }

  const disabled = submitting

  return (
    <main className="organizer-page">
      <header className="organizer-page__header">
        <Link className="organizer-page__logo" to="/">
          Drill Flex
        </Link>
        <UserAvatar className="organizer-page__avatar" />
      </header>

      <section className="organizer-page__content">
        <div className="organizer-page__inner">
          <form className="organizer-form" onSubmit={handleSubmit}>
            <h1 className="organizer-form__title">Регистрация мероприятия</h1>

            <input
              className="organizer-form__input organizer-form__input--name"
              type="text"
              name="event-title"
              placeholder="Название"
              aria-label="Название мероприятия"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              disabled={disabled}
            />

            <input
              className="organizer-form__input organizer-form__input--size"
              type="text"
              name="team-size"
              placeholder="Размер команды (1-1)"
              aria-label="Размер команды в формате от-до, например 3-5"
              title="Формат: от-до, например 3-5"
              value={sizeRange}
              onChange={(event) => setSizeRange(event.target.value)}
              disabled={disabled}
            />

            <div className="organizer-form__dates">
              <DateField
                label="Дата начала регистрации"
                value={registrationStart}
                onChange={setRegistrationStart}
                disabled={disabled}
              />
              <DateField
                label="Дата конца регистрации"
                value={registrationEnd}
                onChange={setRegistrationEnd}
                disabled={disabled}
              />
              <DateField
                label="Дата начала мероприятия"
                value={eventStart}
                onChange={setEventStart}
                disabled={disabled}
              />
              <DateField
                label="Дата конца мероприятия"
                value={eventEnd}
                onChange={setEventEnd}
                disabled={disabled}
              />
            </div>

            <div className="organizer-form__group">
              <p className="organizer-form__label">Тип мероприятия</p>
              <div className="organizer-form__chips" role="group" aria-label="Тип мероприятия">
                <button
                  className="organizer-chip"
                  type="button"
                  aria-pressed={access === 'open'}
                  onClick={() => setAccess('open')}
                  disabled={disabled}
                >
                  Открытое
                </button>
                <button
                  className="organizer-chip"
                  type="button"
                  aria-pressed={access === 'closed'}
                  onClick={() => setAccess('closed')}
                  disabled={disabled}
                >
                  Закрытое
                </button>
              </div>
            </div>

            <div className="organizer-form__group">
              <p className="organizer-form__label">Формат мероприятия</p>
              <div className="organizer-form__chips" role="group" aria-label="Формат мероприятия">
                {Object.entries(FORMAT_LABELS).map(([value, label]) => (
                  <button
                    className="organizer-chip"
                    type="button"
                    key={value}
                    aria-pressed={format === value}
                    onClick={() => setFormat(value)}
                    disabled={disabled}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              className="organizer-form__textarea"
              name="description"
              placeholder="Описание"
              aria-label="Описание мероприятия"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              disabled={disabled}
            />

            <div className="organizer-form__uploads">
              <UploadBox
                label="Загрузите баннер события"
                previewUrl={mediaUrl(banner?.url)}
                uploading={uploading.banner}
                disabled={disabled}
                error={uploadErrors.banner}
                onFile={(event) => handleUpload('banner', event)}
              />
              <UploadBox
                label="Загрузите обложку события"
                previewUrl={mediaUrl(cover?.url)}
                uploading={uploading.cover}
                disabled={disabled}
                error={uploadErrors.cover}
                onFile={(event) => handleUpload('cover', event)}
              />
            </div>

            {error && (
              <p className="organizer-form__error" role="alert">
                {error}
              </p>
            )}

            <button
              className="organizer-form__submit"
              type="submit"
              disabled={submitting || uploading.banner || uploading.cover}
            >
              {submitting ? 'Создаём мероприятие…' : 'Зарегистрировать'}
            </button>
          </form>
        </div>
      </section>
    </main>
  )
}

export default OrganizerEvent
