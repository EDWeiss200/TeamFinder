import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Бэкенд локально слушает 127.0.0.1:8001, в Docker Compose: http://localhost:8000.
// Используем 127.0.0.1, а не localhost, чтобы не зависеть от резолва localhost в ::1 (IPv6).
// Прокси избавляет от CORS и позволяет HttpOnly-cookie работать на одном origin.
// Переопределяется через VITE_API_PROXY_TARGET (в .env или переменной окружения).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = (env.VITE_API_PROXY_TARGET || 'http://127.0.0.1:8001').replace(/\/+$/, '')

  const proxy = {
    '/api': { target: apiTarget, changeOrigin: true },
    '/static': { target: apiTarget, changeOrigin: true },
  }

  return {
    plugins: [react()],
    server: { proxy },
    preview: { proxy },
  }
})
