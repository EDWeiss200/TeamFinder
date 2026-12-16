import { useCallback, useEffect, useState } from 'react'
import { getEvent, listEvents } from '../api/events.js'
import { resolveDemoEvent } from '../api/mockData.js'

/**
 * Загружает мероприятие: по id/инвайт-коду либо первое рекомендуемое.
 * Если бэкенд недоступен — отдаёт демо-событие, чтобы страницы не были пустыми.
 */
export function useEvent(eventId) {
  const [state, setState] = useState({ event: null, loading: true, demo: false, error: null })
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let alive = true

    async function load() {
      try {
        let id = eventId

        if (!id) {
          const featured = await listEvents({
            isFeatured: true,
            size: 1,
            signal: controller.signal,
          })
          id = featured?.items?.[0]?.id ?? null

          if (!id) {
            const latest = await listEvents({ size: 1, signal: controller.signal })
            id = latest?.items?.[0]?.id ?? null
          }
        }

        if (!id) {
          if (alive) {
            setState({ event: resolveDemoEvent(null), loading: false, demo: true, error: null })
          }
          return
        }

        const event = await getEvent(id, { signal: controller.signal })
        if (alive) setState({ event, loading: false, demo: false, error: null })
      } catch (error) {
        if (error?.name === 'AbortError' || !alive) return
        setState({
          event: resolveDemoEvent(eventId),
          loading: false,
          demo: true,
          error,
        })
      }
    }

    load()

    return () => {
      alive = false
      controller.abort()
    }
  }, [eventId, reloadKey])

  const reload = useCallback(() => setReloadKey((key) => key + 1), [])

  return { ...state, reload }
}
