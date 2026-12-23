import { downloadFile, request } from './client.js'

function eventPath(eventId, suffix = '') {
  return `/organizer/events/${encodeURIComponent(eventId)}${suffix}`
}

/** Создание мероприятия (доступно роли organizer/admin). */
export function createEvent(payload) {
  return request('/organizer/events', { method: 'POST', json: payload })
}

/** Список мероприятий текущего организатора. */
export function listOrganizerEvents({ status, page = 1, size = 50, signal } = {}) {
  return request('/organizer/events', {
    query: { status, page, size },
    signal,
  })
}

/** Редактирование настроек или статуса мероприятия. */
export function updateEvent(eventId, payload) {
  return request(eventPath(eventId), { method: 'PATCH', json: payload })
}

/** Участники мероприятия с их профилем и текущей командой. */
export function listEventParticipants(
  eventId,
  { page = 1, size = 100, signal } = {},
) {
  return request(eventPath(eventId, '/participants'), {
    query: { page, size },
    signal,
  })
}

/** Сданные проекты мероприятия для жюри. */
export function listEventSubmissions(
  eventId,
  { page = 1, size = 10, signal } = {},
) {
  return request(eventPath(eventId, '/submissions'), {
    query: { page, size },
    signal,
  })
}

/** Запустить умный матчинг одиночек. */
export function runAutoMatch(eventId) {
  return request(eventPath(eventId, '/auto-match'), { method: 'POST' })
}

/** God Mode: принудительно переместить участника в команду или в одиночки. */
export function forceAssign(eventId, { userId, teamId }) {
  return request(eventPath(eventId, '/force-assign'), {
    method: 'POST',
    json: { user_id: userId, team_id: teamId || null },
  })
}

/** Массовая рассылка через Telegram-бота. */
export function broadcastEvent(eventId, { audience = 'all', messageText }) {
  return request(eventPath(eventId, '/broadcast'), {
    method: 'POST',
    json: { audience, message_text: messageText },
  })
}

/** Скачать Excel-отчет мероприятия. */
export async function downloadEventExcel(eventId) {
  const result = await downloadFile(eventPath(eventId, '/export-excel'))
  const filename =
    result?.filename && result.filename !== 'download.bin'
      ? result.filename
      : 'event_report.xlsx'
  return { ...result, filename }
}
