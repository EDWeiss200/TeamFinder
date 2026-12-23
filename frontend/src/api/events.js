import { request } from './client.js'

export function listEvents({ isFeatured, status, page = 1, size = 20, signal } = {}) {
  return request('/events', {
    query: { is_featured: isFeatured, status, page, size },
    signal,
  })
}

export function getEvent(eventId, { signal } = {}) {
  return request(`/events/${encodeURIComponent(eventId)}`, { signal })
}

export function registerForEvent(eventId, customAnswers = {}) {
  return request(`/events/${encodeURIComponent(eventId)}/register`, {
    method: 'POST',
    json: { custom_answers: customAnswers ?? {} },
  })
}

export function listSoloParticipants(
  eventId,
  { specialization, skills, page = 1, size = 50, signal } = {},
) {
  return request(`/events/${encodeURIComponent(eventId)}/solo-participants`, {
    query: { specialization, skills, page, size },
    signal,
  })
}

/**
 * Гарантирует регистрацию пользователя на событии.
 * Если передан customAnswers, отправляет их в анкете.
 * При 400 (например, «уже зарегистрирован») перечитывает событие
 * и проверяет my_registration.
 */
export async function ensureEventRegistration(event, customAnswers) {
  if (!event?.id) throw new Error('Событие не найдено')
  if (event.my_registration) return event.my_registration

  try {
    return await registerForEvent(event.id, customAnswers ?? {})
  } catch (error) {
    if (error?.status === 400) {
      const fresh = await getEvent(event.id)
      if (fresh?.my_registration) return fresh.my_registration
    }

    throw error
  }
}
