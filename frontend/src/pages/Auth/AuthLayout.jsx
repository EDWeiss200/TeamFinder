import { Link } from 'react-router-dom'
import './Auth.css'

function AuthLayout({ title, children }) {
  return (
    <main className="auth-page">
      <header className="auth-page__header">
        <Link className="auth-page__logo" to="/">
          TeamFinder
        </Link>
      </header>

      <section className="auth-page__main">
        <div className="auth-page__card">
          <h1 className="auth-page__title">{title}</h1>
          {children}
        </div>
      </section>
    </main>
  )
}

export default AuthLayout
