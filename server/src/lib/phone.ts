import { type CountryCode, parsePhoneNumberFromString } from 'libphonenumber-js'

export type PhoneResult =
  | { ok: true; e164: string; national: string; country: string | undefined }
  | { ok: false; error: string }

/**
 * Normalises anything the user types into strict E.164.
 *
 * WhatsApp routes purely on the international number, so storing a normalised
 * form is what makes "the same person" resolvable across imports.
 */
export function normalizePhone(input: string, defaultCountry?: string): PhoneResult {
  const raw = (input ?? '').trim()
  if (!raw) return { ok: false, error: 'Phone number is empty' }

  const parsed = parsePhoneNumberFromString(
    raw,
    defaultCountry ? (defaultCountry.toUpperCase() as CountryCode) : undefined,
  )

  if (!parsed) {
    return {
      ok: false,
      error: 'Could not read that phone number — include the country code, e.g. +91 98765 43210',
    }
  }
  if (!parsed.isValid()) {
    return { ok: false, error: `"${raw}" is not a valid phone number for ${parsed.country ?? 'that country'}` }
  }

  return {
    ok: true,
    e164: parsed.number,
    national: parsed.formatNational(),
    country: parsed.country,
  }
}

/** WhatsApp JID used by the web-protocol bridge. */
export function toWhatsAppJid(e164: string): string {
  return `${e164.replace(/\D/g, '')}@s.whatsapp.net`
}

/** The Cloud API wants digits only, no leading plus. */
export function toCloudApiNumber(e164: string): string {
  return e164.replace(/\D/g, '')
}
