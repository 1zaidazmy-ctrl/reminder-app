import { eq, sql } from 'drizzle-orm'
import { DateTime } from 'luxon'
import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { schedules, templates } from '../db/schema.js'
import { env } from '../env.js'
import { conflict, notFound, parse } from '../lib/http.js'
import { newId } from '../lib/ids.js'
import {
  FORMAT_HINTS,
  VARIABLE_CATALOG,
  extractTokens,
  render,
  validateTemplate,
} from '../lib/template.js'
import { cloudProvider } from '../providers/index.js'
import { zPreviewRequest, zTemplateCreate, zTemplateUpdate } from './schemas.js'

export async function templateRoutes(app: FastifyInstance) {
  /* ------------------------------------------------------------- catalog */

  /** Drives the variable picker and format help in the editor. */
  app.get('/v1/templates/variables', async () => ({
    variables: VARIABLE_CATALOG,
    formats: FORMAT_HINTS,
    syntax: '{{ token [+N unit] [| format] }}',
    examples: [
      { token: '{{date}}', meaning: "The send date, e.g. 21 Aug 2026" },
      { token: '{{date+1d}}', meaning: 'Tomorrow relative to the send date' },
      { token: '{{day+2d}}', meaning: 'Weekday name two days after sending' },
      { token: '{{time | HH:mm}}', meaning: 'Send time in 24-hour form' },
      { token: '{{firstname}}', meaning: "Recipient's first name" },
      { token: '{{custom.amount}}', meaning: 'A custom variable you define' },
      { token: '{{n}}', meaning: 'How many times this schedule has run' },
    ],
  }))

  /* ---------------------------------------------------------------- list */

  app.get('/v1/templates', async () => {
    const rows = db.select().from(templates).orderBy(templates.name).all()

    const usage = db
      .select({ templateId: schedules.templateId, n: sql<number>`count(*)` })
      .from(schedules)
      .groupBy(schedules.templateId)
      .all()
    const byId = new Map(usage.map((u) => [u.templateId, u.n]))

    return {
      templates: rows.map((t) => ({
        ...t,
        tokens: extractTokens(t.body),
        scheduleCount: byId.get(t.id) ?? 0,
      })),
    }
  })

  app.get('/v1/templates/:id', async (req) => {
    const { id } = req.params as { id: string }
    const row = db.select().from(templates).where(eq(templates.id, id)).get()
    if (!row) throw notFound('Template')
    return { template: { ...row, tokens: extractTokens(row.body) } }
  })

  /* -------------------------------------------------------------- create */

  app.post('/v1/templates', async (req, reply) => {
    const input = parse(zTemplateCreate, req.body)
    const check = validateTemplate(input.body)

    const row = {
      id: newId('tpl'),
      name: input.name,
      description: input.description ?? null,
      body: input.body,
      cloudTemplateName: input.cloudTemplateName ?? null,
      cloudLanguage: input.cloudLanguage,
      cloudBodyParams: input.cloudBodyParams,
      cloudHeaderParams: input.cloudHeaderParams,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    db.insert(templates).values(row).run()

    reply.code(201)
    return { template: { ...row, tokens: extractTokens(row.body) }, warnings: check.issues }
  })

  app.patch('/v1/templates/:id', async (req) => {
    const { id } = req.params as { id: string }
    const input = parse(zTemplateUpdate, req.body)

    const current = db.select().from(templates).where(eq(templates.id, id)).get()
    if (!current) throw notFound('Template')

    const patch: Record<string, unknown> = { updatedAt: Date.now() }
    for (const key of [
      'name',
      'description',
      'body',
      'cloudTemplateName',
      'cloudLanguage',
      'cloudBodyParams',
      'cloudHeaderParams',
    ] as const) {
      if (input[key] !== undefined) patch[key] = input[key]
    }

    db.update(templates).set(patch).where(eq(templates.id, id)).run()

    const updated = db.select().from(templates).where(eq(templates.id, id)).get()!
    return {
      template: { ...updated, tokens: extractTokens(updated.body) },
      warnings: validateTemplate(updated.body).issues,
    }
  })

  app.delete('/v1/templates/:id', async (req) => {
    const { id } = req.params as { id: string }
    const row = db.select().from(templates).where(eq(templates.id, id)).get()
    if (!row) throw notFound('Template')

    const users = db
      .select({ name: schedules.name })
      .from(schedules)
      .where(eq(schedules.templateId, id))
      .all()

    if (users.length > 0) {
      throw conflict(
        `Still used by ${users.length} schedule(s): ${users.map((u) => u.name).join(', ')}`,
      )
    }

    db.delete(templates).where(eq(templates.id, id)).run()
    return { deleted: true }
  })

  /* ------------------------------------------------------------- preview */

  /** Renders a body exactly as the scheduler would, for the live editor. */
  app.post('/v1/templates/preview', async (req) => {
    const input = parse(zPreviewRequest, req.body)

    let body = input.body
    let cloudBodyParams: string[] = []

    if (!body && input.templateId) {
      const tpl = db.select().from(templates).where(eq(templates.id, input.templateId)).get()
      if (!tpl) throw notFound('Template')
      body = tpl.body
      cloudBodyParams = tpl.cloudBodyParams
    }
    if (body === undefined) throw notFound('Template body')

    const timezone = input.timezone ?? env.defaultTimezone
    const at = DateTime.fromMillis(input.at ?? Date.now(), { zone: timezone })

    const ctx = {
      at,
      recipient: input.recipient ?? { name: 'Priya Sharma', phone: '+919876543210' },
      custom: input.vars ?? {},
      occurrence: input.occurrence,
      onMissing: 'placeholder' as const,
    }

    const result = render(body, ctx)

    return {
      text: result.text,
      missing: result.missing,
      unknown: result.unknown,
      tokens: extractTokens(body),
      issues: validateTemplate(body).issues,
      renderedAt: at.toISO(),
      timezone,
      cloudBodyParams: cloudBodyParams.map((expr) => render(expr, ctx).text),
      characterCount: result.text.length,
    }
  })

  /* -------------------------------------------- Meta-approved templates */

  /** Lists templates already approved on the WABA, for the Cloud API path. */
  app.get('/v1/templates/approved', async () => {
    const approved = await cloudProvider.listApprovedTemplates()
    return { approved }
  })
}
