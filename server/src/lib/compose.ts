import { DateTime } from 'luxon'
import type { Recipient, Schedule, Template } from '../db/schema.js'
import { render } from './template.js'

export interface ComposeInput {
  template: Pick<Template, 'body' | 'cloudBodyParams' | 'cloudHeaderParams'>
  recipient: Pick<Recipient, 'name' | 'phone'> & { vars?: Record<string, string> }
  timezone: string
  /** Epoch ms this message is scheduled for. */
  at: number
  occurrence: number
  vars?: Record<string, string>
}

export interface ComposedMessage {
  body: string
  cloudBodyParams: string[]
  cloudHeaderParams: string[]
  missing: string[]
  unknown: string[]
}

/**
 * Turns a template plus one recipient into the exact text that will be sent.
 *
 * Rendering happens at send time, not at schedule time — that is the whole
 * point of {{date}} and {{day}}: the values must reflect the instant the
 * message actually goes out, in the schedule's own timezone.
 */
export function compose(input: ComposeInput): ComposedMessage {
  const at = DateTime.fromMillis(input.at, { zone: input.timezone })

  const ctx = {
    at,
    recipient: {
      name: input.recipient.name,
      phone: input.recipient.phone,
      vars: input.recipient.vars ?? {},
    },
    custom: input.vars ?? {},
    occurrence: input.occurrence,
    onMissing: 'empty' as const,
  }

  const body = render(input.template.body, ctx)
  const missing = new Set(body.missing)
  const unknown = new Set(body.unknown)

  const renderList = (list: string[]) =>
    list.map((expr) => {
      const r = render(expr, ctx)
      for (const m of r.missing) missing.add(m)
      for (const u of r.unknown) unknown.add(u)
      return r.text
    })

  return {
    body: body.text,
    cloudBodyParams: renderList(input.template.cloudBodyParams ?? []),
    cloudHeaderParams: renderList(input.template.cloudHeaderParams ?? []),
    missing: [...missing],
    unknown: [...unknown],
  }
}

/** Merges schedule-level and recipient-level custom variables. */
export function mergedVars(schedule: Pick<Schedule, 'vars'>, recipient: Pick<Recipient, 'vars'>) {
  return { ...(schedule.vars ?? {}), ...(recipient.vars ?? {}) }
}
