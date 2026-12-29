import { DateTime } from 'luxon'
import { describe, expect, it } from 'vitest'
import { extractTokens, render, validateTemplate } from '../src/lib/template.js'

// Friday, 21 August 2026, 17:30 in Kolkata.
const AT = DateTime.fromISO('2026-08-21T17:30:00', { zone: 'Asia/Kolkata' })

const ctx = (over: Partial<Parameters<typeof render>[1]> = {}) => ({
  at: AT,
  recipient: { name: 'Priya Sharma', phone: '+919876543210' },
  occurrence: 7,
  ...over,
})

describe('date tokens', () => {
  it('renders the basics', () => {
    expect(render('{{date}}', ctx()).text).toBe('21 Aug 2026')
    expect(render('{{day}}', ctx()).text).toBe('Friday')
    expect(render('{{shortday}}', ctx()).text).toBe('Fri')
    expect(render('{{time}}', ctx()).text).toBe('5:30 PM')
    expect(render('{{month}}', ctx()).text).toBe('August')
    expect(render('{{year}}', ctx()).text).toBe('2026')
    expect(render('{{isodate}}', ctx()).text).toBe('2026-08-21')
  })

  it('applies offsets', () => {
    expect(render('{{date+1d}}', ctx()).text).toBe('22 Aug 2026')
    expect(render('{{day+2d}}', ctx()).text).toBe('Sunday')
    expect(render('{{date-1w}}', ctx()).text).toBe('14 Aug 2026')
    expect(render('{{month+1mo}}', ctx()).text).toBe('September')
    expect(render('{{year+1y}}', ctx()).text).toBe('2027')
  })

  it('treats a bare offset number as days', () => {
    expect(render('{{date+3}}', ctx()).text).toBe(render('{{date+3d}}', ctx()).text)
  })

  it('combines multiple offsets', () => {
    expect(render('{{datetime+1d+30m}}', ctx()).text).toBe('22 Aug 2026, 6:00 PM')
  })

  it('applies time offsets that roll over midnight', () => {
    expect(render('{{date+7h}}', ctx()).text).toBe('22 Aug 2026')
    expect(render('{{time+7h | HH:mm}}', ctx()).text).toBe('00:30')
  })

  it('honours explicit format strings', () => {
    expect(render('{{date | dd/LL/yyyy}}', ctx()).text).toBe('21/08/2026')
    expect(render('{{time | HH:mm}}', ctx()).text).toBe('17:30')
    expect(render('{{date | cccc, d LLLL}}', ctx()).text).toBe('Friday, 21 August')
  })

  it('supports named formats and transforms', () => {
    expect(render('{{date | long}}', ctx()).text).toBe('21 August 2026')
    expect(render('{{day | upper}}', ctx()).text).toBe('FRIDAY')
    expect(render('{{date | ordinal}}', ctx()).text).toBe('21st')
    expect(render('{{date+1d | relative}}', ctx()).text).toBe('in 1 day')
  })

  it('chains a format then a transform', () => {
    expect(render('{{date+1d | cccc | upper}}', ctx()).text).toBe('SATURDAY')
  })
})

describe('recipient and run tokens', () => {
  it('renders recipient fields', () => {
    expect(render('{{name}}', ctx()).text).toBe('Priya Sharma')
    expect(render('{{firstname}}', ctx()).text).toBe('Priya')
    expect(render('{{lastname}}', ctx()).text).toBe('Sharma')
    expect(render('{{phone}}', ctx()).text).toBe('+919876543210')
  })

  it('renders the occurrence counter', () => {
    expect(render('{{n}}', ctx()).text).toBe('7')
    expect(render('{{occurrence}}', ctx()).text).toBe('7')
  })

  it('resolves custom variables from both scopes', () => {
    const out = render('{{custom.invoice}} / {{plan}}', {
      ...ctx({ custom: { invoice: 'INV-2031', plan: 'Gold' } }),
    })
    expect(out.text).toBe('INV-2031 / Gold')
  })

  it('lets recipient vars override schedule vars', () => {
    const out = render('{{custom.slot}}', {
      ...ctx({
        custom: { slot: 'default' },
        recipient: { name: 'A', phone: '+1', vars: { slot: 'personal' } },
      }),
    })
    expect(out.text).toBe('personal')
  })
})

describe('whole messages', () => {
  it('renders a realistic reminder', () => {
    const body =
      'Hi {{firstname}}, reminder: your class is on {{day+1d}}, {{date+1d}} at {{time | h:mm a}}. See you!'
    expect(render(body, ctx()).text).toBe(
      'Hi Priya, reminder: your class is on Saturday, 22 Aug 2026 at 5:30 PM. See you!',
    )
  })

  it('tolerates whitespace inside the braces', () => {
    expect(render('{{  date  +1d  |  cccc  }}', ctx()).text).toBe('Saturday')
  })

  it('leaves an escaped token alone', () => {
    expect(render('literal \\{{date}} here', ctx()).text).toBe('literal {{date}} here')
  })
})

describe('missing and unknown tokens', () => {
  it('reports unknown tokens and renders them empty', () => {
    const out = render('Hello {{nope}}!', ctx())
    expect(out.text).toBe('Hello !')
    expect(out.unknown).toContain('nope')
  })

  it('can keep the placeholder visible for previews', () => {
    const out = render('{{custom.missing}}', { ...ctx(), onMissing: 'placeholder' })
    expect(out.text).toBe('[custom.missing]')
  })

  it('reports a missing recipient name', () => {
    const out = render('{{name}}', { ...ctx({ recipient: { name: '', phone: '+1' } }) })
    expect(out.missing).toContain('name')
  })
})

describe('timezone correctness', () => {
  it('renders the local calendar day, not the UTC one', () => {
    // 00:30 IST on the 22nd is still the 21st in UTC.
    const at = DateTime.fromISO('2026-08-22T00:30:00', { zone: 'Asia/Kolkata' })
    expect(render('{{date}}', { at }).text).toBe('22 Aug 2026')
    expect(render('{{day}}', { at }).text).toBe('Saturday')
  })
})

describe('analysis helpers', () => {
  it('extracts tokens in order, without duplicates', () => {
    // {{date+1d}} is the same variable as {{date}}, just offset.
    expect(extractTokens('{{date}} {{name}} {{date+1d}} {{date}}')).toEqual(['date', 'name'])
    expect(extractTokens('{{firstname}} on {{day}} at {{time}}')).toEqual([
      'firstname',
      'day',
      'time',
    ])
  })

  it('flags unbalanced braces', () => {
    expect(validateTemplate('{{date}').ok).toBe(false)
  })

  it('flags an unknown variable', () => {
    const result = validateTemplate('Hi {{whoops}}')
    expect(result.ok).toBe(false)
    expect(result.issues.join(' ')).toContain('whoops')
  })

  it('accepts a valid template', () => {
    expect(validateTemplate('Hi {{firstname}}, see you {{day+1d}}').ok).toBe(true)
  })
})
