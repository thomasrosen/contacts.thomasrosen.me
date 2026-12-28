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

/** Whoever tries too many passwords has to wait. The same wrong one again is no guess: a phone that still has an old password must not lock out the others at home. */
export class Guesses {
  private wrong = new Map<string, { tried: Set<string>; until: number }>()
  blocked(ip: string) {
    const e = this.wrong.get(ip)
    return !!e && e.until > Date.now() && e.tried.size >= 10
  }
  async failed(ip: string, password: string) {
    const now = Date.now(), e = this.wrong.get(ip)
    if (this.wrong.size > 1000) for (const [k, v] of this.wrong) if (v.until < now) this.wrong.delete(k)
    const mine = e && e.until > now ? e : { tried: new Set<string>(), until: now + 10 * 60_000 }
    mine.tried.add(toUrl64(await digest(password)))
    this.wrong.set(ip, mine)
  }
}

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
