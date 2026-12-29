import { and, desc, eq, gte, lt, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { DateTime } from 'luxon'
import { db } from '../db/index.js'
import { recipients, runs, schedules, sends, templates } from '../db/schema.js'
import { env } from '../env.js'
import { badRequest, parse } from '../lib/http.js'
import {
  allProviderStatuses,
  bridgeProvider,
  defaultProviderId,
  getProvider,
} from '../providers/index.js'
import { zHistoryQuery } from './schemas.js'

export async function systemRoutes(app: FastifyInstance) {
  /* --------------------------------------------------------------- meta */

  /** Unauthenticated: lets the app confirm a host is a reminder server. */
  app.get('/health', async () => ({ ok: true, service: 'reminder-app', time: Date.now() }))

  app.get('/v1/meta', async () => ({
    service: 'reminder-app',
    version: '1.0.0',
    defaultTimezone: env.defaultTimezone,
    defaultProvider: defaultProviderId(),
    serverTime: Date.now(),
    serverTimezone: DateTime.local().zoneName,
    limits: {
      bodyMaxLength: 4096,
      minIntervalMinutes: 5,
      maxAttempts: env.scheduler.maxAttempts,
    },
  }))

  /* ---------------------------------------------------------- providers */

  app.get('/v1/providers', async () => ({
    providers: await allProviderStatuses(),
    active: defaultProviderId(),
  }))

  /** Starts the linked-device pairing flow and returns a QR to scan. */
  app.post('/v1/providers/bridge/connect', async () => {
    await bridgeProvider.connect()

    // Give the socket a moment to emit its first QR so the app can show it
    // straight away instead of polling an empty response.
    for (let i = 0; i < 20; i++) {
      const status = await bridgeProvider.status()
      if (status.qr || status.connected) return { status }
      await new Promise((r) => setTimeout(r, 500))
    }
    return { status: await bridgeProvider.status() }
  })

  app.post('/v1/providers/bridge/logout', async () => {
    await bridgeProvider.logout()
    return { status: await bridgeProvider.status() }
  })

  /** Sends one real message, bypassing schedules — used to verify setup. */
  app.post('/v1/providers/:id/test', async (req) => {
    const { id } = req.params as { id: string }
    const body = req.body as { to?: string; body?: string } | undefined

    if (!body?.to) throw badRequest('Provide "to" as an E.164 phone number')

    const provider = getProvider(id)
    const text = body.body ?? 'Test message from your reminder app. Setup works.'
    const result = await provider.sendText({ to: body.to, body: text })

    return { sent: true, messageId: result.messageId, provider: id }
  })

  /* ------------------------------------------------------------ history */

  app.get('/v1/history', async (req) => {
    const q = parse(zHistoryQuery, req.query)

    const filters = []
    if (q.scheduleId) filters.push(eq(sends.scheduleId, q.scheduleId))
    if (q.status) filters.push(eq(sends.status, q.status))
    if (q.before) filters.push(lt(sends.scheduledFor, q.before))

    const rows = db
      .select({
        send: sends,
        scheduleName: schedules.name,
      })
      .from(sends)
      .leftJoin(schedules, eq(schedules.id, sends.scheduleId))
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(desc(sends.scheduledFor), desc(sends.id))
      .limit(q.limit)
      .all()

    return {
      history: rows.map((r) => ({ ...r.send, scheduleName: r.scheduleName ?? '(deleted)' })),
      nextBefore: rows.length === q.limit ? rows[rows.length - 1]!.send.scheduledFor : null,
    }
  })

  /* -------------------------------------------------------------- stats */

  app.get('/v1/stats', async () => {
    const dayAgo = Date.now() - 86_400_000
    const weekAgo = Date.now() - 7 * 86_400_000

    const count = (table: any, where?: any) =>
      db.select({ n: sql<number>`count(*)` }).from(table).where(where).get()?.n ?? 0

    const upcoming = db
      .select({
        id: schedules.id,
        name: schedules.name,
        nextRunAt: schedules.nextRunAt,
        timezone: schedules.timezone,
      })
      .from(schedules)
      .where(and(eq(schedules.status, 'active'), sql`${schedules.nextRunAt} IS NOT NULL`))
      .orderBy(schedules.nextRunAt)
      .limit(5)
      .all()

    return {
      schedules: {
        total: count(schedules),
        active: count(schedules, eq(schedules.status, 'active')),
        paused: count(schedules, eq(schedules.status, 'paused')),
        error: count(schedules, eq(schedules.status, 'error')),
      },
      recipients: count(recipients, eq(recipients.archived, 0)),
      templates: count(templates),
      messages: {
        queued: count(sends, eq(sends.status, 'queued')),
        sent24h: count(sends, and(eq(sends.status, 'sent'), gte(sends.sentAt, dayAgo))),
        sent7d: count(sends, and(eq(sends.status, 'sent'), gte(sends.sentAt, weekAgo))),
        failed7d: count(sends, and(eq(sends.status, 'failed'), gte(sends.createdAt, weekAgo))),
      },
      upcoming,
    }
  })
}
