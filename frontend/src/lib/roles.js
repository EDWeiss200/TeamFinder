export const ORGANIZER_ROLES = ['organizer', 'admin']

/** Может ли пользователь пользоваться панелью организатора. */
export function isOrganizer(user) {
  return Boolean(user && (user.is_superuser || ORGANIZER_ROLES.includes(user.role)))
}

/** Куда направить пользователя после входа по умолчанию. */
export function defaultRouteFor(user) {
  return isOrganizer(user) ? '/organizer' : '/'
}

export const ROLE_LABELS = {
  participant: 'Участник',
  organizer: 'Организатор',
  admin: 'Администратор',
}

export function roleLabel(user) {
  if (!user) return ''
  if (user.is_superuser && user.role !== 'admin') return 'Супер-администратор'
  return ROLE_LABELS[user.role] ?? 'Участник'
}
