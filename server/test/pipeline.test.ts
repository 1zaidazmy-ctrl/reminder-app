import { eq } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { FastifyInstance } from 'fastify'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../src/app.js'
import { db } from '../src/db/index.js'
import { groupMembers, groups, recipients, runs, schedules, sends, templates } from '../src/db/schema.js'
import { dryProvider } from '../src/providers/index.js'
import { ProviderError } from '../src/providers/types.js'
import { scheduler } from '../src/scheduler/engine.js'

let app: FastifyInstance

const AUTH = { authorization: 'Bearer test-key' }

const call = async (method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) => {
  const res = await app.inject({ method, url, headers: AUTH, payload: payload as never })
  return { status: res.statusCode, body: res.json() as any }
}

beforeAll(async () => {
  app = await buildApp()
  await app.ready()
})

afterAll(async () => {
  await app.close()
})

beforeEach(() => {
  db.delete(sends).run()
  db.delete(runs).run()
  db.delete(schedules).run()
  db.delete(groupMembers).run()
  db.delete(groups).run()
  db.delete(templates).run()
  db.delete(recipients).run()
  dryProvider.outbox.length = 0
  vi.restoreAllMocks()
})

/* ------------------------------------------------------------------ setup */

async function seed(overrides: { body?: string; startAt?: number } = {}) {
  const recipient = await call('POST', '/v1/recipients', {
    name: 'Priya Sharma',
    phone: '+91 98765 43210',
  })
  expect(recipient.status).toBe(201)

  const template = await call('POST', '/v1/templates', {
    name: 'Class reminder',
    body: overrides.body ?? 'Hi {{firstname}}, class is on {{day+1d}}, {{date+1d}} at {{time}}.',
  })
  expect(template.status).toBe(201)

  const startAt = overrides.startAt ?? Date.now() - 1_000

  const schedule = await call('POST', '/v1/schedules', {
    name: 'Daily class reminder',
    templateId: template.body.template.id,
    targets: { recipientIds: [recipient.body.recipient.id], groupIds: [] },
    recurrence: { type: 'interval', every: 30, unit: 'minutes' },
    startAt,
    provider: 'dry',
  })
  expect(schedule.status).toBe(201)

  return {
    recipientId: recipient.body.recipient.id,
    templateId: template.body.template.id,
    scheduleId: schedule.body.schedule.id,
    startAt,
  }
}

/* -------------------------------------------------------------------- auth */

describe('authentication', () => {
  it('rejects a request with no API key', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/schedules' })
    expect(res.statusCode).toBe(401)
  })

  it('rejects a wrong API key', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/v1/schedules',
      headers: { authorization: 'Bearer nope' },
    })
    expect(res.statusCode).toBe(401)
  })

  it('leaves /health open for discovery', async () => {
    const res = await app.inject({ method: 'GET', url: '/health' })
    expect(res.statusCode).toBe(200)
    expect(res.json()).toMatchObject({ ok: true, service: 'reminder-app' })
  })
})

/* -------------------------------------------------------------- recipients */

describe('recipients', () => {
  it('normalises a local number to E.164', async () => {
    const res = await call('POST', '/v1/recipients', {
      name: 'Local Contact',
      phone: '98765 43210',
      defaultCountry: 'IN',
    })
    expect(res.status).toBe(201)
    expect(res.body.recipient.phone).toBe('+919876543210')
  })

  it('rejects a number with no country code', async () => {
    const res = await call('POST', '/v1/recipients', { name: 'Nope', phone: '98765 43210' })
    expect(res.status).toBe(400)
    expect(res.body.error).toContain('country code')
  })

  it('refuses a duplicate number', async () => {
    await call('POST', '/v1/recipients', { name: 'A', phone: '+919876543210' })
    const dup = await call('POST', '/v1/recipients', { name: 'B', phone: '+91 98765 43210' })
    expect(dup.status).toBe(409)
  })

  it('imports in bulk and reports what it skipped', async () => {
    const res = await call('POST', '/v1/recipients/import', {
      defaultCountry: 'IN',
      recipients: [
        { name: 'One', phone: '9876543210' },
        { name: 'Two', phone: '9876543211' },
        { name: 'Broken', phone: 'not-a-number' },
      ],
    })
    expect(res.status).toBe(200)
    expect(res.body.added).toBe(2)
    expect(res.body.skipped).toHaveLength(1)
  })
})

/* --------------------------------------------------------------- templates */

describe('templates', () => {
  it('previews a body with real variable values', async () => {
    const at = DateTime.fromISO('2026-08-21T17:30:00', { zone: 'Asia/Kolkata' }).toMillis()
    const res = await call('POST', '/v1/templates/preview', {
      body: 'Hi {{firstname}}, see you {{day+1d}} the {{dayofmonth+1d}}.',
      at,
      timezone: 'Asia/Kolkata',
      recipient: { name: 'Priya Sharma', phone: '+919876543210' },
    })
    expect(res.status).toBe(200)
    expect(res.body.text).toBe('Hi Priya, see you Saturday the 22.')
  })

  it('reports unknown variables instead of silently dropping them', async () => {
    const res = await call('POST', '/v1/templates/preview', { body: 'Hi {{whoops}}' })
    expect(res.body.unknown).toContain('whoops')
    expect(res.body.text).toBe('Hi [whoops]')
  })

  it('will not delete a template a schedule still uses', async () => {
    const { templateId } = await seed()
    const res = await call('DELETE', `/v1/templates/${templateId}`)
    expect(res.status).toBe(409)
  })
})

/* --------------------------------------------------------------- schedules */

describe('schedule creation', () => {
  it('computes the next run on creation', async () => {
    const { scheduleId, startAt } = await seed()
    const res = await call('GET', `/v1/schedules/${scheduleId}`)
    expect(res.body.schedule.nextRunAt).toBe(startAt)
    expect(res.body.schedule.status).toBe('active')
  })

  it('previews upcoming fire times before saving', async () => {
    const res = await call('POST', '/v1/schedules/preview', {
      recurrence: { type: 'weekly', times: ['09:00'], weekdays: [1, 3, 5] },
      timezone: 'Asia/Kolkata',
      startAt: DateTime.fromISO('2026-08-21T08:00:00', { zone: 'Asia/Kolkata' }).toMillis(),
      count: 3,
    })
    expect(res.status).toBe(200)
    expect(res.body.description).toBe('Weekly on Mon, Wed, Fri at 09:00 (Asia/Kolkata)')
    expect(res.body.occurrences).toHaveLength(3)
  })

  it('rejects a recurrence that can never fire', async () => {
    const template = await call('POST', '/v1/templates', { name: 'T', body: 'x' })
    const recipient = await call('POST', '/v1/recipients', { name: 'R', phone: '+919876543210' })

    const res = await call('POST', '/v1/schedules', {
      name: 'Impossible',
      templateId: template.body.template.id,
      targets: { recipientIds: [recipient.body.recipient.id], groupIds: [] },
      recurrence: { type: 'daily', times: ['09:00'] },
      startAt: Date.now(),
      endAt: Date.now() + 1_000,
    })
    expect(res.status).toBe(400)
  })

  it('requires at least one target', async () => {
    const template = await call('POST', '/v1/templates', { name: 'T', body: 'x' })
    const res = await call('POST', '/v1/schedules', {
      name: 'Nobody',
      templateId: template.body.template.id,
      targets: { recipientIds: [], groupIds: [] },
      recurrence: { type: 'daily', times: ['09:00'] },
    })
    expect(res.status).toBe(400)
  })
})

/* ------------------------------------------------------------------ firing */

describe('the scheduler pipeline', () => {
  it('fires a due schedule and delivers the rendered message', async () => {
    const { scheduleId, startAt } = await seed()

    await scheduler.tick()

    const run = db.select().from(runs).where(eq(runs.scheduleId, scheduleId)).get()
    expect(run).toBeDefined()
    expect(run!.scheduledFor).toBe(startAt)
    expect(run!.status).toBe('done')
    expect(run!.sent).toBe(1)

    const send = db.select().from(sends).where(eq(sends.scheduleId, scheduleId)).get()
    expect(send!.status).toBe('sent')
    expect(send!.providerMessageId).toBeTruthy()

    // Rendered against the slot time, in the schedule's zone.
    const expected = DateTime.fromMillis(startAt, { zone: 'Asia/Kolkata' })
    expect(send!.body).toBe(
      `Hi Priya, class is on ${expected.plus({ days: 1 }).toFormat('cccc')}, ` +
        `${expected.plus({ days: 1 }).toFormat('d LLL yyyy')} at ${expected.toFormat('h:mm a')}.`,
    )

    expect(dryProvider.outbox).toHaveLength(1)
    expect(dryProvider.outbox[0]!.to).toBe('+919876543210')
  })

  it('advances to the next slot after firing', async () => {
    const { scheduleId, startAt } = await seed()
    await scheduler.tick()

    const schedule = db.select().from(schedules).where(eq(schedules.id, scheduleId)).get()!
    expect(schedule.runCount).toBe(1)
    expect(schedule.lastRunAt).toBe(startAt)
    expect(schedule.nextRunAt).toBe(startAt + 30 * 60_000)
  })

  it('never fires the same slot twice', async () => {
    await seed()
    await scheduler.tick()
    await scheduler.tick()
    await scheduler.tick()

    expect(db.select().from(runs).all()).toHaveLength(1)
    expect(dryProvider.outbox).toHaveLength(1)
  })

  it('fans out to every member of a targeted group', async () => {
    const a = await call('POST', '/v1/recipients', { name: 'Aarav One', phone: '+919876543211' })
    const b = await call('POST', '/v1/recipients', { name: 'Bhavna Two', phone: '+919876543212' })

    const group = await call('POST', '/v1/groups', {
      name: 'Batch A',
      recipientIds: [a.body.recipient.id, b.body.recipient.id],
    })
    const template = await call('POST', '/v1/templates', {
      name: 'Greeting',
      body: 'Hello {{firstname}}',
    })

    await call('POST', '/v1/schedules', {
      name: 'Group blast',
      templateId: template.body.template.id,
      targets: { recipientIds: [], groupIds: [group.body.group.id] },
      recurrence: { type: 'interval', every: 60, unit: 'minutes' },
      startAt: Date.now() - 1_000,
      provider: 'dry',
    })

    await scheduler.tick()

    expect(dryProvider.outbox.map((m) => m.body).sort()).toEqual(['Hello Aarav', 'Hello Bhavna'])
  })

  it('skips a run that is overdue past its grace window', async () => {
    const recipient = await call('POST', '/v1/recipients', { name: 'R', phone: '+919876543210' })
    const template = await call('POST', '/v1/templates', { name: 'T', body: 'hi' })

    const created = await call('POST', '/v1/schedules', {
      name: 'Stale',
      templateId: template.body.template.id,
      targets: { recipientIds: [recipient.body.recipient.id], groupIds: [] },
      recurrence: { type: 'interval', every: 24, unit: 'hours' },
      // Due three hours ago, with a one-hour grace window.
      startAt: Date.now() - 3 * 3_600_000,
      graceMinutes: 60,
      catchUpPolicy: 'skip',
      provider: 'dry',
    })
    expect(created.status).toBe(201)

    await scheduler.tick()

    const run = db.select().from(runs).get()!
    expect(run.status).toBe('skipped')
    expect(run.error).toContain('Missed by')
    expect(dryProvider.outbox).toHaveLength(0)
  })

  it('sends an overdue run when the policy says fire', async () => {
    const recipient = await call('POST', '/v1/recipients', { name: 'R', phone: '+919876543210' })
    const template = await call('POST', '/v1/templates', { name: 'T', body: 'hi' })

    await call('POST', '/v1/schedules', {
      name: 'Catch up',
      templateId: template.body.template.id,
      targets: { recipientIds: [recipient.body.recipient.id], groupIds: [] },
      recurrence: { type: 'interval', every: 24, unit: 'hours' },
      startAt: Date.now() - 3 * 3_600_000,
      catchUpPolicy: 'fire',
      provider: 'dry',
    })

    await scheduler.tick()
    expect(dryProvider.outbox).toHaveLength(1)
  })

  it('leaves a paused schedule alone', async () => {
    const { scheduleId } = await seed()
    await call('POST', `/v1/schedules/${scheduleId}/pause`)

    await scheduler.tick()
    expect(dryProvider.outbox).toHaveLength(0)
    expect(db.select().from(runs).all()).toHaveLength(0)
  })

  it('resumes onto a future slot instead of replaying the missed one', async () => {
    const { scheduleId } = await seed()
    await call('POST', `/v1/schedules/${scheduleId}/pause`)
    await scheduler.tick()

    const resumed = await call('POST', `/v1/schedules/${scheduleId}/resume`)
    expect(resumed.status).toBe(200)
    expect(resumed.body.schedule.status).toBe('active')
    expect(resumed.body.schedule.nextRunAt).toBeGreaterThan(Date.now())

    // Nothing stale goes out just because the schedule woke up.
    await scheduler.tick()
    expect(dryProvider.outbox).toHaveLength(0)
  })

  it('stops after maxRuns', async () => {
    const recipient = await call('POST', '/v1/recipients', { name: 'R', phone: '+919876543210' })
    const template = await call('POST', '/v1/templates', { name: 'T', body: 'run {{n}}' })

    const created = await call('POST', '/v1/schedules', {
      name: 'Twice only',
      templateId: template.body.template.id,
      targets: { recipientIds: [recipient.body.recipient.id], groupIds: [] },
      recurrence: { type: 'interval', every: 5, unit: 'minutes' },
      startAt: Date.now() - 11 * 60_000,
      catchUpPolicy: 'fire',
      maxRuns: 2,
      provider: 'dry',
    })

    await scheduler.tick()

    const schedule = db
      .select()
      .from(schedules)
      .where(eq(schedules.id, created.body.schedule.id))
      .get()!
    expect(schedule.runCount).toBe(2)
    expect(schedule.status).toBe('completed')
    expect(schedule.nextRunAt).toBeNull()
    expect(dryProvider.outbox.map((m) => m.body)).toEqual(['run 1', 'run 2'])
  })
})

/* ------------------------------------------------------------- run-now */

describe('run now', () => {
  it('sends immediately without disturbing the schedule', async () => {
    const { scheduleId, startAt } = await seed()

    const res = await call('POST', `/v1/schedules/${scheduleId}/run-now`)
    expect(res.status).toBe(200)
    expect(res.body.queued).toBe(1)

    // Give the fire-and-forget dispatch a moment to drain.
    await vi.waitFor(() => expect(dryProvider.outbox).toHaveLength(1))

    const schedule = db.select().from(schedules).where(eq(schedules.id, scheduleId)).get()!
    expect(schedule.nextRunAt).toBe(startAt)
    expect(schedule.runCount).toBe(0)
  })
})

/* ------------------------------------------------------------- retries */

describe('failure handling', () => {
  it('retries a transient failure with backoff', async () => {
    await seed()
    vi.spyOn(dryProvider, 'sendText').mockRejectedValue(
      new ProviderError('rate limited', { retryable: true }),
    )

    await scheduler.tick()

    const send = db.select().from(sends).get()!
    expect(send.status).toBe('queued')
    expect(send.attempts).toBe(1)
    expect(send.error).toBe('rate limited')
    expect(send.nextAttemptAt).toBeGreaterThan(Date.now())

    // The run stays open while a retry is still pending.
    expect(db.select().from(runs).get()!.status).toBe('running')
  })

  it('gives up immediately on a permanent failure', async () => {
    await seed()
    vi.spyOn(dryProvider, 'sendText').mockRejectedValue(
      new ProviderError('not on WhatsApp', { retryable: false }),
    )

    await scheduler.tick()

    const send = db.select().from(sends).get()!
    expect(send.status).toBe('failed')
    expect(send.attempts).toBe(1)

    const run = db.select().from(runs).get()!
    expect(run.status).toBe('failed')
    expect(run.failed).toBe(1)
  })

  it('surfaces the failure on the schedule', async () => {
    const { scheduleId } = await seed()
    vi.spyOn(dryProvider, 'sendText').mockRejectedValue(
      new ProviderError('boom', { retryable: false }),
    )

    await scheduler.tick()

    const schedule = db.select().from(schedules).where(eq(schedules.id, scheduleId)).get()!
    expect(schedule.lastError).toBe('boom')
  })
})

/* --------------------------------------------------------------- history */

describe('history and stats', () => {
  it('records what was sent, to whom', async () => {
    const { scheduleId } = await seed()
    await scheduler.tick()

    const res = await call('GET', `/v1/history?scheduleId=${scheduleId}`)
    expect(res.status).toBe(200)
    expect(res.body.history).toHaveLength(1)
    expect(res.body.history[0]).toMatchObject({
      status: 'sent',
      phone: '+919876543210',
      recipientName: 'Priya Sharma',
      scheduleName: 'Daily class reminder',
    })
  })

  it('keeps history after the recipient is deleted', async () => {
    const { recipientId } = await seed()
    await scheduler.tick()
    await call('DELETE', `/v1/recipients/${recipientId}`)

    const res = await call('GET', '/v1/history')
    expect(res.body.history[0].recipientName).toBe('Priya Sharma')
    expect(res.body.history[0].recipientId).toBeNull()
  })

  it('summarises the dashboard counts', async () => {
    await seed()
    await scheduler.tick()

    const res = await call('GET', '/v1/stats')
    expect(res.body.schedules.total).toBe(1)
    expect(res.body.messages.sent24h).toBe(1)
    expect(res.body.recipients).toBe(1)
  })
})
