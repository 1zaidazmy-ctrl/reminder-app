/**
 * Date formatting for the UI.
 *
 * Deliberately uses Intl rather than a date library: the server owns all
 * scheduling maths, so the app only ever has to *display* an instant.
 */

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const WEEKDAY_LABELS = WEEKDAYS

export function weekdayLabel(iso: number): string {
  return WEEKDAYS[iso - 1] ?? '?'
}

export function formatDateTime(ms: number | null | undefined, timezone?: string): string {
  if (!ms) return '—'
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(ms))
}

export function formatDate(ms: number | null | undefined, timezone?: string): string {
  if (!ms) return '—'
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(ms))
}

export function formatTime(ms: number | null | undefined, timezone?: string): string {
  if (!ms) return '—'
  return new Intl.DateTimeFormat(undefined, {
    hour: 'numeric',
    minute: '2-digit',
    ...(timezone ? { timeZone: timezone } : {}),
  }).format(new Date(ms))
}

/** "in 3 hours" / "2 days ago" — the headline on every schedule card. */
export function formatRelative(ms: number | null | undefined): string {
  if (!ms) return '—'

  const diff = ms - Date.now()
  const abs = Math.abs(diff)
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' })

  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['second', 1000],
    ['minute', 60_000],
    ['hour', 3_600_000],
    ['day', 86_400_000],
    ['week', 7 * 86_400_000],
    ['month', 30 * 86_400_000],
    ['year', 365 * 86_400_000],
  ]

  let chosen: [Intl.RelativeTimeFormatUnit, number] = units[0]!
  for (const unit of units) {
    if (abs >= unit[1]) chosen = unit
  }
  if (abs < 45_000) return diff >= 0 ? 'in a moment' : 'just now'

  return rtf.format(Math.round(diff / chosen[1]), chosen[0])
}

/** Turns "09:30" into "9:30 AM" for display, leaving storage 24-hour. */
export function formatTimeOfDay(value: string): string {
  const [h, m] = value.split(':').map(Number)
  if (h === undefined || m === undefined || Number.isNaN(h)) return value

  const suffix = h < 12 ? 'AM' : 'PM'
  const hour12 = h % 12 === 0 ? 12 : h % 12
  return `${hour12}:${String(m).padStart(2, '0')} ${suffix}`
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

export function toTimeOfDay(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`
}

export function fromTimeOfDay(value: string, base = new Date()): Date {
  const [h, m] = value.split(':').map(Number)
  const d = new Date(base)
  d.setHours(h ?? 9, m ?? 0, 0, 0)
  return d
}

export function ordinalDay(n: number): string {
  if (n === -1) return 'Last day'
  const abs = n % 100
  if (abs >= 11 && abs <= 13) return `${n}th`
  const suffix = ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'
  return `${n}${suffix}`
}

export function pluralize(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`
}

/** The device's IANA zone, used as the default for new schedules. */
export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}
