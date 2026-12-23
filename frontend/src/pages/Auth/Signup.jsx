import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { errorMessage } from '../../api/client.js'
import { useAuth } from '../../auth/useAuth.js'
import { defaultRouteFor } from '../../lib/roles.js'
import AuthLayout from './AuthLayout.jsx'

const FIELD_ERRORS = {
  email: 'Проверьте адрес почты',
  password: 'Пароль должен содержать не меньше 8 символов',
  full_name: 'Укажите имя и фамилию',
}

function signupError(error) {
  if (error?.status === 422 && Array.isArray(error.detail)) {
    const field = error.detail[0]?.loc?.at?.(-1)
    if (FIELD_ERRORS[field]) return FIELD_ERRORS[field]
  }

  return errorMessage(error, 'Не удалось зарегистрироваться')
}

function Signup() {
  const { user, register } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from

  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [passwordRepeat, setPasswordRepeat] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!user) return
    navigate(from || defaultRouteFor(user), { replace: true })
  }, [user, from, navigate])

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (submitting) return

    const trimmedName = fullName.trim()
    const trimmedEmail = email.trim()

    if (trimmedName.length < 2) {
      setError('Укажите имя и фамилию')
      return
    }

    if (!trimmedEmail.includes('@')) {
      setError('Проверьте адрес почты')
      return
    }

    if (password.length < 8) {
      setError('Пароль должен содержать не меньше 8 символов')
      return
    }

    if (password !== passwordRepeat) {
      setError('Пароли не совпадают')
      return
    }

    setError('')
    setSubmitting(true)

    try {
      await register({
        email: trimmedEmail,
        password,
        full_name: trimmedName,
      })
    } catch (registerError) {
      setError(signupError(registerError))
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout title="Регистрация">
      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="auth-form__panel">
          <input
            className="auth-form__field"
            type="text"
            name="full-name"
            placeholder="Имя и фамилия"
            aria-label="Имя и фамилия"
            autoComplete="name"
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            disabled={submitting}
          />
          <input
            className="auth-form__field"
            type="email"
            name="email"
            placeholder="Почта"
            aria-label="Почта"
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            disabled={submitting}
          />
          <input
            className="auth-form__field"
            type="password"
            name="password"
            placeholder="Пароль"
            aria-label="Пароль"
            autoComplete="new-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={submitting}
          />
          <input
            className="auth-form__field"
            type="password"
            name="password-repeat"
            placeholder="Повторите пароль"
            aria-label="Повторите пароль"
            autoComplete="new-password"
            value={passwordRepeat}
            onChange={(event) => setPasswordRepeat(event.target.value)}
            disabled={submitting}
          />
        </div>

        {error && (
          <p className="auth-form__error" role="alert">
            {error}
          </p>
        )}

        <button className="auth-form__submit" type="submit" disabled={submitting}>
          {submitting ? 'Регистрируем…' : 'Зарегистрироваться'}
        </button>
      </form>

      <Link className="auth-page__switch" to="/login">
        войти
      </Link>
    </AuthLayout>
  )
}

export default Signup
