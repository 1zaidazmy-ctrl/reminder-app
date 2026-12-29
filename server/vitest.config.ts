import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    environment: 'node',
    // Each file gets its own process, so the in-memory database is isolated.
    pool: 'forks',
    env: {
      NODE_ENV: 'test',
      DATABASE_PATH: ':memory:',
      API_KEY: 'test-key',
      DEFAULT_PROVIDER: 'dry',
      DEFAULT_TIMEZONE: 'Asia/Kolkata',
      SCHEDULER_ENABLED: 'false',
      SEND_THROTTLE_MS: '0',
      SEND_MAX_ATTEMPTS: '3',
      LOG_LEVEL: 'silent',
    },
  },
})
