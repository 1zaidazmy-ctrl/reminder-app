import { DateTime, type DurationLikeObject } from 'luxon'

/**
 * Template variable engine.
 *
 * Grammar:  {{ token [ +N unit | -N unit ]* [ | format ]* }}
 *
 *   {{date}}                        21 Aug 2026
 *   {{date+1d}}                     22 Aug 2026
 *   {{day}}                         Friday
 *   {{day+2d}}                      Sunday
 *   {{time}}                        5:30 PM
 *   {{time+30m | HH:mm}}            18:00
 *   {{date+1w | cccc, d LLLL}}      Friday, 28 August
 *   {{date | ordinal}}              21st
 *   {{date+1d | relative}}          in 1 day
 *   {{name}}                        Priya
 *   {{firstname | upper}}           PRIYA
 *   {{custom.invoice}}              INV-2031
 *   {{n}}                           7        (7th time this schedule has run)
 *
 * `\{{...}}` renders a literal `{{...}}`.
 */

/* ------------------------------------------------------------------ types */

export interface RenderContext {
  /** The instant this message is (or would be) sent. */
  at: DateTime
  recipient?: { name?: string | null; phone?: string | null; vars?: Record<string, string> }
  /** Schedule-level custom variables. Recipient vars take precedence. */
  custom?: Record<string, string>
  /** 1-based occurrence number of the run. */
  occurrence?: number
  formats?: Partial<Record<'date' | 'time' | 'day' | 'datetime', string>>
  /** What to emit for a token that resolves to nothing. Default: 'empty'. */
  onMissing?: 'empty' | 'keep' | 'placeholder'
}

export interface RenderResult {
  text: string
  /** Tokens that resolved to nothing — surfaced in the editor as warnings. */
  missing: string[]
  /** Tokens the engine did not recognise at all. */
  unknown: string[]
}

export interface VariableDoc {
  token: string
  label: string
  group: 'date' | 'recipient' | 'run' | 'custom'
  example: string
  supportsOffset: boolean
}

/* -------------------------------------------------------------- constants */

const DEFAULT_FORMATS = {
  date: 'd LLL yyyy',
  time: 'h:mm a',
  day: 'cccc',
  datetime: "d LLL yyyy, h:mm a",
} as const

const UNITS: Record<string, keyof DurationLikeObject> = {
  y: 'years', yr: 'years', yrs: 'years', year: 'years', years: 'years',
  mo: 'months', mon: 'months', mos: 'months', month: 'months', months: 'months',
  w: 'weeks', wk: 'weeks', wks: 'weeks', week: 'weeks', weeks: 'weeks',
  d: 'days', day: 'days', days: 'days',
  h: 'hours', hr: 'hours', hrs: 'hours', hour: 'hours', hours: 'hours',
  m: 'minutes', min: 'minutes', mins: 'minutes', minute: 'minutes', minutes: 'minutes',
  s: 'seconds', sec: 'seconds', secs: 'seconds', second: 'seconds', seconds: 'seconds',
}

/** Date tokens: token name -> Luxon format (or a resolver). */
const DATE_TOKENS: Record<string, string | ((dt: DateTime) => string)> = {
  date: DEFAULT_FORMATS.date,
  day: DEFAULT_FORMATS.day,
  weekday: DEFAULT_FORMATS.day,
  shortday: 'ccc',
  time: DEFAULT_FORMATS.time,
  datetime: DEFAULT_FORMATS.datetime,
  dayofmonth: 'd',
  month: 'LLLL',
  shortmonth: 'LLL',
  monthnum: 'L',
  year: 'yyyy',
  hour: 'HH',
  minute: 'mm',
  week: (dt) => String(dt.weekNumber),
  quarter: (dt) => `Q${dt.quarter}`,
  iso: (dt) => dt.toISO() ?? '',
  isodate: (dt) => dt.toISODate() ?? '',
  unix: (dt) => String(Math.floor(dt.toMillis() / 1000)),
  ordinal: (dt) => ordinal(dt.day),
}

const CASE_TRANSFORMS = new Set(['upper', 'lower', 'title', 'trim', 'ordinal', 'relative'])

const NAMED_FORMATS: Record<string, string> = {
  short: 'd/L/yyyy',
  long: 'd LLLL yyyy',
  full: 'cccc, d LLLL yyyy',
  '12h': 'h:mm a',
  '24h': 'HH:mm',
  usdate: 'L/d/yyyy',
  eudate: 'd/L/yyyy',
}

/**
 * token, offsets, pipes.
 * Escaped form `\{{...}}` is captured by the leading group so it survives.
 */
const TOKEN_RE =
  /(\\)?\{\{\s*([A-Za-z][\w]*(?:\.[\w-]+)*)\s*((?:[+-]\s*\d+\s*[A-Za-z]*\s*)*)((?:\|[^}]*)*)\}\}/g

/* ------------------------------------------------------------------ utils */

export function ordinal(n: number): string {
  const abs = Math.abs(n) % 100
  const last = abs % 10
  if (abs >= 11 && abs <= 13) return `${n}th`
  if (last === 1) return `${n}st`
  if (last === 2) return `${n}nd`
  if (last === 3) return `${n}rd`
  return `${n}th`
}

function titleCase(s: string): string {
  return s.replace(/\w\S*/g, (w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase())
}

function parseOffsets(raw: string): DurationLikeObject {
  const duration: DurationLikeObject = {}
  const re = /([+-])\s*(\d+)\s*([A-Za-z]*)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw))) {
    const sign = m[1] === '-' ? -1 : 1
    const amount = Number.parseInt(m[2]!, 10)
    // A bare number means days: {{date+1}} === {{date+1d}}
    const unit = UNITS[(m[3] || 'd').toLowerCase()]
    if (!unit || !Number.isFinite(amount)) continue
    duration[unit] = ((duration[unit] as number | undefined) ?? 0) + sign * amount
  }
  return duration
}

function applyTransform(value: string, transform: string, dt: DateTime | null, base: DateTime) {
  switch (transform) {
    case 'upper':
      return value.toUpperCase()
    case 'lower':
      return value.toLowerCase()
    case 'title':
      return titleCase(value)
    case 'trim':
      return value.trim()
    case 'ordinal': {
      if (dt) return ordinal(dt.day)
      const n = Number.parseInt(value, 10)
      return Number.isFinite(n) ? ordinal(n) : value
    }
    case 'relative':
      return dt ? (dt.toRelative({ base }) ?? value) : value
    default:
      return value
  }
}

/* ----------------------------------------------------------------- render */

export function render(input: string, ctx: RenderContext): RenderResult {
  const missing = new Set<string>()
  const unknown = new Set<string>()
  const onMissing = ctx.onMissing ?? 'empty'
  const formats = { ...DEFAULT_FORMATS, ...(ctx.formats ?? {}) }
  const base = ctx.at

  const customVars: Record<string, string> = {
    ...(ctx.custom ?? {}),
    ...(ctx.recipient?.vars ?? {}),
  }

  const text = input.replace(
    TOKEN_RE,
    (whole, escaped: string | undefined, token: string, offsets: string, pipes: string) => {
      if (escaped) return whole.slice(1) // \{{x}} -> {{x}}

      const key = token.toLowerCase()
      const segments = pipes
        .split('|')
        .map((s) => s.trim())
        .filter(Boolean)

      const fallback = () => {
        missing.add(token)
        if (onMissing === 'keep') return whole
        if (onMissing === 'placeholder') return `[${token}]`
        return ''
      }

      // --- date-derived tokens -------------------------------------------
      const dateSpec = DATE_TOKENS[key]
      if (dateSpec !== undefined) {
        const shifted = base.plus(parseOffsets(offsets))
        let value: string
        let stillDate: DateTime | null = shifted

        const defaults: Record<string, string> = {
          date: formats.date!,
          time: formats.time!,
          day: formats.day!,
          weekday: formats.day!,
          datetime: formats.datetime!,
        }
        const defaultFormat = defaults[key] ?? dateSpec

        value =
          typeof defaultFormat === 'function'
            ? defaultFormat(shifted)
            : shifted.toFormat(defaultFormat)

        for (const seg of segments) {
          if (CASE_TRANSFORMS.has(seg.toLowerCase())) {
            value = applyTransform(value, seg.toLowerCase(), stillDate, base)
            if (seg.toLowerCase() === 'relative') stillDate = null
          } else {
            const fmt = NAMED_FORMATS[seg.toLowerCase()] ?? stripQuotes(seg)
            value = shifted.toFormat(fmt)
          }
        }
        return value
      }

      // --- recipient / run tokens ----------------------------------------
      let value: string | undefined

      switch (key) {
        case 'name':
        case 'recipient.name':
          value = ctx.recipient?.name ?? undefined
          break
        case 'firstname':
          value = ctx.recipient?.name?.trim().split(/\s+/)[0]
          break
        case 'lastname': {
          const parts = ctx.recipient?.name?.trim().split(/\s+/) ?? []
          value = parts.length > 1 ? parts[parts.length - 1] : undefined
          break
        }
        case 'phone':
        case 'recipient.phone':
          value = ctx.recipient?.phone ?? undefined
          break
        case 'n':
        case 'index':
        case 'occurrence':
          value = ctx.occurrence !== undefined ? String(ctx.occurrence) : undefined
          break
        default: {
          if (key.startsWith('custom.') || key.startsWith('var.')) {
            value = customVars[token.slice(token.indexOf('.') + 1)]
          } else {
            // Bare unknown token: fall back to a custom variable of that name.
            value = customVars[token]
            if (value === undefined) unknown.add(token)
          }
        }
      }

      if (value === undefined || value === '') return fallback()

      for (const seg of segments) {
        const lower = seg.toLowerCase()
        if (CASE_TRANSFORMS.has(lower)) value = applyTransform(value, lower, null, base)
      }
      return value
    },
  )

  return { text, missing: [...missing], unknown: [...unknown] }
}

function stripQuotes(s: string): string {
  if ((s.startsWith('"') && s.endsWith('"')) || (s.startsWith("'") && s.endsWith("'"))) {
    return s.slice(1, -1)
  }
  return s
}

/* --------------------------------------------------------------- analysis */

/** Every token referenced by a template, in order of first appearance. */
export function extractTokens(input: string): string[] {
  const found: string[] = []
  const re = new RegExp(TOKEN_RE.source, 'g')
  let m: RegExpExecArray | null
  while ((m = re.exec(input))) {
    if (m[1]) continue // escaped
    const token = m[2]!
    if (!found.includes(token)) found.push(token)
  }
  return found
}

/** Static check used by the template editor before saving. */
export function validateTemplate(input: string): { ok: boolean; issues: string[] } {
  const issues: string[] = []

  const opens = (input.match(/\{\{/g) ?? []).length
  const closes = (input.match(/\}\}/g) ?? []).length
  if (opens !== closes) issues.push(`Unbalanced braces: ${opens} "{{" vs ${closes} "}}"`)

  const probe = render(input, {
    at: DateTime.now(),
    recipient: { name: 'Test User', phone: '+10000000000' },
    occurrence: 1,
    onMissing: 'empty',
  })
  for (const token of probe.unknown) {
    issues.push(`Unknown variable "{{${token}}}" — it will render as empty text`)
  }
  if (input.trim().length === 0) issues.push('Message body is empty')
  if (input.length > 4096) issues.push(`Body is ${input.length} characters; WhatsApp allows 4096`)

  return { ok: issues.length === 0, issues }
}

/* ---------------------------------------------------------------- catalog */

/** Drives the variable picker in the mobile app. Single source of truth. */
export const VARIABLE_CATALOG: VariableDoc[] = [
  { token: 'date', label: 'Date', group: 'date', example: '21 Aug 2026', supportsOffset: true },
  { token: 'day', label: 'Day name', group: 'date', example: 'Friday', supportsOffset: true },
  { token: 'shortday', label: 'Day (short)', group: 'date', example: 'Fri', supportsOffset: true },
  { token: 'time', label: 'Time', group: 'date', example: '5:30 PM', supportsOffset: true },
  { token: 'datetime', label: 'Date + time', group: 'date', example: '21 Aug 2026, 5:30 PM', supportsOffset: true },
  { token: 'dayofmonth', label: 'Day of month', group: 'date', example: '21', supportsOffset: true },
  { token: 'ordinal', label: 'Day, ordinal', group: 'date', example: '21st', supportsOffset: true },
  { token: 'month', label: 'Month', group: 'date', example: 'August', supportsOffset: true },
  { token: 'shortmonth', label: 'Month (short)', group: 'date', example: 'Aug', supportsOffset: true },
  { token: 'year', label: 'Year', group: 'date', example: '2026', supportsOffset: true },
  { token: 'week', label: 'ISO week number', group: 'date', example: '34', supportsOffset: true },
  { token: 'quarter', label: 'Quarter', group: 'date', example: 'Q3', supportsOffset: true },
  { token: 'isodate', label: 'ISO date', group: 'date', example: '2026-08-21', supportsOffset: true },
  { token: 'name', label: 'Recipient name', group: 'recipient', example: 'Priya Sharma', supportsOffset: false },
  { token: 'firstname', label: 'First name', group: 'recipient', example: 'Priya', supportsOffset: false },
  { token: 'lastname', label: 'Last name', group: 'recipient', example: 'Sharma', supportsOffset: false },
  { token: 'phone', label: 'Phone number', group: 'recipient', example: '+919876543210', supportsOffset: false },
  { token: 'n', label: 'Run number', group: 'run', example: '7', supportsOffset: false },
  { token: 'custom.key', label: 'Custom variable', group: 'custom', example: 'your value', supportsOffset: false },
]

export const FORMAT_HINTS = [
  { spec: 'cccc', example: 'Friday' },
  { spec: 'ccc', example: 'Fri' },
  { spec: 'd LLLL yyyy', example: '21 August 2026' },
  { spec: 'dd/LL/yyyy', example: '21/08/2026' },
  { spec: 'yyyy-LL-dd', example: '2026-08-21' },
  { spec: 'HH:mm', example: '17:30' },
  { spec: 'h:mm a', example: '5:30 PM' },
  { spec: 'upper', example: 'FRIDAY' },
  { spec: 'ordinal', example: '21st' },
  { spec: 'relative', example: 'in 3 days' },
]
