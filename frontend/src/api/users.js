import { request } from './client.js'

export function getMyEvents({ signal } = {}) {
  return request('/users/me/events', { signal })
}

export function updateMe(payload) {
  return request('/users/me', { method: 'PATCH', json: payload })
}

export function changePassword(oldPassword, newPassword) {
  return request('/users/me/change-password', {
    method: 'POST',
    json: { old_password: oldPassword, new_password: newPassword },
  })
}

export function getTelegramBindLink() {
  return request('/users/me/telegram-bind-link', { method: 'POST' })
}

export function getUser(userId, { signal } = {}) {
  return request(`/users/${encodeURIComponent(userId)}`, { signal })
}
