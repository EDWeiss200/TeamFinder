import { Link } from 'react-router-dom'
import './NotFound.css'

function NotFound() {
  return (
    <main className="not-found">
      <h1 className="not-found__code">404</h1>
      <p className="not-found__text">Такой страницы нет.</p>
      <Link className="not-found__link" to="/">
        На главную
      </Link>
    </main>
  )
}

export default NotFound
