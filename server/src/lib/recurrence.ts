import { Cron } from 'croner'
import { DateTime } from 'luxon'
import type { Recurrence } from '../db/schema.js'

/**
 * Recurrence maths.
 *
 * Everything is computed in the schedule's IANA zone rather than in UTC, so a
 * "every weekday at 09:00" schedule stays at 09:00 local time across DST
 * transitions instead of drifting by an hour twice a year.
 */

export interface RecurrenceOptions {
  timezone: string
  /** Epoch ms. No occurrence is ever produced before this. */
  startAt: number
  /** Epoch ms. No occurrence is ever produced after this. */
  endAt?: number | null
  /** Epoch ms, exclusive: the returned occurrence is strictly later than this. */
  after: number
}

/** How far the day-scanner will look before giving up. ~5.5 years. */
const MAX_DAY_SCAN = 2000

/* ------------------------------------------------------------------ times */

function parseTime(value: string): { hour: number; minute: number } | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim())
  if (!m) return null
  const hour = Number.parseInt(m[1]!, 10)
  const minute = Number.parseInt(m[2]!, 10)
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null
  return { hour, minute }
}

function sortedTimes(times: string[]): { hour: number; minute: number }[] {
  return times
    .map(parseTime)
    .filter((t): t is { hour: number; minute: number } => t !== null)
    .sort((a, b) => a.hour - b.hour || a.minute - b.minute)
}

/* ------------------------------------------------------------------- core */

export function nextOccurrence(
  recurrence: Recurrence,
  opts: RecurrenceOptions,
): number | null {
  const zone = opts.timezone
  const start = DateTime.fromMillis(opts.startAt, { zone })
  if (!start.isValid) throw new Error(`Invalid timezone: ${zone}`)

  const bound = (ms: number | null): number | null => {
    if (ms === null) return null
    if (ms < opts.startAt) return null
    if (opts.endAt != null && ms > opts.endAt) return null
    return ms
  }

  switch (recurrence.type) {
    case 'once':
      return bound(opts.startAt > opts.after ? opts.startAt : null)

    case 'interval':
      return bound(nextInterval(recurrence, opts, start))

    case 'cron':
      return bound(nextCron(recurrence.expression, zone, opts.after))

    case 'daily':
    case 'weekly':
    case 'monthly':
      return bound(nextByDayScan(recurrence, opts, start))
  }
}

function nextInterval(
  rec: Extract<Recurrence, { type: 'interval' }>,
  opts: RecurrenceOptions,
  start: DateTime,
): number | null {
  const every = Math.max(1, Math.floor(rec.every))
  if (opts.after < opts.startAt) return opts.startAt

  const approxMs = { minutes: 60_000, hours: 3_600_000, days: 86_400_000 }[rec.unit]
  const elapsed = opts.after - opts.startAt
  // Jump most of the way in one step, then walk the last few (DST-safe).
  const jumps = Math.max(0, Math.floor(elapsed / (approxMs * every)) - 1)

  let cursor = start.plus({ [rec.unit]: jumps * every })
  for (let i = 0; i < 1000; i++) {
    if (cursor.toMillis() > opts.after) return cursor.toMillis()
    cursor = cursor.plus({ [rec.unit]: every })
  }
  return null
}

function nextCron(expression: string, timezone: string, after: number): number | null {
  // No callback is passed, so croner parses without scheduling a timer.
  const cron = new Cron(expression, { timezone })
  const next = cron.nextRun(new Date(after))
  return next ? next.getTime() : null
}

function nextByDayScan(
  rec: Extract<Recurrence, { type: 'daily' | 'weekly' | 'monthly' }>,
  opts: RecurrenceOptions,
  start: DateTime,
): number | null {
  const zone = opts.timezone
  const times = sortedTimes(rec.times)
  if (times.length === 0) return null

  const interval = Math.max(1, Math.floor(rec.interval ?? 1))
  const from = Math.max(opts.after, opts.startAt - 1)
  const scanStart = DateTime.fromMillis(from, { zone }).startOf('day')
  const startDay = start.startOf('day')
  const anchor = anchorDay(rec, startDay)

  for (let i = 0; i < MAX_DAY_SCAN; i++) {
    const day = scanStart.plus({ days: i })
    if (opts.endAt != null && day.toMillis() > opts.endAt + 86_400_000) return null
    if (day < startDay) continue
    if (!dayMatches(rec, day, anchor, interval)) continue

    for (const t of times) {
      const dt = day.set({ hour: t.hour, minute: t.minute, second: 0, millisecond: 0 })
      const ms = dt.toMillis()
      if (ms > opts.after && ms >= opts.startAt) return ms
    }
  }
  return null
}

/**
 * The day an "every N weeks/months" cadence counts from.
 *
 * Counting from the start date would be wrong: "every 2 weeks on Monday"
 * created on a Friday should fire the very next Monday, then fortnightly from
 * there — not skip a fortnight because the start date happened to land in an
 * odd week. So the cadence is anchored on the first day that actually matches
 * the pattern.
 */
function anchorDay(
  rec: Extract<Recurrence, { type: 'daily' | 'weekly' | 'monthly' }>,
  startDay: DateTime,
): DateTime {
  if (rec.type === 'daily') return startDay

  for (let i = 0; i < 400; i++) {
    const day = startDay.plus({ days: i })
    if (matchesPattern(rec, day)) return day
  }
  return startDay
}

/** Day-of-week / day-of-month match, ignoring the every-N interval. */
function matchesPattern(
  rec: Extract<Recurrence, { type: 'weekly' | 'monthly' }>,
  day: DateTime,
): boolean {
  if (rec.type === 'weekly') {
    // Luxon weekday: 1 = Monday ... 7 = Sunday (ISO)
    return rec.weekdays.includes(day.weekday)
  }
  const lastDay = day.daysInMonth ?? 31
  return rec.daysOfMonth.some((d) =>
    // Day 31 in a 30-day month clamps to the last day rather than skipping.
    d === -1 ? day.day === lastDay : day.day === Math.min(d, lastDay),
  )
}

function dayMatches(
  rec: Extract<Recurrence, { type: 'daily' | 'weekly' | 'monthly' }>,
  day: DateTime,
  anchor: DateTime,
  interval: number,
): boolean {
  if (rec.type === 'daily') {
    if (interval === 1) return true
    const diff = Math.round(day.diff(anchor, 'days').days)
    return diff >= 0 && diff % interval === 0
  }

  if (!matchesPattern(rec, day)) return false
  if (interval === 1) return true

  if (rec.type === 'weekly') {
    const weeksApart = Math.round(day.startOf('week').diff(anchor.startOf('week'), 'weeks').weeks)
    return weeksApart >= 0 && weeksApart % interval === 0
  }

  const monthsApart = (day.year - anchor.year) * 12 + (day.month - anchor.month)
  return monthsApart >= 0 && monthsApart % interval === 0
}

/* --------------------------------------------------------------- previews */

/** The next `count` fire times — powers the "Next runs" list in the app. */
export function previewOccurrences(
  recurrence: Recurrence,
  opts: Omit<RecurrenceOptions, 'after'> & { after?: number },
  count = 5,
): number[] {
  const out: number[] = []
  let cursor = opts.after ?? Date.now() - 1

  for (let i = 0; i < count; i++) {
    const next = nextOccurrence(recurrence, { ...opts, after: cursor })
    if (next === null) break
    out.push(next)
    cursor = next
  }
  return out
}

/* ------------------------------------------------------------- validation */

export function validateRecurrence(rec: Recurrence): string[] {
  const issues: string[] = []
  const checkTimes = (times: string[]) => {
    if (times.length === 0) issues.push('Pick at least one time of day')
    for (const t of times) if (!parseTime(t)) issues.push(`"${t}" is not a valid HH:mm time`)
  }

  switch (rec.type) {
    case 'once':
      break
    case 'interval':
      if (!Number.isFinite(rec.every) || rec.every < 1) issues.push('Interval must be at least 1')
      if (rec.unit === 'minutes' && rec.every < 5) {
        issues.push('Intervals under 5 minutes are not allowed (WhatsApp rate limits)')
      }
      break
    case 'daily':
      checkTimes(rec.times)
      break
    case 'weekly':
      checkTimes(rec.times)
      if (rec.weekdays.length === 0) issues.push('Pick at least one weekday')
      if (rec.weekdays.some((d) => d < 1 || d > 7)) issues.push('Weekdays must be 1 (Mon) to 7 (Sun)')
      break
    case 'monthly':
      checkTimes(rec.times)
      if (rec.daysOfMonth.length === 0) issues.push('Pick at least one day of the month')
      if (rec.daysOfMonth.some((d) => d !== -1 && (d < 1 || d > 31))) {
        issues.push('Days of month must be 1-31, or -1 for the last day')
      }
      break
    case 'cron':
      try {
        new Cron(rec.expression)
      } catch (err) {
        issues.push(`Invalid cron expression: ${(err as Error).message}`)
      }
      break
  }
  return issues
}

/* ------------------------------------------------------------ description */

const WEEKDAY_NAMES = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** Human-readable summary shown on the schedule card. */
export function describeRecurrence(rec: Recurrence, timezone?: string): string {
  const tz = timezone ? ` (${timezone})` : ''
  const at = (times: string[]) => (times.length ? ` at ${times.join(', ')}` : '')
  const every = (n?: number) => (n && n > 1 ? `every ${n} ` : '')

  switch (rec.type) {
    case 'once':
      return `Once${tz}`
    case 'interval':
      return `Every ${rec.every} ${rec.every === 1 ? rec.unit.slice(0, -1) : rec.unit}${tz}`
    case 'daily':
      return `${every(rec.interval) ? `Every ${rec.interval} days` : 'Daily'}${at(rec.times)}${tz}`
    case 'weekly': {
      const days = [...rec.weekdays].sort().map((d) => WEEKDAY_NAMES[d]).join(', ')
      const prefix = rec.interval && rec.interval > 1 ? `Every ${rec.interval} weeks on` : 'Weekly on'
      return `${prefix} ${days}${at(rec.times)}${tz}`
    }
    case 'monthly': {
      const days = rec.daysOfMonth
        .map((d) => (d === -1 ? 'the last day' : `the ${ordinalDay(d)}`))
        .join(', ')
      const prefix = rec.interval && rec.interval > 1 ? `Every ${rec.interval} months on` : 'Monthly on'
      return `${prefix} ${days}${at(rec.times)}${tz}`
    }
    case 'cron':
      return `Cron: ${rec.expression}${tz}`
  }
}

function ordinalDay(n: number): string {
  const abs = n % 100
  if (abs >= 11 && abs <= 13) return `${n}th`
  return `${n}${({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`
}
