import { ask, jsonBody } from '../browser/page'
import type { Way } from '../browser/messages'
import { SAYS } from '../version'
import type { Used } from '../server/homes'
import { ROOM } from './room'
import type { Invited } from './account'
import { signIn, signUp, TOKEN, type Opened } from './session'
import { browserSessions } from './sessionStore'
import { addressesOf, HOME, knownServers, mainServer, nearby, remember, signInTo, sources, strip, type Known } from './servers'

/*
 * How the page gets into other servers for what does not go through the server of this browser: map
 * searches, AI, a video that is played while it loads. It never knows a password: it is said once, when
 * somebody signs in, and what comes back is a session (session.ts). The tokens for it are fetched by the
 * server of this browser, only one of them renews.
 */

const ways = new Map<string, Way>()
const good = (url: string) => {
  const w = ways.get(url)
  return w && w.until > Date.now() + 60_000 ? w : undefined
}
/** undefined: not signed in there, or not reached. */
async function wayTo(url: string, fresh = false): Promise<Way | undefined> {
  const known = fresh ? undefined : good(url)
  if (known) return known
  const res = await ask('/device/way', jsonBody({ url, fresh }))
  if (!res.ok) return undefined
  const way = (await res.json()) as Way
  ways.set(url, way)
  return way
}
/** For addresses the browser loads by itself: what is known now. `keepWays` sees to it that there is something. */
export const wayNow = (url = mainServer().url): Way => ways.get(url) ?? { url, token: '', until: 0 }
/** Asks the server that is signed in to. */
export const askMain = (path: string, init?: RequestInit) => askAt(mainServer().url, path, init)
/** What takes how much space on a server somebody signed in to, also before this browser has an address book. */
export async function usedAt(url: string): Promise<Used | undefined> {
  const res = await askAt(url, `/parties/address-book/${ROOM}/storage`)
  return res.ok ? ((await res.json()) as { used?: Used }).used : undefined
}
/** Asks one of the servers somebody is signed in to. */
export async function askAt(url: string, path: string, init: RequestInit = {}): Promise<Response> {
  const go = async (fresh = false) => {
    const way = await wayTo(url, fresh)
    init.signal?.throwIfAborted()
    return fetch((way?.url ?? url) + path, { ...init, ...nearby(way?.url ?? url), headers: { ...(init.headers as Record<string, string>), ...SAYS, 'x-access-key': way?.token ?? '' } })
  }
  const res = await go()
  return res.status === 401 ? go(true) : res
}

/** As long as the app is open there is a token for every server. */
export function keepWays() {
  const look = () => {
    if (document.visibilityState === 'visible') for (const { url } of [mainServer(), ...sources()]) if ((ways.get(url)?.until ?? 0) < Date.now() + 25 * 60_000) void wayTo(url, false).catch(() => {})
  }
  look()
  const timer = setInterval(look, 60_000)
  document.addEventListener('visibilitychange', look)
  return () => {
    clearInterval(timer)
    document.removeEventListener('visibilitychange', look)
  }
}

/** "Safari, iPhone": how the list of servers names this browser. */
export function deviceName(agent = navigator.userAgent) {
  const app = /Edg/.test(agent) ? 'Edge' : /Firefox|FxiOS/.test(agent) ? 'Firefox' : /Chrome|CriOS/.test(agent) ? 'Chrome' : 'Safari'
  const on = /iPhone|iPad|Android|Mac|Windows|Linux/.exec(agent)?.[0]
  return on ? `${app}, ${on}` : app
}

export type Entered = 'wrong' | 'offline' | 'often' | 'old' | 'newer' | Known
/** What somebody signs in with. It is said once and kept nowhere. */
export type Login = { mail: string; password: string }
/** Signs in with the password, which is not kept. Without `mail` it is one from before there were accounts, or for setting a server up. */
export async function enter(address: string, password: string, mail = ''): Promise<Entered> {
  let last: Entered = 'offline'
  for (const url of address ? addressesOf(address) : ['']) {
    const now = await signIn(browserSessions, url, password, { name: deviceName(), kind: 'device', ...(mail && { mail }) }, nearby(url))
    if (typeof now !== 'string') isIn(url, now, mail)
    if (typeof now !== 'string') return url ? { url, id: now.server.id, name: now.server.kind === 'relay' ? new URL(url).host : now.server.name, kind: now.server.kind, signedIn: true } : { ...HOME, id: now.server.id }
    last = now
    if (now !== 'offline') break
  }
  return last
}
function isIn(url: string, now: Opened, mail: string) {
  ways.set(url, { url, token: now.token, until: Math.min(now.until, Date.now() + TOKEN) })
  if (mail) localStorage.setItem(MAIL, mail)
  if (!now.person) return
  // whose account it is needs no asking (WhoAmI), and next time only the password is missing
  localStorage.setItem('userId', now.person)
}

/** The address of the account that was signed in with here last. */
const MAIL = 'mail'
/** One the card may not know yet. */
const NEW_MAIL = 'mail-new'
export const lastMail = () => localStorage.getItem(MAIL) ?? ''
export function takeNewMail() {
  const mail = localStorage.getItem(NEW_MAIL)
  localStorage.removeItem(NEW_MAIL)
  return mail
}
/** What a link is for (src/server/accounts.ts). `url`: the server that has the account; '' = where the app comes from. */
export async function lookAtLink(token: string, url = ''): Promise<Invited | 'gone' | 'often' | 'offline'> {
  const res = await fetch(`${url}/api/invite`, { ...jsonBody({ token }), ...nearby(url), headers: { 'content-type': 'application/json', ...SAYS } }).catch(() => undefined)
  return res?.ok ? ((await res.json()) as Invited) : res?.status === 401 || res?.status === 404 ? 'gone' : res?.status === 429 ? 'often' : 'offline'
}
/** Makes the account of a link, and is signed in with it. What it gives is why not. */
export async function joinWith(token: string, mail: string, password: string, url = '') {
  const now = await signUp(browserSessions, url, token, mail, password, deviceName(), nearby(url))
  if (typeof now === 'string') return now === 'wrong' || now === 'old' ? 'gone' : now === 'often' ? 'often' : 'offline'
  if ('why' in now) return now.why
  isIn(url, now, mail)
  localStorage.setItem(NEW_MAIL, mail)
  const known = url ? { url, id: now.server.id, name: now.server.name, kind: now.server.kind } : { ...HOME, id: now.server.id }
  remember(known)
  signInTo(known)
  return undefined
}
/** There is an account now for whoever is signed in already. */
export function nowHasAccount(mail: string) {
  localStorage.setItem(MAIL, mail)
  localStorage.setItem(NEW_MAIL, mail)
}

/** Ends the session there, and forgets it here. */
export async function leave(url: string) {
  ways.delete(url)
  await Promise.race([ask('/device/leave', jsonBody({ url })), new Promise((r) => setTimeout(r, 4000))]).catch(() => {})
  await browserSessions.set(url, undefined)
}

// ---------------------------------------------------------------- signed in or not

/** Says only that somebody is signed in, and since when. */
const SIGNED_IN = 'signed-in'
/** Until 2026-12 the password itself was kept under this name. */
const OLD = 'key'
export const signedInSince = () => localStorage.getItem(SIGNED_IN) ?? (localStorage.getItem(OLD) === null ? null : 'old')
export function nowSignedIn() {
  const since = String(Date.now())
  localStorage.setItem(SIGNED_IN, since)
  localStorage.removeItem(OLD)
  return since
}
export function nowSignedOut() {
  localStorage.removeItem(SIGNED_IN)
  localStorage.removeItem(OLD)
}

let exchanging: Promise<string | undefined> | undefined
/** Passwords an older version kept here become sessions, then they are gone. Gives since when somebody is signed in now, if that changed. */
export const exchangeOld = () => (exchanging ??= navigator.locks.request('exchange', exchange).finally(() => (exchanging = undefined)))
async function exchange(): Promise<string | undefined> {
  for (const s of knownServers().filter((x) => x.key !== undefined)) {
    const now = await enter(s.url, s.key!)
    if (typeof now !== 'string') remember(now)
    else if (now !== 'offline' && now !== 'often') remember(strip(s))
  }
  const password = localStorage.getItem(OLD)
  if (password === null) return undefined
  const now = await enter(mainServer().url, password, lastMail())
  // 'old': for a moment, while a new version goes online
  if (typeof now === 'string' && now !== 'wrong') return undefined
  // a wrong one: without a session the app asks for it
  return nowSignedIn()
}
