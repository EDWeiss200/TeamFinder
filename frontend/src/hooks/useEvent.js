import { useCallback, useEffect, useState } from 'react'
import { getEvent, listEvents } from '../api/events.js'
import { isBackendUnavailable } from '../api/client.js'
import { resolveDemoEvent } from '../api/mockData.js'

/**
 * Загружает мероприятие: по id/инвайт-коду либо первое рекомендуемое.
 * Демо-событие отдаётся только если бэкенд действительно недоступен;
 * ошибки API (404, 401, 500 и т.п.) показываются как ошибки.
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
            setState({ event: null, loading: false, demo: false, error: null })
          }
          return
        }

        const event = await getEvent(id, { signal: controller.signal })
        if (alive) setState({ event, loading: false, demo: false, error: null })
      } catch (error) {
        if (error?.name === 'AbortError' || !alive) return

        if (isBackendUnavailable(error)) {
          setState({
            event: resolveDemoEvent(eventId),
            loading: false,
            demo: true,
            error: null,
          })
          return
        }

        setState({ event: null, loading: false, demo: false, error })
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
