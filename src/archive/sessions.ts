import { existsSync, readFileSync, rmSync } from 'node:fs'
import { request as send } from '../model/transfer'
import type { SendError } from '../model/sendError'
import { Access, type Kept, type ServerIs, type SessionStore } from '../model/session'
import { writeWhole, type Config } from './config'
import { SAYS } from '../version'

/*
 * How the archive stays signed in to the cloud: in a file beside its settings that only this user can
 * read. The keys in it change with every token, about every half hour: a copy of the file is soon worth
 * nothing, and whoever uses it ends the session.
 */

type Pair = { publicKey: JsonWebKey; privateKey: JsonWebKey }
type Saved = Record<string, { session: string; server: ServerIs; keys: Pair; next?: Pair }>
export const sessionFile = (config: string) => config.replace(/\.ya?ml$/, '') + '.session.json'

const CURVE = { name: 'ECDSA', namedCurve: 'P-256' } as const
const out = async (k: CryptoKeyPair): Promise<Pair> => ({ publicKey: await crypto.subtle.exportKey('jwk', k.publicKey), privateKey: await crypto.subtle.exportKey('jwk', k.privateKey) })
const back = async (p: Pair): Promise<CryptoKeyPair> => ({ publicKey: await crypto.subtle.importKey('jwk', p.publicKey, CURVE, true, ['verify']), privateKey: await crypto.subtle.importKey('jwk', p.privateKey, CURVE, true, ['sign']) })

export function fileSessions(file: string): SessionStore {
  const read = (): Saved => {
    try {
      return JSON.parse(readFileSync(file, 'utf8')) as Saved
    } catch {
      return {}
    }
  }
  let last: Promise<unknown> = Promise.resolve()
  return {
    open: true,
    async get(url): Promise<Kept | undefined> {
      const s = read()[url]
      return s && { ...s, keys: await back(s.keys), next: s.next && (await back(s.next)) }
    },
    async set(url, kept) {
      const now = kept && { session: kept.session, server: kept.server, keys: await out(kept.keys), next: kept.next && (await out(kept.next)) }
      const { [url]: _, ...others } = read()
      if (now || Object.keys(others).length) writeWhole(file, JSON.stringify(now ? { ...others, [url]: now } : others), 0o600)
      else if (existsSync(file)) rmSync(file)
    },
    // the server runs in one process, and the one that watches it asks only while that one does not run
    alone: (_url, f) => {
      const mine = last.then(f, f)
      last = mine.catch(() => {})
      return mine
    },
  }
}
export const cloudUrl = (c: Pick<Config, 'cloud'>) => c.cloud.url.replace(/\/+$/, '')

/** Asks with a token; with a new one if it is not taken any more. */
export async function withToken<T>(access: Access, f: (headers: Record<string, string>) => Promise<T>): Promise<T> {
  const go = async () => {
    const token = await access.token()
    return f({ ...SAYS, ...(token ? { 'x-access-key': token } : {}) })
  }
  try {
    return await go()
  } catch (err) {
    if ((err as SendError).status !== 401) throw err
    access.forget()
    return go()
  }
}
/** false: signed out there; undefined: not reached. */
export async function welcome(access: Access, url: string): Promise<boolean | undefined> {
  try {
    await withToken(access, (headers) => send(`${url}/api/check`, { headers }))
    return true
  } catch (err) {
    return (err as SendError).status === 401 ? false : undefined
  }
}
