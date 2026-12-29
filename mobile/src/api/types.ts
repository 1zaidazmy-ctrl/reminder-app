export type ProviderId = 'cloud' | 'bridge' | 'dry'

export type ScheduleStatus = 'active' | 'paused' | 'completed' | 'error'
export type SendStatus = 'queued' | 'sent' | 'failed' | 'skipped'
export type RunStatus = 'pending' | 'running' | 'done' | 'partial' | 'failed' | 'skipped'

export interface Recipient {
  id: string
  name: string
  phone: string
  notes: string | null
  vars: Record<string, string>
  archived: number
  createdAt: number
  updatedAt: number
}

export interface Group {
  id: string
  name: string
  description: string | null
  memberCount?: number
  createdAt: number
  updatedAt: number
}

export interface Template {
  id: string
  name: string
  description: string | null
  body: string
  cloudTemplateName: string | null
  cloudLanguage: string
  cloudBodyParams: string[]
  cloudHeaderParams: string[]
  tokens?: string[]
  scheduleCount?: number
  createdAt: number
  updatedAt: number
}

export type Recurrence =
  | { type: 'once' }
  | { type: 'interval'; every: number; unit: 'minutes' | 'hours' | 'days' }
  | { type: 'daily'; times: string[]; interval?: number }
  | { type: 'weekly'; times: string[]; weekdays: number[]; interval?: number }
  | { type: 'monthly'; times: string[]; daysOfMonth: number[]; interval?: number }
  | { type: 'cron'; expression: string }

export type RecurrenceType = Recurrence['type']

export interface Targets {
  recipientIds: string[]
  groupIds: string[]
}

export interface Schedule {
  id: string
  name: string
  templateId: string
  targets: Targets
  timezone: string
  recurrence: Recurrence
  startAt: number
  endAt: number | null
  maxRuns: number | null
  runCount: number
  nextRunAt: number | null
  lastRunAt: number | null
  status: ScheduleStatus
  provider: ProviderId
  vars: Record<string, string>
  catchUpPolicy: 'skip' | 'fire'
  graceMinutes: number
  throttleMs: number | null
  lastError: string | null
  createdAt: number
  updatedAt: number
  /** Server-derived */
  description: string
  upcoming: number[]
  recipientCount: number
}

export interface Run {
  id: string
  scheduleId: string
  scheduledFor: number
  occurrence: number
  startedAt: number | null
  finishedAt: number | null
  status: RunStatus
  total: number
  sent: number
  failed: number
  manual: number
  error: string | null
}

export interface Send {
  id: string
  runId: string
  scheduleId: string
  recipientId: string | null
  recipientName: string
  phone: string
  body: string
  status: SendStatus
  attempts: number
  provider: ProviderId
  providerMessageId: string | null
  error: string | null
  scheduledFor: number
  sentAt: number | null
  scheduleName?: string
}

export interface ProviderStatus {
  id: ProviderId
  label: string
  configured: boolean
  connected: boolean
  detail?: string
  qr?: string | null
  account?: { name?: string; phone?: string }
  requiresApprovedTemplates: boolean
}

export interface VariableDoc {
  token: string
  label: string
  group: 'date' | 'recipient' | 'run' | 'custom'
  example: string
  supportsOffset: boolean
}

export interface PreviewResult {
  text: string
  missing: string[]
  unknown: string[]
  tokens: string[]
  issues: string[]
  renderedAt: string
  timezone: string
  cloudBodyParams: string[]
  characterCount: number
}

export interface Stats {
  schedules: { total: number; active: number; paused: number; error: number }
  recipients: number
  templates: number
  messages: { queued: number; sent24h: number; sent7d: number; failed7d: number }
  upcoming: { id: string; name: string; nextRunAt: number; timezone: string }[]
}

export interface ServerMeta {
  service: string
  version: string
  defaultTimezone: string
  defaultProvider: ProviderId
  serverTime: number
  serverTimezone: string
  limits: { bodyMaxLength: number; minIntervalMinutes: number; maxAttempts: number }
}
