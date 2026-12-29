import { and, eq, inArray } from 'drizzle-orm'
import { db } from '../db/index.js'
import {
  type Recipient,
  type Schedule,
  groupMembers,
  recipients,
  runs,
  schedules,
  sends,
  templates,
} from '../db/schema.js'
import { compose } from '../lib/compose.js'
import { newId } from '../lib/ids.js'
import { logger } from '../lib/logger.js'
import { nextOccurrence } from '../lib/recurrence.js'

/* -------------------------------------------------------------- targeting */

/** Everyone a schedule targets: direct recipients plus every group member. */
export function resolveRecipients(targets: Schedule['targets']): Recipient[] {
  const ids = new Set<string>(targets?.recipientIds ?? [])

  const groupIds = targets?.groupIds ?? []
  if (groupIds.length > 0) {
    const members = db
      .select({ recipientId: groupMembers.recipientId })
      .from(groupMembers)
      .where(inArray(groupMembers.groupId, groupIds))
      .all()
    for (const m of members) ids.add(m.recipientId)
  }

  if (ids.size === 0) return []

  return db
    .select()
    .from(recipients)
    .where(and(inArray(recipients.id, [...ids]), eq(recipients.archived, 0)))
    .all()
}

/* ---------------------------------------------------------------- results */

export type MaterializeOutcome =
  | { kind: 'created'; runId: string; total: number }
  | { kind: 'skipped'; runId: string; reason: string }
  | { kind: 'duplicate' }
  | { kind: 'no-recipients'; runId: string }

/* ----------------------------------------------------------- materialize  */

/**
 * Turns one due slot into a run row plus one queued send per recipient.
 *
 * Message text is rendered here, at fire time, and stored on the send row —
 * so history shows precisely what went out, and a retry never re-renders
 * against a different clock.
 */
export function materializeRun(
  schedule: Schedule,
  scheduledFor: number,
  opts: { manual?: boolean; now?: number } = {},
): MaterializeOutcome {
  const manual = opts.manual ?? false
  const now = opts.now ?? Date.now()

  const template = db.select().from(templates).where(eq(templates.id, schedule.templateId)).get()
  if (!template) {
    throw new Error(`Schedule "${schedule.name}" points at a template that no longer exists`)
  }

  const lateBy = now - scheduledFor
  const graceMs = schedule.graceMinutes * 60_000
  const tooLate = !manual && schedule.catchUpPolicy === 'skip' && lateBy > graceMs

  const people = manual || !tooLate ? resolveRecipients(schedule.targets) : []
  const runId = newId('run')

  const result = db.transaction((tx): MaterializeOutcome => {
    try {
      tx.insert(runs)
        .values({
          id: runId,
          scheduleId: schedule.id,
          scheduledFor,
          occurrence: schedule.runCount + 1,
          manual: manual ? 1 : 0,
          status: tooLate ? 'skipped' : people.length === 0 ? 'done' : 'running',
          startedAt: now,
          finishedAt: tooLate || people.length === 0 ? now : null,
          total: people.length,
          error: tooLate
            ? `Missed by ${Math.round(lateBy / 60_000)} min (grace is ${schedule.graceMinutes} min)`
            : null,
        })
        .run()
    } catch (err) {
      // Unique index on (schedule_id, scheduled_for) — another tick got here first.
      if (String(err).includes('UNIQUE')) return { kind: 'duplicate' }
      throw err
    }

    if (tooLate) {
      logger.warn(
        { schedule: schedule.name, lateBy: Math.round(lateBy / 1000) },
        'Skipping overdue run',
      )
      return { kind: 'skipped', runId, reason: 'overdue' }
    }

    if (people.length === 0) {
      logger.warn({ schedule: schedule.name }, 'Run had no active recipients')
      return { kind: 'no-recipients', runId }
    }

    const rows = people.map((person) => {
      const message = compose({
        template,
        recipient: { name: person.name, phone: person.phone, vars: person.vars },
        timezone: schedule.timezone,
        at: scheduledFor,
        occurrence: schedule.runCount + 1,
        vars: schedule.vars,
      })

      return {
        id: newId('snd'),
        runId,
        scheduleId: schedule.id,
        recipientId: person.id,
        recipientName: person.name,
        phone: person.phone,
        body: message.body,
        status: 'queued' as const,
        provider: schedule.provider,
        scheduledFor,
      }
    })

    tx.insert(sends).values(rows).run()
    return { kind: 'created', runId, total: rows.length }
  })

  return result
}

/* -------------------------------------------------------------- advancing */

/** Moves a schedule to its next slot, completing it when there is none left. */
export function advanceSchedule(schedule: Schedule, firedAt: number): Schedule {
  const runCount = schedule.runCount + 1
  const exhausted = schedule.maxRuns != null && runCount >= schedule.maxRuns

  const next = exhausted
    ? null
    : nextOccurrence(schedule.recurrence, {
        timezone: schedule.timezone,
        startAt: schedule.startAt,
        endAt: schedule.endAt,
        after: firedAt,
      })

  const patch = {
    runCount,
    lastRunAt: firedAt,
    nextRunAt: next,
    status: next === null ? ('completed' as const) : schedule.status,
    updatedAt: Date.now(),
  }

  db.update(schedules).set(patch).where(eq(schedules.id, schedule.id)).run()
  return { ...schedule, ...patch }
}

/** Recomputes `nextRunAt` after an edit, or on boot for a schedule that lost it. */
export function rescheduleNextRun(schedule: Schedule, from = Date.now()): number | null {
  const after = Math.max(from, schedule.lastRunAt ?? 0)
  const next = nextOccurrence(schedule.recurrence, {
    timezone: schedule.timezone,
    startAt: schedule.startAt,
    endAt: schedule.endAt,
    after,
  })

  db.update(schedules)
    .set({
      nextRunAt: next,
      status: next === null && schedule.status === 'active' ? 'completed' : schedule.status,
      updatedAt: Date.now(),
    })
    .where(eq(schedules.id, schedule.id))
    .run()

  return next
}
