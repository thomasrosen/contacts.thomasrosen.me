import type { ServerKind } from '../server/kinds'
import type { Why } from '../server/accounts'
import { compare, OTHER_VERSION, SAYS } from '../version'
import { failed, refused, type SendError } from './sendError'

/*
 * Being signed in to a server without its password (the server's side: src/server/sessions.ts). Used
 * by the browser and by the archive.
 *
 * The password goes to the server once and is not kept. What stays is a pair of keys. In a browser not
 * even the app can read the private one, only sign with it, so there is nothing to copy. They are
 * replaced with every new token.
 */

/** a session ends so long after it was used last */
export const SESSION_DAYS = 28
/** a token is good for so long, and a new one is fetched when this much is left */
export const TOKEN = 30 * 60_000
export const EARLY = 10 * 60_000

/** Which server it is, whatever its address is at the moment. */
export type ServerIs = { id: string; name: string; kind: ServerKind }
export type SignIn = { password: string; /** of somebody with an account of their own; without it `password` is the shared one */ mail?: string; name: string; kind: 'device' | 'archive'; key: string }
export type Renewal = { session: string; next: string; at: number; sig: string }
export type Opened = { session: string; token: string; until: number; server: ServerIs; /** whose account it is */ person?: string }

const CURVE = { name: 'ECDSA', namedCurve: 'P-256' } as const, HOW = { name: 'ECDSA', hash: 'SHA-256' } as const
const enc = new TextEncoder()
const to64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '')
const from64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0))
export const signedText = (session: string, next: string, at: number) => `contacts-session|${session}|${next}|${at}`
export const importPublic = async (key: string) => {
  try {
    return await crypto.subtle.importKey('raw', from64(key), CURVE, true, ['verify'])
  } catch {
    return undefined
  }
}
export async function verify(key: string, text: string, sig: string) {
  try {
    const k = await importPublic(key)
    return !!k && (await crypto.subtle.verify(HOW, k, from64(sig), enc.encode(text)))
  } catch {
    return false
  }
}
const publicOf = async (k: CryptoKeyPair) => to64((await crypto.subtle.exportKey('raw', k.publicKey)) as ArrayBuffer)

export type Kept = { session: string; server: ServerIs; keys: CryptoKeyPair; /** said to the server, but not heard yet that it knows them */ next?: CryptoKeyPair }
/** Where sessions are kept, by the address of the server. */
export type SessionStore = {
  get(url: string): Promise<Kept | undefined>
  set(url: string, kept: Kept | undefined): Promise<void>
  /** only one at a time renews */
  alone<T>(url: string, f: () => Promise<T>): Promise<T>
  /** whether the private key can be taken out: only where it can't be kept otherwise */
  open: boolean
}
const newKeys = (s: SessionStore) => crypto.subtle.generateKey(CURVE, s.open, ['sign', 'verify']) as Promise<CryptoKeyPair>

const post = (url: string, body: object, init: RequestInit) =>
  fetch(url, { ...init, method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...SAYS, ...(init.headers as Record<string, string>) }, signal: AbortSignal.timeout(20_000) }).catch(() => null)

export type SignedIn = 'wrong' | 'offline' | 'often' | /** a version without sessions */ 'old' | /** the app has to be updated first */ 'newer' | Opened
/** Says the password, once. `init`: what a request to that address needs besides. */
export async function signIn(store: SessionStore, url: string, password: string, me: Pick<SignIn, 'name' | 'kind' | 'mail'>, init: RequestInit = {}): Promise<SignedIn> {
  return open(store, url, '/api/session', { password, ...me }, init)
}
/** The same with the link somebody got (src/server/accounts.ts): it is good once, and `password` is the one from now on. 'wrong': the link is not good any more. */
export const signUp = (store: SessionStore, url: string, token: string, mail: string, password: string, name: string, init: RequestInit = {}): Promise<SignedIn | Refusal> =>
  open(store, url, '/api/invite/accept', { token, mail, password, name, kind: 'device' }, init)
/** Why an account can't be made like that. */
export type Refusal = { why: Why }
async function open(store: SessionStore, url: string, path: '/api/session', say: object, init: RequestInit): Promise<SignedIn>
async function open(store: SessionStore, url: string, path: string, say: object, init: RequestInit): Promise<SignedIn | Refusal>
async function open(store: SessionStore, url: string, path: string, say: object, init: RequestInit): Promise<SignedIn | Refusal> {
  const keys = await newKeys(store)
  const res = await post(url + path, { ...say, key: await publicOf(keys) }, init)
  if (res?.status === 422) return (await res.json()) as Refusal
  if (res?.status === 401) return 'wrong'
  if (res?.status === 429) return 'often'
  if (res?.status === 404) return 'old'
  if (res?.status === OTHER_VERSION) return compare(((await res.json().catch(() => ({}))) as { version?: string }).version ?? '') === 'newer' ? 'newer' : 'old'
  const opened = res?.ok ? ((await res.json().catch(() => undefined)) as Opened | undefined) : undefined
  if (!opened?.session || !opened.server) return 'offline'
  await store.set(url, { session: opened.session, server: opened.server, keys })
  return opened
}

/** The way in to one server: a token that is good, fetched when one is needed. */
export class Access {
  private store: SessionStore
  private name: string
  private at: () => string
  private init: (url: string) => RequestInit
  private asking?: Promise<Opened | undefined>
  now?: Opened
  /** `name`: under which the session is kept; `at`: where the server is now. */
  constructor(store: SessionStore, name: string, at = () => name, init: (url: string) => RequestInit = () => ({})) {
    this.store = store
    this.name = name
    this.at = at
    this.init = init
  }
  /** undefined: not signed in there. Throws a `SendError`, with status 401 if the session is over. `left`: at least so long it has to be good. */
  async token(left = 60_000): Promise<string | undefined> {
    if (this.now && this.now.until - Date.now() > left) return this.now.token
    return (await (this.asking ??= this.renew().finally(() => (this.asking = undefined))))?.token
  }
  /** Which server it was the last time. */
  server = async () => this.now?.server ?? (await this.store.get(this.name))?.server
  /** Ends the session, there if it can be reached, here in any case. */
  async end() {
    const token = await this.token().catch(() => undefined)
    if (token) await post(`${this.at()}/api/session/end`, {}, { ...this.init(this.at()), headers: { 'x-access-key': token } })
    this.now = undefined
    await this.store.set(this.name, undefined)
  }
  /** The server did not take it. */
  forget() {
    this.now = undefined
  }

  private renew = (): Promise<Opened | undefined> =>
    this.store.alone(this.name, async () => {
      const kept = await this.store.get(this.name)
      this.now = undefined
      if (!kept) return undefined
      // kept before they are said: if the answer gets lost, the same ones are said again
      const next = kept.next ?? (await newKeys(this.store))
      if (!kept.next) await this.store.set(this.name, { ...kept, next })
      const say = async (at: number) => {
        const text = await publicOf(next), sig = to64(await crypto.subtle.sign(HOW, kept.keys.privateKey, enc.encode(signedText(kept.session, text, at))))
        return post(`${this.at()}/api/session/renew`, { session: kept.session, next: text, at, sig } satisfies Renewal, this.init(this.at()))
      }
      let res = await say(Date.now())
      // the clock here is wrong
      if (res?.status === 409) res = await say(((await res.json()) as { now: number }).now)
      if (res?.status === 401) {
        await this.store.set(this.name, undefined)
        throw refused(401)
      }
      const opened = res?.ok ? ((await res.json().catch(() => undefined)) as Opened | undefined) : undefined
      if (!opened?.token) throw res && !res.ok ? refused(res.status) : failed('offline')
      await this.store.set(this.name, { session: kept.session, server: opened.server, keys: next })
      return (this.now = { ...opened, until: Math.min(opened.until, Date.now() + TOKEN) })
    })
}
export const isOver = (err: unknown) => (err as SendError).status === 401
