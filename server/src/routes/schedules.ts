import { and, asc, desc, eq, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { type Schedule, runs, schedules, sends, templates } from '../db/schema.js'
import { env } from '../env.js'
import { HttpError, badRequest, notFound, parse } from '../lib/http.js'
import { newId } from '../lib/ids.js'
import {
  describeRecurrence,
  previewOccurrences,
  validateRecurrence,
} from '../lib/recurrence.js'
import { defaultProviderId, isProviderId } from '../providers/index.js'
import { scheduler } from '../scheduler/engine.js'
import { resolveRecipients, rescheduleNextRun } from '../scheduler/planner.js'
import { zRecurrencePreview, zScheduleCreate, zScheduleUpdate } from './schemas.js'

export async function scheduleRoutes(app: FastifyInstance) {
  /* ---------------------------------------------------------------- list */

  app.get('/v1/schedules', async (req) => {
    const status = (req.query as { status?: string })?.status

    const rows = db
      .select()
      .from(schedules)
      .where(status ? eq(schedules.status, status) : undefined)
      .orderBy(sql`CASE ${schedules.status} WHEN 'active' THEN 0 ELSE 1 END`, schedules.nextRunAt)
      .all()

    return { schedules: rows.map(decorate) }
  })

  /* ----------------------------------------------------------------- get */

  app.get('/v1/schedules/:id', async (req) => {
    const { id } = req.params as { id: string }
    const schedule = db.select().from(schedules).where(eq(schedules.id, id)).get()
    if (!schedule) throw notFound('Schedule')

    const recentRuns = db
      .select()
      .from(runs)
      .where(eq(runs.scheduleId, id))
      .orderBy(desc(runs.scheduledFor))
      .limit(20)
      .all()

    return {
      schedule: decorate(schedule),
      recipients: resolveRecipients(schedule.targets),
      runs: recentRuns,
    }
  })

  /* -------------------------------------------------------------- create */

  app.post('/v1/schedules', async (req, reply) => {
    const input = parse(zScheduleCreate, req.body)

    const template = db
      .select()
      .from(templates)
      .where(eq(templates.id, input.templateId))
      .get()
    if (!template) throw notFound('Template')

    const issues = validateRecurrence(input.recurrence)
    if (issues.length) throw badRequest(issues.join('; '), issues)

    const timezone = input.timezone ?? env.defaultTimezone
    const provider = input.provider ?? defaultProviderId()
    if (!isProviderId(provider)) throw badRequest(`Unknown provider "${provider}"`)

    const startAt = input.startAt ?? Date.now()
    if (input.endAt != null && input.endAt <= startAt) {
      throw badRequest('End date must be after the start date')
    }

    const row: Schedule = {
      id: newId('sch'),
      name: input.name,
      templateId: input.templateId,
      targets: input.targets,
      timezone,
      recurrence: input.recurrence,
      startAt,
      endAt: input.endAt ?? null,
      maxRuns: input.maxRuns ?? null,
      runCount: 0,
      nextRunAt: null,
      lastRunAt: null,
      status: 'active',
      provider,
      vars: input.vars ?? {},
      catchUpPolicy: input.catchUpPolicy,
      graceMinutes: input.graceMinutes,
      throttleMs: input.throttleMs ?? null,
      lastError: null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    db.insert(schedules).values(row).run()
    // `startAt - 1` so a schedule starting right now still fires its first slot.
    const nextRunAt = rescheduleNextRun(row, startAt - 1)

    if (nextRunAt === null) {
      throw badRequest(
        'That recurrence never fires — check the start date, end date and times.',
      )
    }

    reply.code(201)
    return { schedule: decorate({ ...row, nextRunAt }) }
  })

  /* -------------------------------------------------------------- update */

  app.patch('/v1/schedules/:id', async (req) => {
    const { id } = req.params as { id: string }
    const input = parse(zScheduleUpdate, req.body)

    const current = db.select().from(schedules).where(eq(schedules.id, id)).get()
    if (!current) throw notFound('Schedule')

    if (input.recurrence) {
      const issues = validateRecurrence(input.recurrence)
      if (issues.length) throw badRequest(issues.join('; '), issues)
    }
    if (input.templateId) {
      const exists = db
        .select({ id: templates.id })
        .from(templates)
        .where(eq(templates.id, input.templateId))
        .get()
      if (!exists) throw notFound('Template')
    }

    const patch: Record<string, unknown> = { updatedAt: Date.now() }
    for (const key of [
      'name',
      'templateId',
      'targets',
      'timezone',
      'recurrence',
      'startAt',
      'endAt',
      'maxRuns',
      'provider',
      'vars',
      'catchUpPolicy',
      'graceMinutes',
      'throttleMs',
      'status',
    ] as const) {
      if (input[key] !== undefined) patch[key] = input[key]
    }
    // Editing a broken schedule should clear the error banner.
    if (current.status === 'error' && input.status === undefined) patch.status = 'active'

    db.update(schedules).set(patch).where(eq(schedules.id, id)).run()

    const updated = db.select().from(schedules).where(eq(schedules.id, id)).get()!

    // Any change to timing invalidates the pending slot.
    const timingChanged = ['recurrence', 'timezone', 'startAt', 'endAt', 'maxRuns'].some(
      (k) => input[k as keyof typeof input] !== undefined,
    )
    if (timingChanged || updated.status === 'active') {
      rescheduleNextRun(updated, Math.max(Date.now(), updated.startAt) - 1)
    }

    return { schedule: decorate(db.select().from(schedules).where(eq(schedules.id, id)).get()!) }
  })

  /* -------------------------------------------------------------- delete */

  app.delete('/v1/schedules/:id', async (req) => {
    const { id } = req.params as { id: string }
    const row = db.select().from(schedules).where(eq(schedules.id, id)).get()
    if (!row) throw notFound('Schedule')

    db.delete(schedules).where(eq(schedules.id, id)).run()
    return { deleted: true }
  })

  /* ------------------------------------------------------------ lifecycle */

  app.post('/v1/schedules/:id/pause', async (req) => {
    const schedule = mustGet(req)
    db.update(schedules)
      .set({ status: 'paused', updatedAt: Date.now() })
      .where(eq(schedules.id, schedule.id))
      .run()
    return { schedule: decorate({ ...schedule, status: 'paused' }) }
  })

  /**
   * Resuming picks up from *now*: slots that passed while paused are dropped,
   * not replayed. Waking up to a burst of stale reminders would be worse than
   * missing them, and "Run now" covers the case where you do want one sent.
   */
  app.post('/v1/schedules/:id/resume', async (req) => {
    const schedule = mustGet(req)
    db.update(schedules)
      .set({ status: 'active', lastError: null, updatedAt: Date.now() })
      .where(eq(schedules.id, schedule.id))
      .run()

    const next = rescheduleNextRun({ ...schedule, status: 'active' })
    if (next === null) throw badRequest('This schedule has no future runs left')

    return { schedule: decorate({ ...schedule, status: 'active', nextRunAt: next }) }
  })

  /** Sends right now without disturbing the recurrence — the "test" button. */
  app.post('/v1/schedules/:id/run-now', async (req) => {
    const schedule = mustGet(req)
    const result = scheduler.runNow(schedule)

    if (result.total === 0) {
      throw badRequest('No active recipients — add someone to this schedule first')
    }
    return { runId: result.runId, queued: result.total }
  })

  /* ------------------------------------------------------------- preview */

  /** Next fire times for a recurrence the user is still editing. */
  app.post('/v1/schedules/preview', async (req) => {
    const input = parse(zRecurrencePreview, req.body)

    const issues = validateRecurrence(input.recurrence)
    if (issues.length) throw badRequest(issues.join('; '), issues)

    const timezone = input.timezone ?? env.defaultTimezone
    const startAt = input.startAt ?? Date.now()

    const occurrences = previewOccurrences(
      input.recurrence,
      { timezone, startAt, endAt: input.endAt ?? null, after: startAt - 1 },
      input.count,
    )

    return {
      description: describeRecurrence(input.recurrence, timezone),
      timezone,
      occurrences: occurrences.map((ms) => ({
        at: ms,
        iso: new Date(ms).toISOString(),
      })),
    }
  })

  /* --------------------------------------------------------------- runs */

  /** A run id is globally unique, so it does not need the schedule in the path. */
  app.get('/v1/runs/:runId', async (req) => {
    const { runId } = req.params as { runId: string }
    const run = db.select().from(runs).where(eq(runs.id, runId)).get()
    if (!run) throw notFound('Run')

    const schedule = db
      .select({ name: schedules.name, timezone: schedules.timezone })
      .from(schedules)
      .where(eq(schedules.id, run.scheduleId))
      .get()

    const messages = db
      .select()
      .from(sends)
      .where(eq(sends.runId, runId))
      .orderBy(asc(sends.recipientName))
      .all()

    return {
      run,
      sends: messages,
      scheduleName: schedule?.name ?? '(deleted)',
      timezone: schedule?.timezone ?? 'UTC',
    }
  })
}

/* ------------------------------------------------------------- decoration */

/** Adds derived fields the app shows but the table does not store. */
function decorate(schedule: Schedule) {
  let upcoming: number[] = []
  try {
    upcoming =
      schedule.status === 'active'
        ? previewOccurrences(
            schedule.recurrence,
            {
              timezone: schedule.timezone,
              startAt: schedule.startAt,
              endAt: schedule.endAt,
              after: Date.now() - 1,
            },
            3,
          )
        : []
  } catch {
    upcoming = []
  }

  return {
    ...schedule,
    description: describeRecurrence(schedule.recurrence, schedule.timezone),
    upcoming,
    recipientCount:
      (schedule.targets?.recipientIds?.length ?? 0) + (schedule.targets?.groupIds?.length ?? 0),
  }
}

function mustGet(req: { params: unknown }): Schedule {
  const { id } = req.params as { id: string }
  const row = db.select().from(schedules).where(eq(schedules.id, id)).get()
  if (!row) throw notFound('Schedule')
  return row
}
