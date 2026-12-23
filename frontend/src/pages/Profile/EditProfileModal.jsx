import { useEffect, useState } from 'react'
import { errorMessage, mediaUrl } from '../../api/client.js'
import { uploadImage } from '../../api/upload.js'
import { changePassword, getTelegramBindLink } from '../../api/users.js'
import { useAuth } from '../../auth/useAuth.js'
import { SPECIALIZATIONS } from '../../lib/labels.js'

const MAX_AVATAR_SIZE = 5 * 1024 * 1024
const ALLOWED_AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function normalizeUrl(value) {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^https?:\/\//i.test(trimmed)) return trimmed
  return `https://${trimmed.replace(/^\/+/, '')}`
}

function EditProfileModal({ user, onClose, onSaved }) {
  const { updateProfile } = useAuth()

  const [fullName, setFullName] = useState(user.full_name ?? '')
  const [nickname, setNickname] = useState(user.nickname ?? '')
  const [avatarUrl, setAvatarUrl] = useState(user.avatar_url ?? null)
  const [university, setUniversity] = useState(user.university ?? '')
  const [studyGroup, setStudyGroup] = useState(user.study_group ?? '')
  const [course, setCourse] = useState(user.course ? String(user.course) : '')
  const [bio, setBio] = useState(user.bio ?? '')
  const [vkUrl, setVkUrl] = useState(user.vk_url ?? '')
  const [githubUrl, setGithubUrl] = useState(user.github_url ?? '')
  const [specializations, setSpecializations] = useState(user.specializations ?? [])
  const [skills, setSkills] = useState(user.skills ?? [])
  const [skillInput, setSkillInput] = useState('')

  const [avatarUploading, setAvatarUploading] = useState(false)
  const [avatarError, setAvatarError] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const [oldPassword, setOldPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [repeatPassword, setRepeatPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [passwordNotice, setPasswordNotice] = useState('')
  const [passwordSubmitting, setPasswordSubmitting] = useState(false)

  const [telegramLink, setTelegramLink] = useState('')
  const [telegramError, setTelegramError] = useState('')
  const [telegramLoading, setTelegramLoading] = useState(false)

  useEffect(() => {
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') onClose()
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const displayName = fullName.trim() || user.full_name || user.email || 'Участник'
  const initial = displayName.charAt(0).toUpperCase()
  const avatarPreview = mediaUrl(avatarUrl)
  const canChooseSpecializations =
    user.role !== 'organizer' && user.role !== 'admin' && !user.is_superuser

  const toggleSpecialization = (value) => {
    setSpecializations((current) =>
      current.includes(value)
        ? current.filter((item) => item !== value)
        : [...current, value],
    )
  }

  const addSkill = () => {
    const value = skillInput.trim()
    if (!value) return

    setSkills((current) => {
      if (current.some((item) => item.toLowerCase() === value.toLowerCase())) return current
      return [...current, value]
    })
    setSkillInput('')
  }

  const handleSkillKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      addSkill()
    }
  }

  const removeSkill = (value) => {
    setSkills((current) => current.filter((item) => item !== value))
  }

  const handleAvatarChange = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    if (!ALLOWED_AVATAR_TYPES.includes(file.type)) {
      setAvatarError('Поддерживаются только JPEG, PNG и WebP')
      return
    }

    if (file.size > MAX_AVATAR_SIZE) {
      setAvatarError('Файл больше 5 МБ')
      return
    }

    setAvatarError('')
    setAvatarUploading(true)

    try {
      const result = await uploadImage(file)
      if (!result?.url) throw new Error('empty url')
      setAvatarUrl(result.url)
    } catch (uploadError) {
      setAvatarError(errorMessage(uploadError, 'Не удалось загрузить аватар'))
    } finally {
      setAvatarUploading(false)
    }
  }

  const handleProfileSubmit = async (event) => {
    event.preventDefault()
    if (submitting || avatarUploading) return

    const trimmedName = fullName.trim()
    if (trimmedName.length < 2) {
      setError('Укажите имя и фамилию')
      return
    }

    const courseValue = course.trim()
    let courseNumber = null
    if (courseValue !== '') {
      courseNumber = Number(courseValue)
      if (!Number.isInteger(courseNumber) || courseNumber < 1 || courseNumber > 6) {
        setError('Курс — целое число от 1 до 6')
        return
      }
    }

    setError('')
    setSubmitting(true)

    const payload = {
      full_name: trimmedName,
      nickname: nickname.trim() || null,
      avatar_url: avatarUrl,
      university: university.trim() || null,
      study_group: studyGroup.trim() || null,
      course: courseNumber,
      bio: bio.trim() || null,
      skills,
      vk_url: normalizeUrl(vkUrl),
      github_url: normalizeUrl(githubUrl),
    }

    if (canChooseSpecializations) payload.specializations = specializations

    try {
      const profile = await updateProfile(payload)
      onSaved(profile)
    } catch (saveError) {
      setError(errorMessage(saveError, 'Не удалось сохранить профиль'))
    } finally {
      setSubmitting(false)
    }
  }

  const handlePasswordSubmit = async (event) => {
    event.preventDefault()
    if (passwordSubmitting) return

    if (!oldPassword || !newPassword) {
      setPasswordError('Введите текущий и новый пароль')
      return
    }

    if (newPassword.length < 8) {
      setPasswordError('Новый пароль должен содержать не меньше 8 символов')
      return
    }

    if (newPassword === oldPassword) {
      setPasswordError('Новый пароль не должен совпадать с текущим')
      return
    }

    if (newPassword !== repeatPassword) {
      setPasswordError('Пароли не совпадают')
      return
    }

    setPasswordError('')
    setPasswordNotice('')
    setPasswordSubmitting(true)

    try {
      await changePassword(oldPassword, newPassword)
      setPasswordNotice('Пароль успешно изменён')
      setOldPassword('')
      setNewPassword('')
      setRepeatPassword('')
    } catch (changeError) {
      setPasswordError(errorMessage(changeError, 'Не удалось изменить пароль'))
    } finally {
      setPasswordSubmitting(false)
    }
  }

  const handleTelegramBind = async () => {
    if (telegramLoading) return

    setTelegramError('')
    setTelegramLoading(true)

    try {
      const data = await getTelegramBindLink()
      if (!data?.bind_url) throw new Error('empty link')
      setTelegramLink(data.bind_url)
      window.open(data.bind_url, '_blank', 'noopener,noreferrer')
    } catch (bindError) {
      setTelegramError(errorMessage(bindError, 'Не удалось получить ссылку для привязки'))
    } finally {
      setTelegramLoading(false)
    }
  }

  return (
    <div
      className="profile-modal"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="profile-modal__dialog" role="dialog" aria-modal="true" aria-labelledby="profile-modal-title">
        <header className="profile-modal__header">
          <h2 className="profile-modal__title" id="profile-modal-title">
            Редактирование профиля
          </h2>
          <button
            className="profile-modal__close"
            type="button"
            aria-label="Закрыть"
            onClick={onClose}
          >
            ×
          </button>
        </header>

        <form className="profile-modal__form" onSubmit={handleProfileSubmit}>
          <div className="profile-modal__avatar-row">
            <span className="profile-modal__avatar">
              {avatarPreview ? (
                <img src={avatarPreview} alt="" />
              ) : (
                <span className="profile-modal__avatar-initial">{initial}</span>
              )}
            </span>

            <div className="profile-modal__avatar-actions">
              <label className="profile-modal__upload">
                <input
                  className="profile-modal__file"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarChange}
                  disabled={avatarUploading}
                />
                {avatarUploading ? 'Загружаем…' : 'Загрузить аватар'}
              </label>
              <p className="profile-modal__hint">JPEG, PNG или WebP до 5 МБ</p>
              {avatarError && (
                <p className="profile-modal__error" role="alert">
                  {avatarError}
                </p>
              )}
            </div>
          </div>

          <div className="profile-modal__grid">
            <label className="profile-modal__field">
              <span className="profile-modal__label">Имя и фамилия</span>
              <input
                className="profile-modal__input"
                type="text"
                name="full-name"
                value={fullName}
                onChange={(event) => setFullName(event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">Никнейм</span>
              <input
                className="profile-modal__input"
                type="text"
                name="nickname"
                placeholder="Например, Ghostrai"
                value={nickname}
                onChange={(event) => setNickname(event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">Вуз</span>
              <input
                className="profile-modal__input"
                type="text"
                name="university"
                placeholder="СФУ ИКИТ"
                value={university}
                onChange={(event) => setUniversity(event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">Группа</span>
              <input
                className="profile-modal__input"
                type="text"
                name="study-group"
                placeholder="КИ25-20Б"
                value={studyGroup}
                onChange={(event) => setStudyGroup(event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">Курс</span>
              <input
                className="profile-modal__input"
                type="number"
                name="course"
                min="1"
                max="6"
                placeholder="1–6"
                value={course}
                onChange={(event) => setCourse(event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">Telegram</span>
              <input
                className="profile-modal__input"
                type="text"
                value={user.telegram_username ? `@${user.telegram_username}` : 'не привязан'}
                readOnly
                disabled
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">ВКонтакте</span>
              <input
                className="profile-modal__input"
                type="text"
                name="vk"
                placeholder="vk.com/username"
                value={vkUrl}
                onChange={(event) => setVkUrl(event.target.value)}
                disabled={submitting}
              />
            </label>

            <label className="profile-modal__field">
              <span className="profile-modal__label">GitHub</span>
              <input
                className="profile-modal__input"
                type="text"
                name="github"
                placeholder="github.com/username"
                value={githubUrl}
                onChange={(event) => setGithubUrl(event.target.value)}
                disabled={submitting}
              />
            </label>
          </div>

          {canChooseSpecializations && (
            <div className="profile-modal__group">
              <p className="profile-modal__label">Специализации</p>
              <ul className="profile-modal__chips">
                {SPECIALIZATIONS.map((role) => {
                  const active = specializations.includes(role.value)
                  return (
                    <li key={role.value}>
                      <button
                        className="profile-chip"
                        type="button"
                        aria-pressed={active}
                        disabled={submitting}
                        onClick={() => toggleSpecialization(role.value)}
                      >
                        {role.label}
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}

          <div className="profile-modal__group">
            <p className="profile-modal__label">Навыки</p>
            <ul className="profile-modal__skills">
              {skills.map((skill) => (
                <li className="profile-skill" key={skill}>
                  {skill}
                  <button
                    className="profile-skill__remove"
                    type="button"
                    aria-label={`Удалить навык ${skill}`}
                    onClick={() => removeSkill(skill)}
                    disabled={submitting}
                  >
                    ×
                  </button>
                </li>
              ))}
            </ul>
            <div className="profile-modal__skill-add">
              <input
                className="profile-modal__input"
                type="text"
                name="skill"
                placeholder="Например, React"
                value={skillInput}
                onChange={(event) => setSkillInput(event.target.value)}
                onKeyDown={handleSkillKeyDown}
                disabled={submitting}
              />
              <button
                className="profile-modal__skill-button"
                type="button"
                onClick={addSkill}
                disabled={submitting}
              >
                Добавить
              </button>
            </div>
          </div>

          <label className="profile-modal__field">
            <span className="profile-modal__label">О себе</span>
            <textarea
              className="profile-modal__textarea"
              name="bio"
              placeholder="Расскажите о себе, опыте и интересах"
              value={bio}
              onChange={(event) => setBio(event.target.value)}
              disabled={submitting}
            />
          </label>

          {error && (
            <p className="profile-modal__error" role="alert">
              {error}
            </p>
          )}

          <div className="profile-modal__actions">
            <button
              className="profile-modal__cancel"
              type="button"
              onClick={onClose}
              disabled={submitting}
            >
              Отмена
            </button>
            <button
              className="profile-modal__save"
              type="submit"
              disabled={submitting || avatarUploading}
            >
              {submitting ? 'Сохраняем…' : 'Сохранить'}
            </button>
          </div>
        </form>

        <section className="profile-modal__section">
          <h3 className="profile-modal__section-title">Смена пароля</h3>
          <form className="profile-modal__password" onSubmit={handlePasswordSubmit}>
            <label className="profile-modal__field">
              <span className="profile-modal__label">Текущий пароль</span>
              <input
                className="profile-modal__input"
                type="password"
                name="old-password"
                autoComplete="current-password"
                value={oldPassword}
                onChange={(event) => setOldPassword(event.target.value)}
                disabled={passwordSubmitting}
              />
            </label>
            <label className="profile-modal__field">
              <span className="profile-modal__label">Новый пароль</span>
              <input
                className="profile-modal__input"
                type="password"
                name="new-password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                disabled={passwordSubmitting}
              />
            </label>
            <label className="profile-modal__field">
              <span className="profile-modal__label">Повторите пароль</span>
              <input
                className="profile-modal__input"
                type="password"
                name="repeat-password"
                autoComplete="new-password"
                value={repeatPassword}
                onChange={(event) => setRepeatPassword(event.target.value)}
                disabled={passwordSubmitting}
              />
            </label>

            <div className="profile-modal__password-actions">
              <button
                className="profile-modal__secondary"
                type="submit"
                disabled={passwordSubmitting}
              >
                {passwordSubmitting ? 'Меняем…' : 'Изменить пароль'}
              </button>
              {passwordError && (
                <p className="profile-modal__error" role="alert">
                  {passwordError}
                </p>
              )}
              {passwordNotice && <p className="profile-modal__success">{passwordNotice}</p>}
            </div>
          </form>
        </section>

        <section className="profile-modal__section">
          <h3 className="profile-modal__section-title">Telegram-уведомления</h3>
          {user.is_bot_active ? (
            <p className="profile-modal__telegram-text">
              Telegram привязан
              {user.telegram_username ? ` (@${user.telegram_username})` : ''}. Уведомления о
              заявках и приглашениях будут приходить в бота.
            </p>
          ) : (
            <>
              <p className="profile-modal__telegram-text">
                Привяжите Telegram, чтобы получать уведомления о заявках, приглашениях и
                сообщениях капитана.
              </p>
              <button
                className="profile-modal__secondary"
                type="button"
                onClick={handleTelegramBind}
                disabled={telegramLoading}
              >
                {telegramLoading ? 'Получаем ссылку…' : 'Привязать Telegram'}
              </button>
              {telegramLink && (
                <p className="profile-modal__telegram-text">
                  Ссылка действует 15 минут:{' '}
                  <a
                    className="profile-modal__link"
                    href={telegramLink}
                    target="_blank"
                    rel="noreferrer"
                  >
                    открыть Telegram
                  </a>
                </p>
              )}
              {telegramError && (
                <p className="profile-modal__error" role="alert">
                  {telegramError}
                </p>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  )
}

export default EditProfileModal
