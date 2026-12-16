import { request } from './client.js'

export function listTeams(
  eventId,
  { neededRole, hasFreeSlots, page = 1, size = 100, signal } = {},
) {
  return request(`/events/${encodeURIComponent(eventId)}/teams`, {
    query: { needed_role: neededRole, has_free_slots: hasFreeSlots, page, size },
    signal,
  })
}

export function getTeam(teamId, { signal } = {}) {
  return request(`/teams/${encodeURIComponent(teamId)}`, { signal })
}

export function createTeam(eventId, payload) {
  return request(`/events/${encodeURIComponent(eventId)}/teams`, {
    method: 'POST',
    json: payload,
  })
}

export function applyToTeam(teamId, payload = {}) {
  return request(`/teams/${encodeURIComponent(teamId)}/apply`, {
    method: 'POST',
    json: payload,
  })
}

export function listMyRequests(eventId, { signal } = {}) {
  return request(`/events/${encodeURIComponent(eventId)}/my-requests`, { signal })
}
