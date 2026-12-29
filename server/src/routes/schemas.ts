import { DateTime } from 'luxon'
import { z } from 'zod'
import { PROVIDER_IDS } from '../providers/types.js'

/* ------------------------------------------------------------------ atoms */

export const zTimezone = z.string().refine((tz) => DateTime.local().setZone(tz).isValid, {
  message: 'Not a valid IANA timezone (e.g. Asia/Kolkata)',
})

export const zTimeOfDay = z
  .string()
  .regex(/^([01]?\d|2[0-3]):[0-5]\d$/, 'Use 24-hour HH:mm, e.g. 09:30')

export const zProvider = z.enum(PROVIDER_IDS as [string, ...string[]])

export const zVars = z.record(z.string().min(1), z.string()).default({})

/** Accepts an ISO string or epoch millis; always yields epoch millis. */
export const zInstant: z.ZodType<number, z.ZodTypeDef, unknown> = z.union([
  z.number().int().positive(),
  z.string().transform((s, ctx) => {
    const dt = DateTime.fromISO(s, { setZone: true })
    if (!dt.isValid) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: `"${s}" is not a valid ISO date-time` })
      return z.NEVER
    }
    return dt.toMillis()
  }),
])

/* ------------------------------------------------------------- recipients */

export const zRecipientCreate = z.object({
  name: z.string().trim().min(1, 'Name is required').max(120),
  phone: z.string().trim().min(3, 'Phone number is required'),
  /** Used to interpret a local number, e.g. "IN" for 98765 43210. */
  defaultCountry: z.string().length(2).optional(),
  notes: z.string().max(2000).optional(),
  vars: zVars.optional(),
})

export const zRecipientUpdate = zRecipientCreate.partial().extend({
  archived: z.boolean().optional(),
})

export const zRecipientImport = z.object({
  defaultCountry: z.string().length(2).optional(),
  recipients: z.array(zRecipientCreate.omit({ defaultCountry: true })).min(1).max(2000),
})

/* ----------------------------------------------------------------- groups */

export const zGroupCreate = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).optional(),
  recipientIds: z.array(z.string()).default([]),
})

export const zGroupUpdate = zGroupCreate.partial()

/* -------------------------------------------------------------- templates */

export const zTemplateCreate = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().max(1000).optional(),
  body: z.string().min(1, 'Message body is required').max(4096),
  cloudTemplateName: z.string().max(512).nullish(),
  cloudLanguage: z.string().max(16).default('en_US'),
  cloudBodyParams: z.array(z.string()).default([]),
  cloudHeaderParams: z.array(z.string()).default([]),
})

export const zTemplateUpdate = zTemplateCreate.partial()

/* -------------------------------------------------------------- schedules */

export const zRecurrence = z.discriminatedUnion('type', [
  z.object({ type: z.literal('once') }),
  z.object({
    type: z.literal('interval'),
    every: z.number().int().min(1).max(1000),
    unit: z.enum(['minutes', 'hours', 'days']),
  }),
  z.object({
    type: z.literal('daily'),
    times: z.array(zTimeOfDay).min(1).max(24),
    interval: z.number().int().min(1).max(365).optional(),
  }),
  z.object({
    type: z.literal('weekly'),
    times: z.array(zTimeOfDay).min(1).max(24),
    weekdays: z.array(z.number().int().min(1).max(7)).min(1).max(7),
    interval: z.number().int().min(1).max(52).optional(),
  }),
  z.object({
    type: z.literal('monthly'),
    times: z.array(zTimeOfDay).min(1).max(24),
    daysOfMonth: z.array(z.number().int().min(-1).max(31)).min(1).max(31),
    interval: z.number().int().min(1).max(24).optional(),
  }),
  z.object({ type: z.literal('cron'), expression: z.string().min(5).max(200) }),
])

export const zTargets = z
  .object({
    recipientIds: z.array(z.string()).default([]),
    groupIds: z.array(z.string()).default([]),
  })
  .refine((t) => t.recipientIds.length + t.groupIds.length > 0, {
    message: 'Pick at least one recipient or group',
  })

export const zScheduleCreate = z.object({
  name: z.string().trim().min(1).max(120),
  templateId: z.string().min(1),
  targets: zTargets,
  timezone: zTimezone.optional(),
  recurrence: zRecurrence,
  startAt: zInstant.optional(),
  endAt: zInstant.nullish(),
  maxRuns: z.number().int().min(1).max(100_000).nullish(),
  provider: zProvider.optional(),
  vars: zVars.optional(),
  catchUpPolicy: z.enum(['skip', 'fire']).default('skip'),
  graceMinutes: z.number().int().min(0).max(10_080).default(60),
  throttleMs: z.number().int().min(0).max(60_000).nullish(),
})

export const zScheduleUpdate = zScheduleCreate.partial().extend({
  status: z.enum(['active', 'paused']).optional(),
})

/* --------------------------------------------------------------- previews */

export const zPreviewRequest = z.object({
  body: z.string().max(4096).optional(),
  templateId: z.string().optional(),
  recipientId: z.string().optional(),
  recipient: z.object({ name: z.string(), phone: z.string() }).optional(),
  timezone: zTimezone.optional(),
  at: zInstant.optional(),
  occurrence: z.number().int().min(1).default(1),
  vars: zVars.optional(),
})

export const zRecurrencePreview = z.object({
  recurrence: zRecurrence,
  timezone: zTimezone.optional(),
  startAt: zInstant.optional(),
  endAt: zInstant.nullish(),
  count: z.number().int().min(1).max(50).default(5),
})

/* ---------------------------------------------------------------- history */

export const zHistoryQuery = z.object({
  scheduleId: z.string().optional(),
  status: z.enum(['queued', 'sent', 'failed', 'skipped']).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  before: z.coerce.number().int().optional(),
})
