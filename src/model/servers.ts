import type { ServerKind } from '../server/kinds'
import type { Media } from './media'

/*
 * Which servers this browser knows (kept here, not in the address book: a server at home has another
 * address for each device).
 *
 * - One is signed in to: everything is kept the same with it, and it is asked for addresses, AI and so
 *   on. Without a choice it is the one the app comes from.
 * - The others are only asked for originals the first one does not have (`sources` in peers.ts). Those
 *   without a password are only remembered for the next time somebody signs in.
 */

export type Known = { /** as in the address bar, without a slash at the end; '' = where the app comes from */ url: string; name: string; kind: ServerKind; id?: string; key?: string }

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
export const remember = (s: Known) => s.url && save([...knownServers().filter((x) => x.url !== s.url), s])
export const forgetServer = (url: string) => save(knownServers().filter((x) => x.url !== url))
// changed in another tab
globalThis.addEventListener?.('storage', (e) => {
  if (e.key !== 'servers') return
  list = undefined
  listeners.forEach((f) => f())
})

/** The one that is signed in to. */
export const mainServer = (): Known => read<Known>('server', HOME)
export const signInTo = ({ key: _, ...s }: Known) => (s.url ? localStorage.setItem('server', JSON.stringify(s)) : localStorage.removeItem('server'))
/** What it is called when nothing is left of what was here. */
export function forgetPasswords() {
  const kept = knownServers().map(({ key: _, ...s }) => s)
  list = undefined
  return () => kept.length && save(kept)
}
/** An address on the server that is signed in to. */
export const onMain = (path: string) => mainServer().url + path

/** Those that are asked for originals. */
export const sources = (): Known[] => knownServers().filter((s) => s.key !== undefined && s.url !== mainServer().url)
/** One of them that has this file. */
export const sourceOf = (m: Media) => (m.away ? sources().find((s) => s.id && m.homes?.includes(s.id)) : undefined)

/** `localhost:4748` → `http://localhost:4748`; anything else is only reached over https. undefined: no address. */
export function addressOf(text: string): string | undefined {
  const s = text.trim().replace(/\/+$/, '')
  if (!s || /\s/.test(s)) return undefined
  const near = /^(localhost|127\.0\.0\.1|\[::1\]|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|[^/:]+\.local(:|$))/.test(s)
  try {
    const u = new URL(/^https?:\/\//.test(s) ? s : `${near ? 'http' : 'https'}://${s}`)
    return u.origin
  } catch {
    return undefined
  }
}
/** Chrome lets a page ask a computer in the same network without https, if it says so and somebody allows it. */
export const nearby = (url: string): RequestInit => {
  const host = /^http:\/\/([^/:]+|\[[^\]]+\])/.exec(url)?.[1]
  return !host ? {} : ({ targetAddressSpace: /^(localhost|127\.|\[::1\])/.test(host) ? 'loopback' : 'local' } as RequestInit)
}

export type Checked = 'wrong' | 'offline' | Omit<Known, 'key'>
/** Whether it takes the password, and who it is. */
export async function checkServer(url: string, key: string): Promise<Checked> {
  const ask = `${url}/api/check?key=${encodeURIComponent(key)}`
  const res = await fetch(ask, nearby(url)).catch(() => null)
  if (res?.status === 401) return 'wrong'
  if (!res?.ok) return 'offline'
  if (res.status === 204) return url ? { url, name: new URL(url).host, kind: 'relay' } : HOME
  const { id, name, kind } = (await res.json().catch(() => ({}))) as Partial<Known>
  return id && name ? { url, id, name, kind: kind ?? 'archive' } : 'offline'
}
