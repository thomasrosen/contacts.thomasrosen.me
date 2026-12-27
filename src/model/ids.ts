/*
 * The IDs of everything: people, connections, fields, photos, notes ... Short like those of Nano ID,
 * so that they can be read and written by hand (`@{k7Rm2xP}`). Shared by the app and the server.
 *
 * - Letters and digits without those that look alike (0 O 1 I l). Always at least one digit, so that
 *   none is a word (`sibling`, an ID of a default category), and one letter, so that none is a number.
 * - 7 characters, one more than a colour (`a1b2c3`). They get longer by themselves, see `lengthFor`.
 * - Before 2026-12-27 all were UUIDs. Those stay valid for good: backups and devices have them.
 */

/** Whether new ones are short. Switched on once every server understands them: during a deploy the old one still answers for a while. */
const SHORT: boolean = false

const DIGITS = '23456789'
const ALPHABET = `${DIGITS}ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz`
export const SHORTEST = 7
/** How likely it may be that among all IDs there are, any two are the same by chance. */
const RISK = 0.01

const UUID = /^[0-9a-f]{8}-[0-9a-f-]{27}$/
const SHORT_ID = /^(?=.*\d)(?=.*[A-Za-z])[A-Za-z0-9]{7,16}$/
export const isUuid = (id: string) => UUID.test(id)
export const isShortId = (id: string) => SHORT_ID.test(id)
/** Whether it can be an ID made by the app. Default categories (`works-at`) and contacts made on an iPhone have others. */
export const isId = (id: string) => isUuid(id) || isShortId(id)

/** How many different ones of a length there are: all but those without a digit. */
const possible = (length: number) => ALPHABET.length ** length - (ALPHABET.length - DIGITS.length) ** length
/**
 * How long new ones are when there are `n` already: 7 characters up to about 160,000, 8 up to
 * 1.2 million, 9 up to 9.6 million (birthday problem: n² / 2 pairs, each the same once in `possible`).
 */
export function lengthFor(n: number) {
  let length = SHORTEST
  while ((n * n) / 2 / possible(length) > RISK) length++
  return length
}

export function shortId(length = SHORTEST): string {
  for (;;) {
    let id = ''
    while (id.length < length) for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) if (id.length < length) id += ALPHABET[byte & 63] ?? ''
    if (isShortId(id)) return id
  }
}

let most = 0
/** Tells how many IDs there are, so that new ones are long enough. Only ever goes up. */
export const countIds = (n: number) => void (most = Math.max(most, n))

/** A new ID. `taken`: whether it is there already, as far as that can be seen here. */
export function uid(taken?: (id: string) => boolean): string {
  if (!SHORT) return crypto.randomUUID()
  for (;;) {
    const id = shortId(lengthFor(most))
    if (!taken?.(id)) return id
  }
}
