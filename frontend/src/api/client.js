const API_BASE = (import.meta.env.VITE_API_URL || '/api/v1').replace(/\/+$/, '')

const MEDIA_ORIGIN = (() => {
  if (import.meta.env.VITE_MEDIA_URL) {
    return import.meta.env.VITE_MEDIA_URL.replace(/\/+$/, '')
  }

  if (/^https?:\/\//i.test(API_BASE)) {
    return new URL(API_BASE).origin
  }

  return ''
})()

export class ApiError extends Error {
  constructor(status, detail) {
    super(typeof detail === 'string' && detail ? detail : 'Ошибка запроса')
    this.name = 'ApiError'
    this.status = status
    this.detail = detail ?? null
  }
}

function buildQuery(query) {
  if (!query) return ''

  const params = new URLSearchParams()

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === '') continue

    if (Array.isArray(value)) {
      for (const item of value) params.append(key, String(item))
    } else {
      params.append(key, String(value))
    }
  }

  const result = params.toString()
  return result ? `?${result}` : ''
}

/**
 * Запрос к бэкенду. Cookie-сессия (teamtinder_session) передаётся автоматически.
 * @param {string} path путь без /api/v1, например "/auth/jwt/login"
 * @param {{ method?: string, json?: unknown, form?: Record<string, string>, query?: Record<string, unknown>, signal?: AbortSignal }} options
 */
export async function request(
  path,
  { method = 'GET', json, form, formData, query, signal } = {},
) {
  const headers = { Accept: 'application/json' }
  let body

  if (json !== undefined) {
    headers['Content-Type'] = 'application/json'
    body = JSON.stringify(json)
  } else if (form !== undefined) {
    headers['Content-Type'] = 'application/x-www-form-urlencoded'
    body = new URLSearchParams(form)
  } else if (formData !== undefined) {
    // Content-Type с boundary браузер выставит сам.
    body = formData
  }

  let response

  try {
    response = await fetch(`${API_BASE}${path}${buildQuery(query)}`, {
      method,
      headers,
      body,
      credentials: 'include',
      signal,
    })
  } catch (error) {
    if (error?.name === 'AbortError') throw error
    throw new ApiError(0, 'NETWORK')
  }

  if (response.status === 204) return null

  const text = await response.text()
  let data = null

  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = text
    }
  }

  if (!response.ok) {
    const detail = data && typeof data === 'object' ? (data.detail ?? data) : data
    throw new ApiError(response.status, detail)
  }

  return data
}

const STATUS_MESSAGES = {
  400: 'Проверьте введённые данные',
  401: 'Нужно войти в аккаунт',
  403: 'Недостаточно прав для этого действия',
  404: 'Запись не найдена',
  409: 'Действие сейчас недоступно',
  422: 'Проверьте введённые данные',
  429: 'Слишком много запросов — попробуйте через минуту',
  500: 'Ошибка на сервере. Попробуйте позже',
  502: 'Сервер недоступен. Проверьте, что бэкенд запущен',
  503: 'Сервер недоступен. Проверьте, что бэкенд запущен',
  504: 'Сервер не ответил вовремя. Попробуйте позже',
}

const CODE_MESSAGES = {
  LOGIN_BAD_CREDENTIALS: 'Неверная почта или пароль',
  REGISTER_USER_ALREADY_EXISTS: 'Пользователь с такой почтой уже зарегистрирован',
}

/** Ошибка означает именно недоступность бэкенда, а не ошибку API. */
export function isBackendUnavailable(error) {
  if (!(error instanceof ApiError)) return false
  if (error.status === 0) return true
  if (error.status === 502 || error.status === 503 || error.status === 504) return true
  return (
    error.status === 500 &&
    typeof error.detail === 'string' &&
    /internal server error|econnrefused|proxy/i.test(error.detail)
  )
}

/** Человеческий текст ошибки для показа в интерфейсе. */
export function errorMessage(error, fallback = 'Не удалось выполнить запрос') {
  if (!(error instanceof ApiError)) return fallback
  if (error.status === 0) {
    return 'Не удалось связаться с сервером. Проверьте, что бэкенд запущен.'
  }

  const { detail } = error

  if (typeof detail === 'string' && CODE_MESSAGES[detail]) return CODE_MESSAGES[detail]
  if (typeof detail === 'string' && detail && !/^[A-Z0-9_]+$/.test(detail)) return detail

  if (Array.isArray(detail)) {
    const messages = detail.map((item) => item?.msg).filter(Boolean)
    if (messages.length > 0) return messages.join('; ')
  }

  return STATUS_MESSAGES[error.status] || fallback
}

/**
 * Скачать бинарный файл с бэкенда (например, Excel-отчет организатора).
 * Возвращает { blob, filename }.
 * @param {string} path путь без /api/v1
 */
export async function downloadFile(path) {
  let response

  try {
    response = await fetch(`${API_BASE}${path}`, {
      headers: { Accept: '*/*' },
      credentials: 'include',
    })
  } catch {
    throw new ApiError(0, 'NETWORK')
  }

  if (!response.ok) {
    const text = await response.text()
    let data = null

    if (text) {
      try {
        data = JSON.parse(text)
      } catch {
        data = text
      }
    }

    const detail = data && typeof data === 'object' ? (data.detail ?? data) : data
    throw new ApiError(response.status, detail)
  }

  const blob = await response.blob()
  const disposition = response.headers.get('Content-Disposition') || ''
  const match = disposition.match(/filename="?([^";]+)"?/i)

  return { blob, filename: match?.[1] || 'download.bin' }
}

/** Абсолютный адрес медиафайла из поля вида "/static/uploads/....webp". */
export function mediaUrl(url) {
  if (!url) return null
  if (/^https?:\/\//i.test(url)) return url
  return `${MEDIA_ORIGIN}${url.startsWith('/') ? url : `/${url}`}`
}
