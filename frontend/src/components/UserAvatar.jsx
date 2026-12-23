import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { mediaUrl } from '../api/client.js'
import { useAuth } from '../auth/useAuth.js'
import { isOrganizer, roleLabel } from '../lib/roles.js'
import './UserAvatar.css'

function UserAvatar({ className = '' }) {
  const { user, logout } = useAuth()
  const [open, setOpen] = useState(false)
  const rootRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined

    const handlePointerDown = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false)
    }

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false)
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)

    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (!user) {
    return <Link className={`user-avatar ${className}`} to="/login" aria-label="Войти" />
  }

  const displayName = user.nickname || user.full_name || 'Участник'
  const initial = displayName.trim().charAt(0).toUpperCase()
  const avatar = mediaUrl(user.avatar_url)

  const handleLogout = async () => {
    setOpen(false)
    await logout()
  }

  return (
    <div className={`user-avatar user-avatar--filled ${className}`} ref={rootRef}>
      <button
        className="user-avatar__trigger"
        type="button"
        aria-label="Профиль"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {avatar ? (
          <img className="user-avatar__image" src={avatar} alt="" />
        ) : (
          <span className="user-avatar__initial">{initial}</span>
        )}
      </button>

      {open && (
        <div className="user-avatar__menu">
          <p className="user-avatar__name">{displayName}</p>
          <p className="user-avatar__email">{user.email}</p>
          <p className="user-avatar__role">{roleLabel(user)}</p>

          <Link className="user-avatar__menu-link" to="/profile" onClick={() => setOpen(false)}>
            Мой профиль
          </Link>

          {isOrganizer(user) && (
            <>
              <Link
                className="user-avatar__menu-link"
                to="/organizer"
                onClick={() => setOpen(false)}
              >
                Панель организатора
              </Link>
              <Link
                className="user-avatar__menu-link"
                to="/organizer/events/new"
                onClick={() => setOpen(false)}
              >
                Создать хакатон
              </Link>
            </>
          )}

          <button className="user-avatar__logout" type="button" onClick={handleLogout}>
            Выйти
          </button>
        </div>
      )}
    </div>
  )
}

export default UserAvatar
