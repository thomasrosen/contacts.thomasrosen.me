import { useSyncExternalStore } from 'react'
import { ask } from '../browser/page'
import { isSame, signedOutHere, useDesktop } from './desktop'
import { knownServers, mainServer, onServers, sources } from './servers'

/*
 * Where somebody has to say the password once more. Two can be signed out at a server: this browser, and in
 * the app for the computer the server there, which has a session of its own. The server this browser gets its
 * address book from is not among them: without that one the app asks for the password by itself.
 */

/** By the address it was signed in at. `there`: false: signed out; undefined: not reached. */
export type There = Record<string, { there?: boolean; url: string; version?: string }>
let there: There = {}, asked = 0
const listeners = new Set<() => void>()
/** Asks the other servers this browser is signed in to whether they still take it. */
export async function lookThere() {
  const n = ++asked
  const res = sources().length ? await ask('/device/sources').catch(() => undefined) : undefined
  if (n !== asked || (res && !res.ok) || (!res && sources().length)) return
  const next = res ? ((await res.json()) as There) : {}
  if (n !== asked || JSON.stringify(next) === JSON.stringify(there)) return
  there = next
  listeners.forEach((f) => f())
}
/** Asks again every so often, and when somebody signed in or out. */
export function watchThere(ms: number) {
  const look = () => void (document.visibilityState === 'visible' && lookThere())
  look()
  const timer = setInterval(look, ms), off = onServers(look)
  return () => {
    clearInterval(timer)
    off()
  }
}
const now = () => there
export const useThere = () => useSyncExternalStore((f) => (listeners.add(f), () => void listeners.delete(f)), now)

/** `link`: the server on this computer is signed out there; `page`: this browser is. */
export type SignedOut = { url: string; id?: string; name: string; page: boolean; link?: ReturnType<typeof signedOutHere> }
export function useSignedOut(): SignedOut[] {
  const at = useThere(), known = useSyncExternalStore(onServers, knownServers), mine = useDesktop(), main = mainServer(), here = mine?.report?.id
  const link = signedOutHere(mine)
  const isMain = (s: { url: string; id?: string }) => isSame(s, main)
  // the one on this computer lets its own window in by itself (`joinHere`)
  const page = known.filter((s) => s.signedIn && at[s.url]?.there === false && !isMain(s) && (!here || s.id !== here))
  const all: SignedOut[] = page.map((s) => ({ url: s.url, id: s.id, name: s.name, page: true, ...(link && isSame(s, link) ? { link } : {}) }))
  if (link && !all.some((s) => s.link)) {
    const same = known.find((s) => isSame(s, link))
    all.push({ url: same?.url ?? link.url, id: link.id ?? same?.id, name: same?.name ?? link.name, page: !isMain(link) && !same?.signedIn, link })
  }
  // what is not kept the same is worse than originals that can't be fetched
  return all.sort((a, b) => +!!b.link - +!!a.link)
}
