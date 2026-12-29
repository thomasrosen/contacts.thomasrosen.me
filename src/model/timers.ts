import { create } from 'zustand'
import { uid } from './ids'

/*
 * The timers that run on this device, started by a tap on a time span in a recipe or in
 * instructions (guide.ts). They are kept by the moment they end, so they go on while the app is
 * closed, and every window of the app shows the same ones.
 */

export type Timer = {
  id: string
  /** the document it was started in, and where in it (`data-place`) */
  media: string
  place: string
  /** which time span there: so that it says itself that it runs */
  key: string
  /** what it is for: "Teig kneten" */
  label: string
  seconds: number
  /** when it ends; while it is paused there is only what is `left`, in milliseconds */
  ends?: number
  left?: number
}

const KEY = 'timers'
/** Nobody waits any more for what ended longer ago than this. */
const FORGET = 3600_000

export const leftOf = (t: Timer, now = Date.now()) => (t.ends === undefined ? (t.left ?? 0) : t.ends - now)
export const isOver = (t: Timer, now = Date.now()) => t.ends !== undefined && t.ends <= now

function stored(): Timer[] {
  try {
    const list = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? '[]') as Timer[]
    return list.filter((t) => leftOf(t) > -FORGET)
  } catch {
    return []
  }
}
export const useTimers = create<{ list: Timer[] }>(() => ({ list: stored() }))
const save = (list: Timer[]) => {
  useTimers.setState({ list })
  try {
    localStorage.setItem(KEY, JSON.stringify(list))
  } catch {
    // no room, or not allowed: they run until the app is closed
  }
}
// another window of the app changed them
globalThis.addEventListener?.('storage', (e) => (e as StorageEvent).key === KEY && useTimers.setState({ list: stored() }))

const all = () => useTimers.getState().list
/** What a timer is started from: a time span in a text. */
export type Spot = Pick<Timer, 'media' | 'place' | 'key' | 'label' | 'seconds'>
/** The one whose window is open, also before it runs. */
export const useTimerWindow = create<{ spot?: Spot }>(() => ({}))
export const findTimer = (s: Spot, list = all()) => list.find((t) => t.media === s.media && t.key === s.key)
export const startTimer = ({ media, place, key, label, seconds }: Spot) => save([...all(), { media, place, key, label, seconds, id: uid(), ends: Date.now() + seconds * 1000 }])
export const endTimer = (id: string) => save(all().filter((t) => t.id !== id))
/** Holds it, or lets it go on. */
export const pauseTimer = (id: string) =>
  save(all().map((t) => (t.id !== id || isOver(t) ? t : t.ends === undefined ? { ...t, left: undefined, ends: Date.now() + (t.left ?? 0) } : { ...t, ends: undefined, left: leftOf(t) })))
/** A little longer; one that is over goes on for just that. */
export const moreTime = (id: string, seconds: number) =>
  save(all().map((t) => (t.id !== id ? t : t.ends === undefined ? { ...t, left: (t.left ?? 0) + seconds * 1000 } : { ...t, ends: Math.max(t.ends, Date.now()) + seconds * 1000 })))
/** Once more from the beginning. */
export const restartTimer = (id: string) => save(all().map((t) => (t.id === id ? { ...t, left: undefined, ends: Date.now() + t.seconds * 1000 } : t)))
