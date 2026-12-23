import { useState } from 'react'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { errorMessage } from '../../api/client.js'
import { joinByInviteToken } from '../../api/teams.js'
import { useAuth } from '../../auth/useAuth.js'
import { useEvent } from '../../hooks/useEvent.js'
import { eventThemeColor } from '../../lib/labels.js'
import UserAvatar from '../../components/UserAvatar.jsx'
import './JoinTeam.css'

function JoinTeam() {
  const { eventId } = useParams()
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const { user, loading: authLoading } = useAuth()
  const { event } = useEvent(eventId)

  const token = (searchParams.get('token') ?? '').trim()
  const [joining, setJoining] = useState(false)
  const [joinedTeam, setJoinedTeam] = useState(null)
  const [error, setError] = useState(null)

  const themeColor = eventThemeColor(event?.theme_color)
  const from = `${location.pathname}${location.search}`
  const teamsLink = `/event/${eventId ?? ''}/teams`
  const eventLink = `/event/${eventId ?? ''}`

  const handleJoin = async () => {
    if (!token || joining) return
    setError(null)
    setJoining(true)

    try {
      const team = await joinByInviteToken(token)
      setJoinedTeam(team)
    } catch (joinError) {
      setError(joinError)
    } finally {
      setJoining(false)
    }
  }

  const renderBody = () => {
    if (authLoading) {
      return (
        <>
          <h1 className="join-page__title">Проверяем сессию…</h1>
          <p className="join-page__text">Подождите немного.</p>
        </>
      )
    }

    if (!token) {
      return (
        <>
          <h1 className="join-page__title">Ссылка-приглашение неполная</h1>
          <p className="join-page__text">
            В ссылке отсутствует токен приглашения. Попросите капитана команды отправить
            ссылку ещё раз.
          </p>
          <div className="join-page__actions">
            <Link className="join-page__button join-page__button--primary" to={teamsLink}>
              К командам мероприятия
            </Link>
            <Link className="join-page__button join-page__button--ghost" to="/">
              На главную
            </Link>
          </div>
        </>
      )
    }

    if (joinedTeam) {
      const joinedEventId = joinedTeam.event_id ?? eventId
      return (
        <>
          <h1 className="join-page__title">Вы в команде «{joinedTeam.name}»</h1>
          <p className="join-page__text">
            Приглашение принято — вы добавлены в состав команды. Теперь можно увидеть
            состав, ссылку-приглашение и заявки команды.
          </p>
          <div className="join-page__actions">
            <Link
              className="join-page__button join-page__button--primary"
              to={`/event/${joinedEventId}/teams`}
            >
              Открыть команды
            </Link>
            <Link
              className="join-page__button join-page__button--ghost"
              to={`/event/${joinedEventId}`}
            >
              К мероприятию
            </Link>
          </div>
        </>
      )
    }

    if (!user) {
      return (
        <>
          <h1 className="join-page__title">Вход в аккаунт</h1>
          <p className="join-page__text">
            Чтобы вступить в команду по приглашению, войдите в аккаунт или
            зарегистрируйтесь. После входа вы вернётесь на эту страницу.
          </p>
          <div className="join-page__actions">
            <Link
              className="join-page__button join-page__button--primary"
              to="/login"
              state={{ from }}
            >
              Войти
            </Link>
            <Link
              className="join-page__button join-page__button--ghost"
              to="/signup"
              state={{ from }}
            >
              Зарегистрироваться
            </Link>
          </div>
        </>
      )
    }

    if (error) {
      const canRetry =
        error?.status === 0 || error?.status === 429 || (error?.status ?? 0) >= 500

      return (
        <>
          <h1 className="join-page__title">Не удалось вступить в команду</h1>
          <p className="join-page__text" role="alert">
            {errorMessage(error, 'Проверьте ссылку и попробуйте ещё раз')}
          </p>
          <div className="join-page__actions">
            {error?.status === 401 ? (
              <Link
                className="join-page__button join-page__button--primary"
                to="/login"
                state={{ from }}
              >
                Войти
              </Link>
            ) : (
              canRetry && (
                <button
                  className="join-page__button join-page__button--primary"
                  type="button"
                  onClick={handleJoin}
                  disabled={joining}
                >
                  {joining ? 'Вступаем…' : 'Попробовать снова'}
                </button>
              )
            )}
            <Link className="join-page__button join-page__button--ghost" to={teamsLink}>
              К командам мероприятия
            </Link>
          </div>
        </>
      )
    }

    return (
      <>
        <h1 className="join-page__title">Приглашение в команду</h1>
        <p className="join-page__text">
          {event?.title
            ? `Вас приглашают вступить в команду на мероприятие «${event.title}».`
            : 'Вас приглашают вступить в команду.'}{' '}
          Если в команде есть свободные места, вы сразу окажетесь в её составе.
        </p>
        <div className="join-page__actions">
          <button
            className="join-page__button join-page__button--primary"
            type="button"
            onClick={handleJoin}
            disabled={joining}
          >
            {joining ? 'Вступаем…' : 'Вступить в команду'}
          </button>
          <Link className="join-page__button join-page__button--ghost" to={eventLink}>
            К мероприятию
          </Link>
        </div>
      </>
    )
  }

  return (
    <main
      className="join-page"
      style={themeColor ? { '--join-theme': themeColor } : undefined}
    >
      <header className="join-page__header">
        <Link className="join-page__logo" to="/">
          TeamFinder
        </Link>
        <UserAvatar className="join-page__avatar" />
      </header>

      <section className="join-page__content">
        <div className="join-page__card">
          <p className="join-page__eyebrow">TeamFinder · Команды</p>
          {renderBody()}
        </div>
      </section>
    </main>
  )
}

export default JoinTeam
