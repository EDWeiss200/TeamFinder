// Демо-данные: показываются, только если бэкенд недоступен.
// Когда API отвечает, интерфейс работает с реальными событиями и командами.

const DEMO_DESCRIPTION = `Всероссийский хакатон «Открой#Моспром» — это масштабное соревнование для разработчиков, инженеров и дизайнеров, направленное на создание инновационных цифровых продуктов для промышленности Москвы. Участникам предстоит решать реальные отраслевые кейсы в сферах аддитивных технологий, искусственного интеллекта, HR и промышленной безопасности от ведущих предприятий.

**💡 Что тебя ждет:**

- Работа над реальными задачами от топ-предприятий Москвы (ЛАССАРД, Очаково, ПОЛИПЛАСТИК, LinQ и др.).
- Возможность пилотирования лучшего решения Департаментом инвестиционной и промышленной политики города Москвы.
- Нетворкинг с экспертами индустрии и шанс получить приглашение на работу или оплачиваемую стажировку в ведущих компаниях.
- Участие в образовательных лекциях, питч-прожарках презентаций и сайд-квестах от партнеров мероприятия.

**🏛 Основные этапы и формат:**

- до 12:00 (мск) 21 октября 2026 года — регистрация, формирование команд и выбор кейса.
- 23–30 октября 2026 года — основная часть хакатона в гибридном формате: онлайн или офлайн в Конгресс-центре «Печатники» с чекпоинтами.
- до 10:00 (мск) 30 октября 2026 года — дедлайн загрузки готовых решений и артефактов (код, презентация, тизер, демо-видео).
- 30 октября 2026 года — онлайн-защита решений перед жюри и торжественная церемония награждения победителей.`

const DEMO_BASE = {
  short_description: 'Ежегодный хакатон по веб-сервисам и AI.',
  organizer_name: 'СФУ ИКИТ',
  organizer_id: 'demo-organizer',
  status: 'registration',
  format: 'hybrid',
  tags: ['Хакатон', 'Веб разработка', 'Дизайн'],
  banner_url: null,
  theme_color: '#0039c7',
  is_public: true,
  is_featured: true,
  invite_code: 'ohack2026',
  min_team_size: 3,
  max_team_size: 5,
  registration_start: '2026-08-17T12:00:00+03:00',
  registration_end: '2026-10-21T19:00:00+03:00',
  event_start: '2026-10-23T10:00:00+03:00',
  submission_deadline: '2026-10-30T10:00:00+03:00',
  event_end: '2026-10-30T12:00:00+03:00',
  created_at: '2026-08-01T00:00:00+03:00',
  description_md: DEMO_DESCRIPTION,
  custom_fields_schema: [],
  my_registration: null,
}

export const demoEvent = {
  ...DEMO_BASE,
  id: 'demo-ohack2026',
  title: 'О! Хакатон',
}

function makeDemoCard(id, title) {
  return {
    ...DEMO_BASE,
    id,
    title,
    is_featured: false,
  }
}

// Карточки «Все события» на главной, как в макете.
export const demoHomeEvents = [
  makeDemoCard('demo-yandex-1', 'Yandex Cup 2026'),
  makeDemoCard('demo-yandex-2', 'Yandex Cup 2026'),
  makeDemoCard('demo-yandex-3', 'Yandex Cup 2026'),
  makeDemoCard('demo-yandex-4', 'Yandex Cup 2026'),
]

const DEMO_EVENTS_BY_ID = new Map(
  [demoEvent, ...demoHomeEvents].map((event) => [event.id, event]),
)

export function resolveDemoEvent(eventId) {
  if (eventId && DEMO_EVENTS_BY_ID.has(eventId)) return DEMO_EVENTS_BY_ID.get(eventId)
  return demoEvent
}

const DEMO_MEMBERS = [
  {
    user_id: 'demo-member-1',
    full_name: 'Анна Смирнова',
    nickname: null,
    avatar_url: null,
    is_captain: true,
    specializations: ['design'],
    skills: ['Figma', 'UX'],
    telegram_username: null,
    joined_team_at: '2026-10-01T12:00:00+03:00',
  },
  {
    user_id: 'demo-member-2',
    full_name: 'Иван Петров',
    nickname: null,
    avatar_url: null,
    is_captain: false,
    specializations: ['management'],
    skills: ['Product'],
    telegram_username: null,
    joined_team_at: '2026-10-02T12:00:00+03:00',
  },
  {
    user_id: 'demo-member-3',
    full_name: 'Мария Козлова',
    nickname: null,
    avatar_url: null,
    is_captain: false,
    specializations: ['management'],
    skills: ['Analytics'],
    telegram_username: null,
    joined_team_at: '2026-10-03T12:00:00+03:00',
  },
]

export const demoTeams = Array.from({ length: 4 }, (_, index) => ({
  id: `demo-team-${index + 1}`,
  event_id: demoEvent.id,
  name: 'Drill Flex',
  description: 'Разрабатываем сервис для поиска тиммейтов',
  captain_id: DEMO_MEMBERS[0].user_id,
  max_members: 5,
  needed_roles: ['frontend', 'backend'],
  existing_roles: ['design', 'management'],
  members_count: DEMO_MEMBERS.length,
  members: DEMO_MEMBERS,
  allow_auto_match: true,
  created_at: '2026-10-01T12:00:00+03:00',
}))
