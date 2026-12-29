import { randomBytes } from 'node:crypto'

const ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz' // Crockford-ish, no i/l/o/u

/**
 * Lexicographically sortable id: 8 chars of ms timestamp + 12 random chars.
 * Sorting by id sorts by creation time, which keeps history queries cheap.
 */
export function newId(prefix?: string): string {
  let time = Date.now()
  let timePart = ''
  for (let i = 0; i < 8; i++) {
    timePart = ALPHABET[time % 32] + timePart
    time = Math.floor(time / 32)
  }
  const bytes = randomBytes(12)
  let randPart = ''
  for (let i = 0; i < 12; i++) randPart += ALPHABET[bytes[i]! % 32]
  const id = timePart + randPart
  return prefix ? `${prefix}_${id}` : id
}
