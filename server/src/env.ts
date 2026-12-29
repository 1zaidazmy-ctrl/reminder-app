import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// Minimal .env loader (no dependency). Values already in process.env win.
function loadDotEnv(file: string) {
  if (!existsSync(file)) return
  for (const rawLine of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith('#')) continue
    const eq = line.indexOf('=')
    if (eq === -1) continue
    const key = line.slice(0, eq).trim()
    let value = line.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    if (process.env[key] === undefined) process.env[key] = value
  }
}

loadDotEnv(resolve(process.cwd(), '.env'))
loadDotEnv(resolve(process.cwd(), 'server/.env'))

function str(key: string, fallback?: string): string {
  const v = process.env[key]
  if (v === undefined || v === '') {
    if (fallback !== undefined) return fallback
    throw new Error(`Missing required environment variable: ${key}`)
  }
  return v
}

function int(key: string, fallback: number): number {
  const v = process.env[key]
  if (v === undefined || v === '') return fallback
  const n = Number.parseInt(v, 10)
  return Number.isFinite(n) ? n : fallback
}

function bool(key: string, fallback: boolean): boolean {
  const v = process.env[key]
  if (v === undefined || v === '') return fallback
  return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase())
}

export const env = {
  nodeEnv: str('NODE_ENV', 'development'),
  isProd: str('NODE_ENV', 'development') === 'production',

  host: str('HOST', '0.0.0.0'),
  port: int('PORT', 4000),

  /** Shared secret the mobile app sends as `Authorization: Bearer <key>`. */
  apiKey: str('API_KEY', 'dev-local-key-change-me'),

  databaseUrl: str('DATABASE_PATH', './data/reminder.db'),

  /** Default timezone for new schedules when the client does not send one. */
  defaultTimezone: str('DEFAULT_TIMEZONE', 'Asia/Kolkata'),

  /** 'cloud' | 'bridge' | 'dry' */
  defaultProvider: str('DEFAULT_PROVIDER', 'dry'),

  scheduler: {
    enabled: bool('SCHEDULER_ENABLED', true),
    tickMs: int('SCHEDULER_TICK_MS', 15_000),
    /** How many recipients are dispatched in parallel. */
    concurrency: int('SEND_CONCURRENCY', 3),
    /** Pause between individual messages, guards against rate limits. */
    throttleMs: int('SEND_THROTTLE_MS', 1_200),
    maxAttempts: int('SEND_MAX_ATTEMPTS', 3),
    /** A run more than this many minutes late is skipped, not fired. */
    defaultGraceMinutes: int('DEFAULT_GRACE_MINUTES', 60),
  },

  cloud: {
    phoneNumberId: process.env.WA_PHONE_NUMBER_ID ?? '',
    accessToken: process.env.WA_ACCESS_TOKEN ?? '',
    apiVersion: str('WA_API_VERSION', 'v23.0'),
    businessAccountId: process.env.WA_BUSINESS_ACCOUNT_ID ?? '',
  },

  bridge: {
    authDir: str('BRIDGE_AUTH_DIR', './data/wa-session'),
    /** Bridge is unofficial; it stays off until explicitly enabled. */
    enabled: bool('BRIDGE_ENABLED', false),
  },

  logLevel: str('LOG_LEVEL', 'info'),
} as const

export type Env = typeof env
