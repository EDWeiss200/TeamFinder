import { request } from './client.js'

/** Создание мероприятия (доступно роли organizer/admin). */
export function createEvent(payload) {
  return request('/organizer/events', { method: 'POST', json: payload })
}
