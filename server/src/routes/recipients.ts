import { and, desc, eq, inArray, like, or, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { groupMembers, recipients, sends } from '../db/schema.js'
import { HttpError, conflict, notFound, parse } from '../lib/http.js'
import { newId } from '../lib/ids.js'
import { normalizePhone } from '../lib/phone.js'
import { zRecipientCreate, zRecipientImport, zRecipientUpdate } from './schemas.js'

export async function recipientRoutes(app: FastifyInstance) {
  /* ------------------------------------------------------------------ list */

  app.get('/v1/recipients', async (req) => {
    const q = (req.query as { q?: string; includeArchived?: string })?.q?.trim()
    const includeArchived = (req.query as { includeArchived?: string })?.includeArchived === 'true'

    const filters = []
    if (!includeArchived) filters.push(eq(recipients.archived, 0))
    if (q) {
      filters.push(or(like(recipients.name, `%${q}%`), like(recipients.phone, `%${q}%`))!)
    }

    const rows = db
      .select()
      .from(recipients)
      .where(filters.length ? and(...filters) : undefined)
      .orderBy(recipients.name)
      .all()

    return { recipients: rows }
  })

  /* ------------------------------------------------------------------- get */

  app.get('/v1/recipients/:id', async (req) => {
    const { id } = req.params as { id: string }
    const row = db.select().from(recipients).where(eq(recipients.id, id)).get()
    if (!row) throw notFound('Recipient')

    const memberships = db
      .select({ groupId: groupMembers.groupId })
      .from(groupMembers)
      .where(eq(groupMembers.recipientId, id))
      .all()

    const recent = db
      .select()
      .from(sends)
      .where(eq(sends.recipientId, id))
      .orderBy(desc(sends.scheduledFor))
      .limit(20)
      .all()

    return { recipient: row, groupIds: memberships.map((m) => m.groupId), recentSends: recent }
  })

  /* ---------------------------------------------------------------- create */

  app.post('/v1/recipients', async (req, reply) => {
    const input = parse(zRecipientCreate, req.body)
    const phone = normalizePhone(input.phone, input.defaultCountry)
    if (!phone.ok) throw new HttpError(400, phone.error)

    const existing = db.select().from(recipients).where(eq(recipients.phone, phone.e164)).get()
    if (existing) throw conflict(`${phone.e164} is already saved as "${existing.name}"`)

    const row = {
      id: newId('rcp'),
      name: input.name,
      phone: phone.e164,
      notes: input.notes ?? null,
      vars: input.vars ?? {},
      archived: 0,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    db.insert(recipients).values(row).run()

    reply.code(201)
    return { recipient: row }
  })

  /* ---------------------------------------------------------------- update */

  app.patch('/v1/recipients/:id', async (req) => {
    const { id } = req.params as { id: string }
    const input = parse(zRecipientUpdate, req.body)

    const current = db.select().from(recipients).where(eq(recipients.id, id)).get()
    if (!current) throw notFound('Recipient')

    const patch: Record<string, unknown> = { updatedAt: Date.now() }

    if (input.phone !== undefined) {
      const phone = normalizePhone(input.phone, input.defaultCountry)
      if (!phone.ok) throw new HttpError(400, phone.error)

      const clash = db.select().from(recipients).where(eq(recipients.phone, phone.e164)).get()
      if (clash && clash.id !== id) throw conflict(`${phone.e164} already belongs to "${clash.name}"`)
      patch.phone = phone.e164
    }
    if (input.name !== undefined) patch.name = input.name
    if (input.notes !== undefined) patch.notes = input.notes
    if (input.vars !== undefined) patch.vars = input.vars
    if (input.archived !== undefined) patch.archived = input.archived ? 1 : 0

    db.update(recipients).set(patch).where(eq(recipients.id, id)).run()
    return { recipient: db.select().from(recipients).where(eq(recipients.id, id)).get() }
  })

  /* ---------------------------------------------------------------- delete */

  app.delete('/v1/recipients/:id', async (req) => {
    const { id } = req.params as { id: string }
    const row = db.select().from(recipients).where(eq(recipients.id, id)).get()
    if (!row) throw notFound('Recipient')

    // History rows keep the name and number, so deleting a person never
    // rewrites what was already sent.
    db.delete(recipients).where(eq(recipients.id, id)).run()
    return { deleted: true }
  })

  /* ---------------------------------------------------------------- import */

  app.post('/v1/recipients/import', async (req) => {
    const input = parse(zRecipientImport, req.body)

    const added: string[] = []
    const skipped: { name: string; phone: string; reason: string }[] = []

    db.transaction((tx) => {
      for (const entry of input.recipients) {
        const phone = normalizePhone(entry.phone, input.defaultCountry)
        if (!phone.ok) {
          skipped.push({ name: entry.name, phone: entry.phone, reason: phone.error })
          continue
        }

        const existing = tx
          .select({ id: recipients.id })
          .from(recipients)
          .where(eq(recipients.phone, phone.e164))
          .get()

        if (existing) {
          skipped.push({ name: entry.name, phone: phone.e164, reason: 'Already saved' })
          continue
        }

        const id = newId('rcp')
        tx.insert(recipients)
          .values({
            id,
            name: entry.name,
            phone: phone.e164,
            notes: entry.notes ?? null,
            vars: entry.vars ?? {},
            archived: 0,
            createdAt: Date.now(),
            updatedAt: Date.now(),
          })
          .run()
        added.push(id)
      }
    })

    return { added: added.length, skipped, addedIds: added }
  })
}
