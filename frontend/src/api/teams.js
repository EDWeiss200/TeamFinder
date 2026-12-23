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

export function updateTeam(teamId, payload) {
  return request(`/teams/${encodeURIComponent(teamId)}`, {
    method: 'PATCH',
    json: payload,
  })
}

export function regenerateInviteToken(teamId) {
  return request(`/teams/${encodeURIComponent(teamId)}/regenerate-token`, {
    method: 'POST',
  })
}

export function joinByInviteToken(token) {
  return request(`/teams/join-by-token/${encodeURIComponent(token)}`, {
    method: 'POST',
  })
}

export function leaveTeam(teamId) {
  return request(`/teams/${encodeURIComponent(teamId)}/leave`, {
    method: 'POST',
  })
}

export function kickTeamMember(teamId, userId) {
  return request(
    `/teams/${encodeURIComponent(teamId)}/members/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  )
}

export function applyToTeam(teamId, payload = {}) {
  return request(`/teams/${encodeURIComponent(teamId)}/apply`, {
    method: 'POST',
    json: payload,
  })
}

export function inviteUserToTeam(teamId, userId, payload = {}) {
  return request(
    `/teams/${encodeURIComponent(teamId)}/invite/${encodeURIComponent(userId)}`,
    {
      method: 'POST',
      json: payload,
    },
  )
}

export function listMyRequests(eventId, { signal } = {}) {
  return request(`/events/${encodeURIComponent(eventId)}/my-requests`, { signal })
}

export function captainApproveRequest(requestId) {
  return request(`/team-requests/${encodeURIComponent(requestId)}/captain-approve`, {
    method: 'POST',
  })
}

export function userConfirmRequest(requestId) {
  return request(`/team-requests/${encodeURIComponent(requestId)}/user-confirm`, {
    method: 'POST',
  })
}

export function rejectRequest(requestId) {
  return request(`/team-requests/${encodeURIComponent(requestId)}/reject`, {
    method: 'POST',
  })
}
