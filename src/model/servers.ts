import type { ServerKind } from '../server/kinds'
import type { Media } from './media'

/*
 * Which servers this browser knows (kept here, not in the address book: a server at home has another
 * address for each device).
 *
 * - One is signed in to: everything is kept the same with it, and it is asked for addresses, AI and so
 *   on. Without a choice it is the one the app comes from.
 * - The others are only asked for originals the first one does not have (`sources` in peers.ts). Those
 *   nobody is signed in to are only remembered for the next time.
 */

export type Known = { /** as in the address bar, without a slash at the end; '' = where the app comes from */ url: string; name: string; kind: ServerKind; /** the server itself, whatever its address is at the moment */ id?: string; signedIn?: true; /** the password, from versions before 2026-12 (`exchangeOld` in door.ts) */ key?: string }

/** Where the app comes from. */
export const HOME: Known = { url: '', name: 'Cloud', kind: 'relay' }
const read = <T>(name: string, other: T): T => {
  try {
    return (JSON.parse(localStorage.getItem(name) ?? 'null') as T | null) ?? other
  } catch {
    return other
  }
}
const listeners = new Set<() => void>()
export const onServers = (f: () => void) => {
  listeners.add(f)
  return () => void listeners.delete(f)
}
let list: Known[] | undefined
/** All but where the app comes from. The same array as long as nothing changes. */
export const knownServers = (): Known[] => (list ??= read<Known[]>('servers', []))
function save(next: Known[]) {
  list = next
  localStorage.setItem('servers', JSON.stringify(next))
  listeners.forEach((f) => f())
}
export const remember = (s: Known) => s.url && save([...knownServers().filter((x) => x.url !== s.url && (!s.id || x.id !== s.id)), s])
export const forgetServer = (url: string) => save(knownServers().filter((x) => x.url !== url))
// changed in another tab
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== 'servers') return
  list = undefined
  listeners.forEach((f) => f())
})

/** Another server asks the one signed in to whether it may bring something, or somebody answered. */
const asking = new Set<() => void>()
export const onAllowed = (f: () => void) => {
  asking.add(f)
  return () => void asking.delete(f)
}
export const allowedChanged = () => asking.forEach((f) => f())

/** The one that is signed in to. */
export const mainServer = (): Known => read<Known>('server', HOME)
/** Without what only says that somebody is signed in. */
export const strip = ({ key: _, signedIn: __, ...s }: Known): Known => s
export const signInTo = (known: Known, s = strip(known)) => (s.url ? localStorage.setItem('server', JSON.stringify(s)) : localStorage.removeItem('server'))
/** What it is called when nothing is left of what was here. */
export function forgetSessions() {
  const kept = knownServers().map(strip)
  list = undefined
  return () => kept.length && save(kept)
}
/** Those that are asked for originals. */
export const sources = (): Known[] => knownServers().filter((s) => s.signedIn && s.url !== mainServer().url)
/** The one that is signed in to is a computer at home and has the original itself. */
export const mainHas = (m: Media) => !!m.homes?.length && m.homes.includes(mainServer().id ?? '')
/** One of them that has this file. */
export const sourceOf = (m: Media) => (m.away ? sources().find((s) => s.id && m.homes?.includes(s.id)) : undefined)

const LOOPBACK = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/
/** What was typed: `localhost:4748` → `https://localhost:4748`. undefined: no address. */
export function addressOf(text: string): string | undefined {
  const s = text.trim().replace(/\/+$/, '')
  if (!s || /\s/.test(s)) return undefined
  try {
    const u = new URL(/^https?:\/\//.test(s) ? s : `https://${s}`)
    // without https only on this computer, where nobody is in between
    return u.protocol === 'https:' || LOOPBACK.test(u.host) ? u.origin : undefined
  } catch {
    return undefined
  }
}
/** What is tried: this computer also without https, as long as its certificate is not trusted. */
export const addressesOf = (url: string) => (LOOPBACK.test(new URL(url).host) ? [url, url.startsWith('https:') ? url.replace(/^https:/, 'http:') : url.replace(/^http:/, 'https:')] : [url])
/** Chrome lets a page ask a computer in the same network without https, if it says so and somebody allows it. */
export const nearby = (url: string): RequestInit => {
  const host = /^http:\/\/([^/:]+|\[[^\]]+\])/.exec(url)?.[1]
  return !host ? {} : ({ targetAddressSpace: /^(localhost|127\.|\[::1\])/.test(host) ? 'loopback' : 'local' } as RequestInit)
}
