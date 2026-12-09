import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '')
  return {
    devtools: {
      apply: 'serve',
    },
    plugins: [react()],
    server: {
      // In development the app calls /api/v1 on its own origin and Vite forwards it to Django,
      // so no CORS is involved. Set VITE_API_BASE_URL to call the API directly instead.
      proxy: {
        '/api': { target: env.VITE_API_PROXY_TARGET || 'http://localhost:8000', changeOrigin: true },
      },
    },
  }
})
