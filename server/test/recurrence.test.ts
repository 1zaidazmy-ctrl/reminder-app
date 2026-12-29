import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import type { Recurrence } from '../src/db/schema.js'
import {
  describeRecurrence,
  nextOccurrence,
  previewOccurrences,
  validateRecurrence,
} from '../src/lib/recurrence.js'

const TZ = 'Asia/Kolkata'
const ms = (iso: string, zone = TZ) => DateTime.fromISO(iso, { zone }).toMillis()
const show = (n: number | null, zone = TZ) =>
  n === null ? null : DateTime.fromMillis(n, { zone }).toFormat('yyyy-LL-dd HH:mm')

// Friday, 21 August 2026, 08:00 local.
const START = ms('2026-08-21T08:00:00')

const next = (rec: Recurrence, after: number, over: Record<string, unknown> = {}) =>
  nextOccurrence(rec, { timezone: TZ, startAt: START, after, ...over })

describe('once', () => {
  it('fires exactly once', () => {
    expect(show(next({ type: 'once' }, START - 1))).toBe('2026-08-21 08:00')
    expect(next({ type: 'once' }, START)).toBeNull()
  })
})

describe('daily', () => {
  const rec: Recurrence = { type: 'daily', times: ['09:00', '18:30'] }

  it('walks through each time of day', () => {
    expect(show(next(rec, START))).toBe('2026-08-21 09:00')
    expect(show(next(rec, ms('2026-08-21T09:00:00')))).toBe('2026-08-21 18:30')
    expect(show(next(rec, ms('2026-08-21T18:30:00')))).toBe('2026-08-22 09:00')
  })

  it('honours a multi-day interval', () => {
    const every3: Recurrence = { type: 'daily', times: ['09:00'], interval: 3 }
    expect(show(next(every3, START))).toBe('2026-08-21 09:00')
    expect(show(next(every3, ms('2026-08-21T09:00:00')))).toBe('2026-08-24 09:00')
  })
})

describe('weekly', () => {
  // Monday, Wednesday, Friday at 07:00.
  const rec: Recurrence = { type: 'weekly', times: ['07:00'], weekdays: [1, 3, 5] }

  it('picks the next matching weekday', () => {
    // Start is Friday 08:00, so 07:00 Friday has passed.
    expect(show(next(rec, START))).toBe('2026-08-24 07:00') // Monday
    expect(show(next(rec, ms('2026-08-24T07:00:00')))).toBe('2026-08-26 07:00') // Wednesday
  })

  it('produces only the requested weekdays', () => {
    const upcoming = previewOccurrences(rec, { timezone: TZ, startAt: START, after: START }, 6)
    for (const at of upcoming) {
      expect([1, 3, 5]).toContain(DateTime.fromMillis(at, { zone: TZ }).weekday)
    }
  })

  it('honours a fortnightly interval', () => {
    const fortnightly: Recurrence = {
      type: 'weekly',
      times: ['07:00'],
      weekdays: [1],
      interval: 2,
    }
    const upcoming = previewOccurrences(
      fortnightly,
      { timezone: TZ, startAt: START, after: START },
      3,
    ).map((v) => show(v))
    expect(upcoming).toEqual(['2026-08-24 07:00', '2026-09-07 07:00', '2026-09-21 07:00'])
  })
})

describe('monthly', () => {
  it('fires on the requested day each month', () => {
    const rec: Recurrence = { type: 'monthly', times: ['10:00'], daysOfMonth: [1, 15] }
    const upcoming = previewOccurrences(rec, { timezone: TZ, startAt: START, after: START }, 3).map(
      (v) => show(v),
    )
    expect(upcoming).toEqual(['2026-09-01 10:00', '2026-09-15 10:00', '2026-10-01 10:00'])
  })

  it('supports the last day of the month', () => {
    const rec: Recurrence = { type: 'monthly', times: ['23:00'], daysOfMonth: [-1] }
    const upcoming = previewOccurrences(rec, { timezone: TZ, startAt: START, after: START }, 3).map(
      (v) => show(v),
    )
    expect(upcoming).toEqual(['2026-08-31 23:00', '2026-09-30 23:00', '2026-10-31 23:00'])
  })

  it('clamps day 31 to the last day of a short month', () => {
    const rec: Recurrence = { type: 'monthly', times: ['09:00'], daysOfMonth: [31] }
    const feb = previewOccurrences(
      rec,
      { timezone: TZ, startAt: ms('2027-02-01T00:00:00'), after: ms('2027-02-01T00:00:00') },
      1,
    ).map((v) => show(v))
    expect(feb).toEqual(['2027-02-28 09:00'])
  })
})

describe('interval', () => {
  it('steps by a fixed amount', () => {
    const rec: Recurrence = { type: 'interval', every: 30, unit: 'minutes' }
    expect(show(next(rec, START))).toBe('2026-08-21 08:30')
    expect(show(next(rec, ms('2026-08-21T08:30:00')))).toBe('2026-08-21 09:00')
  })

  it('lands on the right slot after a long gap without drifting', () => {
    const rec: Recurrence = { type: 'interval', every: 2, unit: 'hours' }
    // 30 days later: slots stay on the original 08:00 phase.
    expect(show(next(rec, ms('2026-09-20T09:15:00')))).toBe('2026-09-20 10:00')
  })
})

describe('cron', () => {
  it('delegates to the cron parser', () => {
    const rec: Recurrence = { type: 'cron', expression: '0 9 * * 1-5' }
    // Start is Friday 08:00, and Friday is inside 1-5.
    expect(show(next(rec, START))).toBe('2026-08-21 09:00')
  })

  it('skips the weekend', () => {
    const rec: Recurrence = { type: 'cron', expression: '0 9 * * 1-5' }
    expect(show(next(rec, ms('2026-08-21T09:00:00')))).toBe('2026-08-24 09:00')
  })
})

describe('timezone and DST', () => {
  it('keeps local wall-clock time across a DST change', () => {
    // London springs forward on 29 March 2026.
    const zone = 'Europe/London'
    const startAt = DateTime.fromISO('2026-03-27T09:00:00', { zone }).toMillis()
    const rec: Recurrence = { type: 'daily', times: ['09:00'] }

    const upcoming = previewOccurrences(rec, { timezone: zone, startAt, after: startAt }, 4)
    for (const at of upcoming) {
      expect(DateTime.fromMillis(at, { zone }).toFormat('HH:mm')).toBe('09:00')
    }
    // The UTC offset really did change mid-sequence.
    const offsets = new Set(upcoming.map((at) => DateTime.fromMillis(at, { zone }).offset))
    expect(offsets.size).toBe(2)
  })
})

describe('bounds', () => {
  it('stops at endAt', () => {
    const rec: Recurrence = { type: 'daily', times: ['09:00'] }
    const endAt = ms('2026-08-23T23:59:00')
    const upcoming = previewOccurrences(rec, { timezone: TZ, startAt: START, endAt, after: START }, 10)
    expect(upcoming.map((v) => show(v))).toEqual([
      '2026-08-21 09:00',
      '2026-08-22 09:00',
      '2026-08-23 09:00',
    ])
  })

  it('never returns anything before startAt', () => {
    const rec: Recurrence = { type: 'daily', times: ['09:00'] }
    expect(next(rec, START - 10 * 86_400_000)).toBeGreaterThanOrEqual(START)
  })
})

describe('validation', () => {
  it('rejects an empty weekday list', () => {
    expect(validateRecurrence({ type: 'weekly', times: ['09:00'], weekdays: [] }).length).toBe(1)
  })

  it('rejects a malformed time', () => {
    expect(validateRecurrence({ type: 'daily', times: ['9am'] }).length).toBe(1)
  })

  it('rejects an over-frequent interval', () => {
    expect(
      validateRecurrence({ type: 'interval', every: 1, unit: 'minutes' }).join(' '),
    ).toContain('5 minutes')
  })

  it('rejects a bad cron expression', () => {
    expect(validateRecurrence({ type: 'cron', expression: 'not a cron' }).length).toBe(1)
  })

  it('accepts a good recurrence', () => {
    expect(validateRecurrence({ type: 'weekly', times: ['09:00'], weekdays: [1, 5] })).toEqual([])
  })
})

describe('descriptions', () => {
  it('reads naturally', () => {
    expect(describeRecurrence({ type: 'weekly', times: ['09:00'], weekdays: [1, 3] })).toBe(
      'Weekly on Mon, Wed at 09:00',
    )
    expect(describeRecurrence({ type: 'monthly', times: ['10:00'], daysOfMonth: [-1] })).toBe(
      'Monthly on the last day at 10:00',
    )
    expect(describeRecurrence({ type: 'interval', every: 2, unit: 'hours' })).toBe('Every 2 hours')
  })
})
