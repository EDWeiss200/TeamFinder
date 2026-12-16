const MONTHS_GENITIVE = [
  'января',
  'февраля',
  'марта',
  'апреля',
  'мая',
  'июня',
  'июля',
  'августа',
  'сентября',
  'октября',
  'ноября',
  'декабря',
]

const MONTHS_NOMINATIVE = [
  'январь',
  'февраль',
  'март',
  'апрель',
  'май',
  'июнь',
  'июль',
  'август',
  'сентябрь',
  'октябрь',
  'ноябрь',
  'декабрь',
]

function toDate(value) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function pad(value) {
  return String(value).padStart(2, '0')
}

/** «23 — 30 октября» или «28 октября — 2 ноября». */
export function formatDateRange(start, end) {
  const from = toDate(start)
  const to = toDate(end)

  if (!from && !to) return '—'
  if (!from) return `${to.getDate()} ${MONTHS_GENITIVE[to.getMonth()]}`
  if (!to) return `${from.getDate()} ${MONTHS_GENITIVE[from.getMonth()]}`

  if (from.getFullYear() === to.getFullYear() && from.getMonth() === to.getMonth()) {
    return `${from.getDate()} — ${to.getDate()} ${MONTHS_GENITIVE[to.getMonth()]}`
  }

  return `${from.getDate()} ${MONTHS_GENITIVE[from.getMonth()]} — ${to.getDate()} ${MONTHS_GENITIVE[to.getMonth()]}`
}

/** «23 октября - 02:00» — как в макете карточек фактов. */
export function formatDateTime(value) {
  const date = toDate(value)
  if (!date) return '—'

  return `${date.getDate()} ${MONTHS_GENITIVE[date.getMonth()]} - ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** «октябрь 2026». */
export function formatMonthYear(value) {
  const date = toDate(value)
  if (!date) return ''

  return `${MONTHS_NOMINATIVE[date.getMonth()]} ${date.getFullYear()}`
}
