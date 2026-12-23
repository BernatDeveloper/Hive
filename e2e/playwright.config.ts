import { defineConfig } from '@playwright/test'

// Puertos propios (no 3001/5173): las pruebas nunca tocan tu servidor de
// desarrollo ni tu hive.db.
const SERVER_PORT = 3101
const CLIENT_PORT = 5273

export default defineConfig({
  testDir: './tests',
  // Un solo servidor y una sola base de datos: en serie.
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${CLIENT_PORT}`,
    // E2E_CHANNEL=chrome usa el Chrome instalado en vez del Chromium de Playwright.
    channel: process.env.E2E_CHANNEL || undefined,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'node start-server.mjs',
      url: `http://localhost:${SERVER_PORT}/health`,
      env: { PORT: String(SERVER_PORT) },
      reuseExistingServer: false,
    },
    {
      command: `pnpm dev --port ${CLIENT_PORT} --strictPort`,
      cwd: '../client',
      url: `http://localhost:${CLIENT_PORT}`,
      env: { VITE_SOCKET_URL: `http://localhost:${SERVER_PORT}` },
      reuseExistingServer: false,
    },
  ],
})
