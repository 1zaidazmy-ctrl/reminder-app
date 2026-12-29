import { and, asc, eq, inArray, isNull, lte, or, sql } from 'drizzle-orm'
import { db } from '../db/index.js'
import { type Send, runs, schedules, sends, templates } from '../db/schema.js'
import { env } from '../env.js'
import { logger } from '../lib/logger.js'
import { getProvider } from '../providers/index.js'
import { ProviderError, type WhatsAppProvider } from '../providers/types.js'

/**
 * Takes queued sends and actually delivers them.
 *
 * Throttling is a correctness feature, not a nicety: bursts of identical
 * messages are the single fastest way to get a WhatsApp number flagged. The
 * bridge provider is additionally pinned to one message at a time.
 */

const BATCH_SIZE = 200

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** 1st retry ~30s later, then 2m, then 8m — with jitter to avoid thundering herds. */
function backoffMs(attempt: number): number {
  const base = 30_000 * 4 ** (attempt - 1)
  const jitter = Math.random() * 0.3 * base
  return Math.min(30 * 60_000, base + jitter)
}

/* ------------------------------------------------------------------ query */

export function claimPendingSends(now = Date.now(), limit = BATCH_SIZE): Send[] {
  return db
    .select()
    .from(sends)
    .where(
      and(
        eq(sends.status, 'queued'),
        or(isNull(sends.nextAttemptAt), lte(sends.nextAttemptAt, now)),
      ),
    )
    .orderBy(asc(sends.scheduledFor), asc(sends.id))
    .limit(limit)
    .all()
}

/* --------------------------------------------------------------- dispatch */

export async function dispatchPending(now = Date.now()): Promise<{ sent: number; failed: number }> {
  const pending = claimPendingSends(now)
  if (pending.length === 0) return { sent: 0, failed: 0 }

  const byProvider = new Map<string, Send[]>()
  for (const s of pending) {
    const list = byProvider.get(s.provider) ?? []
    list.push(s)
    byProvider.set(s.provider, list)
  }

  const tally = { sent: 0, failed: 0 }

  await Promise.all(
    [...byProvider.entries()].map(async ([providerId, list]) => {
      let provider: WhatsAppProvider
      try {
        provider = getProvider(providerId)
      } catch (err) {
        for (const item of list) finalizeFailure(item, err as Error, true)
        tally.failed += list.length
        return
      }

      // The unofficial bridge never runs messages in parallel.
      const parallel = providerId === 'bridge' ? 1 : Math.max(1, env.scheduler.concurrency)
      let cursor = 0

      const worker = async () => {
        while (cursor < list.length) {
          const item = list[cursor++]!
          const ok = await deliver(provider, item)
          if (ok) tally.sent++
          else tally.failed++
          await sleep(throttleFor(item))
        }
      }

      await Promise.all(Array.from({ length: parallel }, worker))
    }),
  )

  finalizeRuns()
  return tally
}

function throttleFor(send: Send): number {
  const schedule = db
    .select({ throttleMs: schedules.throttleMs })
    .from(schedules)
    .where(eq(schedules.id, send.scheduleId))
    .get()
  return schedule?.throttleMs ?? env.scheduler.throttleMs
}

/* ---------------------------------------------------------------- deliver */

async function deliver(provider: WhatsAppProvider, send: Send): Promise<boolean> {
  const attempt = send.attempts + 1

  try {
    const result = await sendVia(provider, send)

    db.update(sends)
      .set({
        status: 'sent',
        attempts: attempt,
        providerMessageId: result.messageId,
        sentAt: Date.now(),
        error: null,
        nextAttemptAt: null,
      })
      .where(eq(sends.id, send.id))
      .run()

    db.update(runs)
      .set({ sent: sql`${runs.sent} + 1` })
      .where(eq(runs.id, send.runId))
      .run()

    logger.info({ to: send.phone, provider: provider.id, id: result.messageId }, 'Message sent')
    return true
  } catch (err) {
    const error = err as Error
    const retryable = err instanceof ProviderError ? err.retryable : true
    const exhausted = attempt >= env.scheduler.maxAttempts

    if (retryable && !exhausted) {
      const wait = backoffMs(attempt)
      db.update(sends)
        .set({
          attempts: attempt,
          error: error.message,
          nextAttemptAt: Date.now() + wait,
        })
        .where(eq(sends.id, send.id))
        .run()

      logger.warn(
        { to: send.phone, attempt, retryInMs: Math.round(wait), err: error.message },
        'Send failed, will retry',
      )
      return false
    }

    finalizeFailure({ ...send, attempts: attempt }, error, false)
    return false
  }
}

async function sendVia(provider: WhatsAppProvider, send: Send) {
  // The Cloud API needs a Meta-approved template for anything outside the
  // 24-hour service window, which recurring reminders always are.
  if (provider.id === 'cloud' && provider.sendTemplate) {
    const schedule = db
      .select({ templateId: schedules.templateId, timezone: schedules.timezone })
      .from(schedules)
      .where(eq(schedules.id, send.scheduleId))
      .get()

    const template = schedule
      ? db.select().from(templates).where(eq(templates.id, schedule.templateId)).get()
      : undefined

    if (template?.cloudTemplateName) {
      const { compose } = await import('../lib/compose.js')
      const rendered = compose({
        template,
        recipient: { name: send.recipientName, phone: send.phone },
        timezone: schedule!.timezone,
        at: send.scheduledFor,
        occurrence: 1,
      })

      return provider.sendTemplate({
        to: send.phone,
        templateName: template.cloudTemplateName,
        language: template.cloudLanguage,
        bodyParams: rendered.cloudBodyParams,
        headerParams: rendered.cloudHeaderParams,
        preview: send.body,
      })
    }

    throw new ProviderError(
      'Cloud API needs an approved template. Set "cloudTemplateName" on this template, or switch the schedule to the linked-device provider.',
      { retryable: false, code: 'no-template' },
    )
  }

  return provider.sendText({ to: send.phone, body: send.body })
}

function finalizeFailure(send: Send, error: Error, configIssue: boolean) {
  db.update(sends)
    .set({
      status: 'failed',
      attempts: send.attempts,
      error: error.message,
      nextAttemptAt: null,
    })
    .where(eq(sends.id, send.id))
    .run()

  db.update(runs)
    .set({ failed: sql`${runs.failed} + 1` })
    .where(eq(runs.id, send.runId))
    .run()

  db.update(schedules)
    .set({ lastError: error.message, updatedAt: Date.now() })
    .where(eq(schedules.id, send.scheduleId))
    .run()

  logger[configIssue ? 'error' : 'warn'](
    { to: send.phone, err: error.message },
    'Send failed permanently',
  )
}

/* -------------------------------------------------------------- run state */

/** Closes out any run whose sends have all reached a terminal state. */
export function finalizeRuns(): void {
  const open = db.select().from(runs).where(eq(runs.status, 'running')).all()
  if (open.length === 0) return

  const openIds = open.map((r) => r.id)
  const outstanding = db
    .select({ runId: sends.runId, n: sql<number>`count(*)` })
    .from(sends)
    .where(and(inArray(sends.runId, openIds), eq(sends.status, 'queued')))
    .groupBy(sends.runId)
    .all()

  const stillBusy = new Set(outstanding.map((o) => o.runId))

  for (const run of open) {
    if (stillBusy.has(run.id)) continue

    const tallies = db
      .select({ status: sends.status, n: sql<number>`count(*)` })
      .from(sends)
      .where(eq(sends.runId, run.id))
      .groupBy(sends.status)
      .all()

    const sent = tallies.find((t) => t.status === 'sent')?.n ?? 0
    const failed = tallies.find((t) => t.status === 'failed')?.n ?? 0

    db.update(runs)
      .set({
        status: failed === 0 ? 'done' : sent === 0 ? 'failed' : 'partial',
        sent,
        failed,
        finishedAt: Date.now(),
      })
      .where(eq(runs.id, run.id))
      .run()
  }
}
