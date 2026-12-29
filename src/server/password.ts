import { fromUrl64, toUrl64 } from './signed'

/*
 * The passwords of a server. It does not need them, only a way to tell whether one is right: so a
 * hash can be kept in their place (`npm run password` makes one). As they are works, too.
 */

export type Password = { /** what is kept of it */ stored: string; is: (given: string) => boolean | Promise<boolean> }

const enc = new TextEncoder()
/** as many as Cloudflare allows */
const ROUNDS = 100_000
const HASHED = /^pbkdf2:(\d+):([\w-]+):([\w-]+)$/

async function derive(password: string, salt: Uint8Array<ArrayBuffer>, rounds: number) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits'])
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: rounds }, key, 256))
}
/** Takes as long whatever they are. */
function same(a: Uint8Array, b: Uint8Array) {
  let other = a.length ^ b.length
  for (let i = 0; i < a.length; i++) other |= a[i] ^ (b[i] ?? 0)
  return other === 0
}
const digest = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return `pbkdf2:${ROUNDS}:${toUrl64(salt)}:${toUrl64(await derive(password, salt, ROUNDS))}`
}

/** so many wrong ones from one place, then it has to wait */
const TRIES = 10
/** so many from everywhere together: until the time is over only places are heard that said the right one before */
const TRIES_ALL = 100
const WAIT = 10 * 60_000

/**
 * Where a request comes from, for counting. Whoever has one IPv6 address has 2^64 of them (a /64), so
 * they count as one place; an IPv4 address written as IPv6 is that IPv4 address.
 */
export function netOf(ip: string): string {
  const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+\.\d+)$/i.exec(ip)
  if (v4) return v4[1]
  if (!ip.includes(':')) return ip
  const [head, tail = ''] = ip.replace(/%.*$/, '').toLowerCase().split('::')
  const h = head ? head.split(':') : [], t = tail ? tail.split(':') : []
  const all = ip.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - t.length)).fill('0'), ...t] : h
  return `${all.slice(0, 4).map((g) => (parseInt(g, 16) || 0).toString(16)).join(':')}::/64`
}

/**
 * Whoever tries too many passwords has to wait. The same wrong one again is no guess: a phone that still
 * has an old password must not lock out the others at home.
 *
 * Somebody with many addresses could go on guessing from the next one. So all wrong ones are counted
 * together, too: when there are too many, passwords are only taken from places that said the right one
 * before, until the time is over. Whoever is signed in does not notice: a session needs no password.
 */
export class Guesses {
  private wrong = new Map<string, { tried: Set<string>; until: number }>()
  private all = { n: 0, until: 0 }
  private right = new Set<string>()
  blocked(from: string) {
    const now = Date.now(), e = this.wrong.get(from)
    if (e && e.until > now && e.tried.size >= TRIES) return true
    return this.all.until > now && this.all.n >= TRIES_ALL && !this.right.has(from)
  }
  async failed(from: string, password: string) {
    const now = Date.now(), e = this.wrong.get(from)
    if (this.wrong.size > 1000) for (const [k, v] of this.wrong) if (v.until < now) this.wrong.delete(k)
    const mine = e && e.until > now ? e : { tried: new Set<string>(), until: now + WAIT }
    const sum = toUrl64(await digest(password))
    if (!mine.tried.has(sum)) {
      if (this.all.until <= now) this.all = { n: 0, until: now + WAIT }
      this.all.n++
    }
    mine.tried.add(sum)
    this.wrong.set(from, mine)
  }
  /** The right password came from there. */
  passed(from: string) {
    if (this.right.size > 1000) this.right.clear()
    this.right.add(from)
  }
}

export const isHashed = (stored: string) => HASHED.test(stored)

/** undefined: there is no password. */
export function passwordOf(stored: string | undefined): Password | undefined {
  if (!stored) return undefined
  const [, rounds, salt, sum] = HASHED.exec(stored) ?? []
  /** the right one, once it was said: an iPhone says it with every request, and the slow way is for guessing */
  let right: Uint8Array | undefined
  return {
    stored,
    async is(given) {
      if (!given) return false
      const now = await digest(given)
      if (right) return same(right, now)
      const ok = sum ? same(fromUrl64(sum), await derive(given, fromUrl64(salt), Number(rounds))) : same(await digest(stored), now)
      if (ok) right = now
      return ok
    },
  }
}
