import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { errorMessage } from '../../api/client.js'
import { useAuth } from '../../auth/useAuth.js'
import { defaultRouteFor } from '../../lib/roles.js'
import AuthLayout from './AuthLayout.jsx'

function Login() {
  const { user, login } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const from = location.state?.from

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!user) return
    navigate(from || defaultRouteFor(user), { replace: true })
  }, [user, from, navigate])

  const handleSubmit = async (event) => {
    event.preventDefault()

    if (submitting) return

    if (!email.trim() || !password) {
      setError('Введите почту и пароль')
      return
    }

    setError('')
    setSubmitting(true)

    try {
      await login(email.trim(), password)
    } catch (loginError) {
      setError(errorMessage(loginError, 'Не удалось войти'))
      setSubmitting(false)
    }
  }

  return (
    <AuthLayout title="Вход">
      <form className="auth-form" onSubmit={handleSubmit}>
        <div className="auth-form__panel auth-form__panel--compact">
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
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            disabled={submitting}
          />
        </div>

        {error && (
          <p className="auth-form__error" role="alert">
            {error}
          </p>
        )}

        <button className="auth-form__submit" type="submit" disabled={submitting}>
          {submitting ? 'Входим…' : 'Войти'}
        </button>
      </form>

      <Link className="auth-page__switch" to="/signup">
        зарегистрироваться
      </Link>
    </AuthLayout>
  )
}

export default Login
