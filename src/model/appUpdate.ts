import { create } from 'zustand'
import type { Desktop } from '../desktop/bridge'

/*
 * New versions of the app. The service worker keeps the app's files on this device; a new version is
 * downloaded next to the old one and waits until the user takes it (UpdatePrompt, Updates). In the app
 * for the computer the server there has a new version, too: for the user both are one update.
 */

const desktop = (globalThis as { contactsDesktop?: Desktop }).contactsDesktop

export type AppUpdate = {
  phase: 'idle' | 'checking' | 'downloading' | 'ready' | 'failed'
  /** bytes of the download; total 0: not known yet */
  loaded: number
  total: number
  /** what the last search found, when it was no update */
  found?: 'current' | 'offline'
  /** "Später" */
  snoozed: boolean
  /** taken: installs itself as soon as it is downloaded; `looking`: first it is made sure that both parts are known */
  wanted: boolean | 'looking'
}
export const useAppUpdate = create<AppUpdate>(() => ({ phase: 'idle', loaded: 0, total: 0, snoozed: false, wanted: false }))
const set = useAppUpdate.setState, get = useAppUpdate.getState

/** 0 to 1 */
export const updateProgress = ({ phase, loaded, total }: Pick<AppUpdate, 'phase' | 'loaded' | 'total'>) => (phase === 'ready' ? 1 : total ? Math.min(1, loaded / total) : 0)

const HOUR = 60 * 60 * 1000
let registration: ServiceWorkerRegistration | undefined
/** how often a download that failed was tried again by itself: another version may have come out meanwhile */
let again = 0

function follow(worker: ServiceWorker | null) {
  // the first visit: what is downloaded is the version that is open
  if (!worker || !navigator.serviceWorker.controller) return
  set({ phase: 'downloading', found: undefined })
  worker.addEventListener('statechange', () => {
    if (worker.state === 'installed') {
      again = 0
      set({ phase: 'ready' })
    } else if (worker.state === 'redundant' && registration?.installing === null && get().phase === 'downloading') {
      if (registration.waiting) return set({ phase: 'ready' })
      if (!navigator.onLine || again === 2) {
        again = 0
        return set({ phase: 'failed' })
      }
      again++
      set({ phase: 'idle', loaded: 0 })
      setTimeout(() => void searchUpdate(), 5000)
    }
  })
}

/** Registers the service worker and looks for new versions: now, every hour and when the app is shown again. */
export async function watchForUpdates() {
  if (!('serviceWorker' in navigator)) return
  const old = !!navigator.serviceWorker.controller
  let reloading = false
  // the new version took over, here or in another tab
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    replaced = true
    if (!old || reloading || withServer) return
    reloading = true
    location.reload()
  })
  new BroadcastChannel('app-update').onmessage = ({ data }: MessageEvent<{ loaded: number; total: number }>) => set(data)
  try {
    registration = await navigator.serviceWorker.register('/sw.js')
  } catch {
    return
  }
  const reg = registration
  reg.addEventListener('updatefound', () => follow(reg.installing))
  if (reg.waiting && old) set({ phase: 'ready' })
  if (reg.installing) follow(reg.installing)
  setInterval(() => void searchUpdate(), HOUR)
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void searchUpdate())
}

/**
 * Is there a new version? Of the app, and in the app for the computer also of the server there: both are
 * always looked for and taken together. `asked`: by the user, who then sees it even after "Später".
 */
export async function searchUpdate(asked = false) {
  const server = desktop?.do('search-update').catch(() => {})
  await Promise.all([server, searchApp(asked)])
}
async function searchApp(asked: boolean) {
  const before = get().phase
  if (before === 'checking' || before === 'downloading') return
  if (asked) set({ snoozed: false })
  // one that is ready stays ready while a newer one is looked for
  const quiet = before === 'ready'
  if (!quiet) set({ phase: 'checking', found: undefined })
  // long enough to be seen
  const seen = new Promise((resolve) => setTimeout(resolve, asked ? 700 : 0))
  let found: AppUpdate['found'] = 'offline'
  try {
    // asked right after the start it may not be registered yet
    const reg = registration ?? (await navigator.serviceWorker?.getRegistration())
    if (navigator.onLine) {
      await reg?.update()
      found = reg && 'current'
    }
  } catch {
    // no connection
  }
  await seen
  // a new version found meanwhile has changed the phase already
  if (get().phase === 'checking') set({ phase: 'idle', found })
}

/** What runs on this computer beside the page has a new version, which waits. */
const serverReady = async () => (await desktop?.state())?.update.phase === 'ready'

/** Somebody takes the update: what there is for the app and for the server on this computer, all at once. */
export async function takeUpdate() {
  if (get().wanted) return
  const { phase } = get()
  if (desktop && !(phase === 'ready' && (await serverReady()))) {
    // one part may have been found before the other
    set({ wanted: 'looking' })
    await searchUpdate()
    if (!['downloading', 'ready'].includes(get().phase) && !(await serverReady())) return set({ wanted: false })
  }
  set({ wanted: true })
}

/** The server is being taken along: the page waits for it before it reloads. */
let withServer = false
/** the new version of the page took over */
let replaced = false
let installing: Promise<void> | undefined

/** Lets the new version take over; the page reloads, or the whole app for the computer starts anew. */
export const installUpdate = () => (installing ??= install())
async function install() {
  const page = registration?.waiting
  withServer = await serverReady().catch(() => false)
  // before the server, which ends this page when it is there: the next start then has both
  page?.postMessage({ type: 'SKIP_WAITING' })
  if (withServer) {
    await desktop!.do('take-update').catch(() => {})
    const failed = (await desktop!.state()).update.phase === 'failed'
    // it ends by itself now; should it not, the page goes on
    if (!failed) return void setTimeout(() => location.reload(), 60_000)
    withServer = false
    if (!page) {
      installing = undefined
      return set({ phase: 'failed', wanted: false, snoozed: false })
    }
    if (replaced) return location.reload()
  }
  // should the browser not say that it took over
  setTimeout(() => location.reload(), 10_000)
}
