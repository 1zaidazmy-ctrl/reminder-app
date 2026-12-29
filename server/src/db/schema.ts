import { sql } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core'

/* ---------------------------------------------------------------- helpers */

const id = () => text('id').primaryKey()
const created = () => integer('created_at').notNull().default(sql`(unixepoch() * 1000)`)
const updated = () => integer('updated_at').notNull().default(sql`(unixepoch() * 1000)`)

/* ------------------------------------------------------------- recipients */

export const recipients = sqliteTable(
  'recipients',
  {
    id: id(),
    name: text('name').notNull(),
    /** Always stored E.164, e.g. +919876543210 */
    phone: text('phone').notNull(),
    notes: text('notes'),
    /** Per-recipient custom variables, available as {{custom.key}} */
    vars: text('vars', { mode: 'json' }).$type<Record<string, string>>().notNull().default({}),
    archived: integer('archived').notNull().default(0),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [uniqueIndex('recipients_phone_uq').on(t.phone)],
)

/* ----------------------------------------------------------------- groups */

export const groups = sqliteTable('groups', {
  id: id(),
  name: text('name').notNull(),
  description: text('description'),
  createdAt: created(),
  updatedAt: updated(),
})

export const groupMembers = sqliteTable(
  'group_members',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    recipientId: text('recipient_id')
      .notNull()
      .references(() => recipients.id, { onDelete: 'cascade' }),
  },
  (t) => [primaryKey({ columns: [t.groupId, t.recipientId] })],
)

/* -------------------------------------------------------------- templates */

export const templates = sqliteTable('templates', {
  id: id(),
  name: text('name').notNull(),
  description: text('description'),
  /** Free-form body with {{tokens}}. Used by the bridge provider and previews. */
  body: text('body').notNull(),
  /** Meta-approved template name, required by the Cloud API provider. */
  cloudTemplateName: text('cloud_template_name'),
  cloudLanguage: text('cloud_language').notNull().default('en_US'),
  /**
   * Expressions filling the approved template's positional {{1}}, {{2}}...
   * Each entry is rendered by the same variable engine as `body`.
   */
  cloudBodyParams: text('cloud_body_params', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default([]),
  cloudHeaderParams: text('cloud_header_params', { mode: 'json' })
    .$type<string[]>()
    .notNull()
    .default([]),
  createdAt: created(),
  updatedAt: updated(),
})

/* -------------------------------------------------------------- schedules */

export type Targets = { recipientIds: string[]; groupIds: string[] }

export type Recurrence =
  | { type: 'once' }
  | { type: 'interval'; every: number; unit: 'minutes' | 'hours' | 'days' }
  | { type: 'daily'; times: string[]; interval?: number }
  | { type: 'weekly'; times: string[]; weekdays: number[]; interval?: number }
  | { type: 'monthly'; times: string[]; daysOfMonth: number[]; interval?: number }
  | { type: 'cron'; expression: string }

export const schedules = sqliteTable(
  'schedules',
  {
    id: id(),
    name: text('name').notNull(),
    templateId: text('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'restrict' }),
    targets: text('targets', { mode: 'json' })
      .$type<Targets>()
      .notNull()
      .default({ recipientIds: [], groupIds: [] }),
    /** IANA zone. All recurrence maths happen in this zone (DST-correct). */
    timezone: text('timezone').notNull(),
    recurrence: text('recurrence', { mode: 'json' }).$type<Recurrence>().notNull(),
    startAt: integer('start_at').notNull(),
    endAt: integer('end_at'),
    maxRuns: integer('max_runs'),
    runCount: integer('run_count').notNull().default(0),
    nextRunAt: integer('next_run_at'),
    lastRunAt: integer('last_run_at'),
    /** active | paused | completed | error */
    status: text('status').notNull().default('active'),
    /** cloud | bridge | dry */
    provider: text('provider').notNull(),
    /** Schedule-level custom variables, available as {{custom.key}} */
    vars: text('vars', { mode: 'json' }).$type<Record<string, string>>().notNull().default({}),
    /** skip | fire — what to do with a run that is overdue past the grace window. */
    catchUpPolicy: text('catch_up_policy').notNull().default('skip'),
    graceMinutes: integer('grace_minutes').notNull().default(60),
    throttleMs: integer('throttle_ms'),
    lastError: text('last_error'),
    createdAt: created(),
    updatedAt: updated(),
  },
  (t) => [
    index('schedules_due_idx').on(t.status, t.nextRunAt),
    index('schedules_template_idx').on(t.templateId),
  ],
)

/* ------------------------------------------------------------------- runs */

export const runs = sqliteTable(
  'runs',
  {
    id: id(),
    scheduleId: text('schedule_id')
      .notNull()
      .references(() => schedules.id, { onDelete: 'cascade' }),
    /** The wall-clock instant this run was meant to fire. */
    scheduledFor: integer('scheduled_for').notNull(),
    /** 1-based occurrence number, exposed to templates as {{n}} */
    occurrence: integer('occurrence').notNull(),
    startedAt: integer('started_at'),
    finishedAt: integer('finished_at'),
    /** pending | running | done | partial | failed | skipped */
    status: text('status').notNull().default('pending'),
    total: integer('total').notNull().default(0),
    sent: integer('sent').notNull().default(0),
    failed: integer('failed').notNull().default(0),
    /** Manual runs fire immediately and never advance the schedule. */
    manual: integer('manual').notNull().default(0),
    error: text('error'),
    createdAt: created(),
  },
  (t) => [
    index('runs_schedule_idx').on(t.scheduleId, t.scheduledFor),
    // Partial: only automatic runs are deduped per slot, manual runs may repeat.
    uniqueIndex('runs_schedule_slot_uq')
      .on(t.scheduleId, t.scheduledFor)
      .where(sql`manual = 0`),
  ],
)

/* ------------------------------------------------------------------ sends */

export const sends = sqliteTable(
  'sends',
  {
    id: id(),
    runId: text('run_id')
      .notNull()
      .references(() => runs.id, { onDelete: 'cascade' }),
    scheduleId: text('schedule_id')
      .notNull()
      .references(() => schedules.id, { onDelete: 'cascade' }),
    recipientId: text('recipient_id').references(() => recipients.id, { onDelete: 'set null' }),
    recipientName: text('recipient_name').notNull(),
    phone: text('phone').notNull(),
    /** Fully rendered message, stored so history shows exactly what went out. */
    body: text('body').notNull(),
    /** queued | sent | failed | skipped */
    status: text('status').notNull().default('queued'),
    attempts: integer('attempts').notNull().default(0),
    /** Backoff gate: the dispatcher ignores a send until this instant. */
    nextAttemptAt: integer('next_attempt_at'),
    provider: text('provider').notNull(),
    providerMessageId: text('provider_message_id'),
    error: text('error'),
    scheduledFor: integer('scheduled_for').notNull(),
    sentAt: integer('sent_at'),
    createdAt: created(),
  },
  (t) => [
    index('sends_run_idx').on(t.runId),
    index('sends_schedule_idx').on(t.scheduleId, t.scheduledFor),
    index('sends_status_idx').on(t.status, t.nextAttemptAt),
  ],
)

/* --------------------------------------------------------------- settings */

export const settings = sqliteTable('settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<unknown>(),
  updatedAt: updated(),
})

export type Recipient = typeof recipients.$inferSelect
export type Group = typeof groups.$inferSelect
export type Template = typeof templates.$inferSelect
export type Schedule = typeof schedules.$inferSelect
export type Run = typeof runs.$inferSelect
export type Send = typeof sends.$inferSelect
