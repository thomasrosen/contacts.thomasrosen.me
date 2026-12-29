import { useSyncExternalStore } from 'react'
import type { Desktop, DesktopState } from '../desktop/bridge'
import { tr } from '../i18n'
import { ask } from '../browser/page'
import { enter, nowSignedIn, type Entered } from './door'
import { hasUnsentFiles } from './sending'
import { knownServers, mainServer, remember, signInTo, type Known } from './servers'
import { signOutAndWipe, waitForSync } from './sync'

/*
 * When this page runs in the app for the computer (src/desktop) it also looks after the server there:
 * where the files are, whether the address book is in the cloud or only there, and getting in to it
 * without a password. In every other browser there is nothing of this.
 */

export const desktop = (globalThis as { contactsDesktop?: Desktop }).contactsDesktop

let now: DesktopState | undefined
const listeners = new Set<() => void>()
function hear(s: DesktopState) {
  now = s
  listeners.forEach((f) => f())
}
if (desktop) {
  desktop.onState(hear)
  void desktop.state().then(hear)
}
/** The new version of what runs here waits to be taken. */
export const serverUpdateWaits = () => now?.update.phase === 'ready'
/** undefined: another browser, or for the first moment. */
export const useDesktop = () =>
  useSyncExternalStore(
    (f) => (listeners.add(f), () => void listeners.delete(f)),
    () => now,
  )

/** Nothing was chosen yet: this is asked before anything else. */
export const isNew = (s: DesktopState) => s.settings.server && !s.report?.folder
/** Somebody went back to the beginning: it is asked once more, with what is set. */
const AGAIN = 'set-up'
export const setUpAgain = () => sessionStorage.setItem(AGAIN, '1')
export const isAgain = () => sessionStorage.getItem(AGAIN) !== null
export const setUpDone = () => sessionStorage.removeItem(AGAIN)
/** The address book is only on this computer. */
export const isLocal = (s: DesktopState) => s.settings.server && s.report?.database === 'local'

/** Gets in to the server on this computer. */
async function enterHere(): Promise<Entered> {
  const port = now?.report?.port
  return port && now?.report?.state === 'running' ? enter(`https://localhost:${port}`, await desktop!.ticket()) : 'offline'
}
/** The address book is only here: then this is the server the app is signed in to. Gives since when. */
export async function signInHere(): Promise<string | undefined> {
  const found = await enterHere()
  if (typeof found === 'string') return undefined
  signInTo(found)
  return nowSignedIn()
}

let joining = false
/** The address book is in the cloud, the files are here: they are asked for here. */
export async function joinHere() {
  const id = now?.report?.id
  if (joining || !id || now?.report?.state !== 'running' || mainIsHere()) return
  joining = true
  try {
    const known = knownServers().find((s) => s.id === id && s.signedIn)
    if (known) {
      const res = await ask('/device/sources'), there = res.ok ? ((await res.json()) as Record<string, { there?: boolean }>) : {}
      if (there[known.url]?.there !== false) return
    }
    const found = await enterHere()
    if (typeof found !== 'string') remember(found)
  } finally {
    joining = false
  }
}

/** The window gets its address book from elsewhere from now on. What is in it goes, so everything has to be sent before. */
export const canLeave = async () => (await waitForSync()) && !hasUnsentFiles()
export async function startAnew() {
  await signOutAndWipe()
  location.reload()
}
export const mainIsHere = () => !!now?.report?.id && mainServer().id === now.report.id

/** Everything on this computer is kept the same with these servers. undefined: there is no server here. */
export const linkedOf = (s: DesktopState | undefined) => (s?.settings.server && s.report?.folder ? (s.report.servers ?? []) : undefined)
const urlOf = (s: { url: string }) => s.url || location.origin
export const isSame = (a: { url: string; id?: string }, b: { url: string; id?: string }) => (!!a.id && a.id === b.id) || urlOf(a) === urlOf(b)

/** One server more that has everything this computer has, and the other way round: both address books become one. '' or what went wrong, in words. */
export async function syncWith(server: Known, password: string): Promise<string> {
  const why = await desktop!.setServer({ folder: now!.report!.folder, server: urlOf(server), 'server-password': password })
  if (!why) remember(server)
  return why
}
/** Nothing is exchanged with it any more; both keep what they have. */
export const unlink = ({ url }: { url: string }) => desktop!.setServer({ folder: now!.report!.folder, 'remove-server': urlOf({ url }) })
/** The address book of this window is in the cloud: from now on it is the one on this computer. */
export async function stopSync(): Promise<string> {
  if (!(await canLeave())) return tr('desktop.not-sent')
  if (!now?.report?.whole) return tr('desktop.not-whole')
  const why = await desktop!.setServer({ folder: now.report.folder, database: 'local' })
  if (!why) await startAnew()
  return why
}

/** Easy to read and to type, and long enough: 20 letters and digits. */
export function randomPassword() {
  const signs = 'abcdefghijkmnpqrstuvwxyz23456789', bytes = crypto.getRandomValues(new Uint8Array(20))
  // 32 signs: every one is as likely as the others
  return [...bytes].map((b) => signs[b % 32]).join('').replace(/.{5}(?=.)/g, '$&-')
}
