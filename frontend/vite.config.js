import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// Бэкенд локально: http://localhost:8001, в Docker Compose: http://localhost:8000.
// Прокси избавляет от CORS и позволяет HttpOnly-cookie работать на одном origin.
// Переопределяется через VITE_API_PROXY_TARGET (в .env или переменной окружения).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiTarget = env.VITE_API_PROXY_TARGET || 'http://localhost:8001'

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
