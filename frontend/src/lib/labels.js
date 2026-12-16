// Справочники строго по ParticipantSpecialization из API.
export const SPECIALIZATIONS = [
  { value: 'frontend', label: 'Frontend' },
  { value: 'backend', label: 'Backend' },
  { value: 'mobile', label: 'Мобильная разработка' },
  { value: 'design', label: 'Дизайн' },
  { value: 'ai_ml', label: 'AI/ML' },
  { value: 'management', label: 'Менеджмент' },
  { value: 'qa_devops', label: 'QA/DevOps' },
]

const SPECIALIZATION_LABELS = Object.fromEntries(
  SPECIALIZATIONS.map((item) => [item.value, item.label]),
)

export function specializationLabel(value) {
  if (!value) return 'Участник'
  return SPECIALIZATION_LABELS[value] ?? value
}

const SPECIALIZATION_ROLE_LABELS = {
  frontend: 'Frontend-разработчик',
  backend: 'Backend-разработчик',
  mobile: 'Мобильный разработчик',
  design: 'Дизайнер',
  ai_ml: 'AI/ML-инженер',
  management: 'Менеджер',
  qa_devops: 'QA/DevOps',
}

/** Название роли для карточки профиля: «Дизайнер», «Backend-разработчик». */
export function specializationRoleLabel(value) {
  if (!value) return 'Участник'
  return SPECIALIZATION_ROLE_LABELS[value] ?? value
}

export const STATUS_LABELS = {
  draft: 'Черновик',
  registration: 'Идёт',
  team_lock: 'Команды сформированы',
  submission: 'Сдача проектов',
  finished: 'Завершено',
}

export const FORMAT_LABELS = {
  offline: 'Очно',
  online: 'Онлайн',
  hybrid: 'Гибрид',
}
