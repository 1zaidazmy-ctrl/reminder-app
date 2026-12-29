import { eq, inArray, sql } from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import { db } from '../db/index.js'
import { groupMembers, groups, recipients } from '../db/schema.js'
import { notFound, parse } from '../lib/http.js'
import { newId } from '../lib/ids.js'
import { zGroupCreate, zGroupUpdate } from './schemas.js'

export async function groupRoutes(app: FastifyInstance) {
  app.get('/v1/groups', async () => {
    const rows = db.select().from(groups).orderBy(groups.name).all()

    const counts = db
      .select({ groupId: groupMembers.groupId, n: sql<number>`count(*)` })
      .from(groupMembers)
      .groupBy(groupMembers.groupId)
      .all()

    const byId = new Map(counts.map((c) => [c.groupId, c.n]))
    return { groups: rows.map((g) => ({ ...g, memberCount: byId.get(g.id) ?? 0 })) }
  })

  app.get('/v1/groups/:id', async (req) => {
    const { id } = req.params as { id: string }
    const group = db.select().from(groups).where(eq(groups.id, id)).get()
    if (!group) throw notFound('Group')

    const members = db
      .select({ recipient: recipients })
      .from(groupMembers)
      .innerJoin(recipients, eq(recipients.id, groupMembers.recipientId))
      .where(eq(groupMembers.groupId, id))
      .all()

    return { group, members: members.map((m) => m.recipient) }
  })

  app.post('/v1/groups', async (req, reply) => {
    const input = parse(zGroupCreate, req.body)

    const row = {
      id: newId('grp'),
      name: input.name,
      description: input.description ?? null,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    db.transaction((tx) => {
      tx.insert(groups).values(row).run()
      setMembers(tx, row.id, input.recipientIds)
    })

    reply.code(201)
    return { group: { ...row, memberCount: input.recipientIds.length } }
  })

  app.patch('/v1/groups/:id', async (req) => {
    const { id } = req.params as { id: string }
    const input = parse(zGroupUpdate, req.body)

    const group = db.select().from(groups).where(eq(groups.id, id)).get()
    if (!group) throw notFound('Group')

    db.transaction((tx) => {
      const patch: Record<string, unknown> = { updatedAt: Date.now() }
      if (input.name !== undefined) patch.name = input.name
      if (input.description !== undefined) patch.description = input.description
      tx.update(groups).set(patch).where(eq(groups.id, id)).run()

      if (input.recipientIds !== undefined) setMembers(tx, id, input.recipientIds)
    })

    return { group: db.select().from(groups).where(eq(groups.id, id)).get() }
  })

  app.delete('/v1/groups/:id', async (req) => {
    const { id } = req.params as { id: string }
    const group = db.select().from(groups).where(eq(groups.id, id)).get()
    if (!group) throw notFound('Group')

    db.delete(groups).where(eq(groups.id, id)).run()
    return { deleted: true }
  })
}

/** The handle a `db.transaction` callback receives. */
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

/** Replaces a group's membership wholesale; unknown recipient ids are dropped. */
function setMembers(tx: Tx, groupId: string, recipientIds: string[]) {
  tx.delete(groupMembers).where(eq(groupMembers.groupId, groupId)).run()
  if (recipientIds.length === 0) return

  const valid = tx
    .select({ id: recipients.id })
    .from(recipients)
    .where(inArray(recipients.id, recipientIds))
    .all()

  if (valid.length === 0) return
  tx.insert(groupMembers)
    .values(valid.map((r) => ({ groupId, recipientId: r.id })))
    .run()
}
