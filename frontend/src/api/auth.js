import { request } from './client.js'

export function login(email, password) {
  return request('/auth/jwt/login', {
    method: 'POST',
    form: { username: email, password },
  })
}

export function register(payload) {
  return request('/auth/register', { method: 'POST', json: payload })
}

export function logout() {
  return request('/auth/jwt/logout', { method: 'POST' })
}

export function me() {
  return request('/users/me')
}
