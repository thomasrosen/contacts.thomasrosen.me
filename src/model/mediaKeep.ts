import { whatGoes, worth } from '../server/keep'
import { loadTiny, openedOf } from './mediaTiny'
import { photoCacheBytes } from './photos'

/*
 * Which pictures and files of the library stay on this device. What goes is still in the cloud and
 * comes back when it is looked at.
 *
 * - How much they may take is chosen in the statistics (`limit`), on this device only. Without a
 *   limit something goes only when the browser is running out of room.
 * - What was opened most on this device stays longest, of whatever kind it is (src/server/keep.ts,
 *   the same for every server). Of those never opened the ones shown longest ago go first.
 * - The smallest previews (mediaTiny.ts), the profile pictures, files still to be sent and the
 *   pictures of laid maps always stay (those have a limit of their own, `keepSheets`).
 */

export const CACHE = 'media-v1'
/** big previews and whole pictures */
export const BIG_CACHE = 'media-big-v1'
/** documents that were opened, for offline */
export const FILE_CACHE = 'media-files-v1'
/** pictures of maps that lie on the big map, whole: for a walk without a net */
export const SHEET_CACHE = 'media-sheets-v1'

const MB = 1e6, GB = 1e9
export const LIMITS = [25 * MB, 50 * MB, 100 * MB, 250 * MB, GB, 5 * GB, 10 * GB, 50 * GB, Infinity]
const LIMIT_KEY = 'mediaLimit'
/** In bytes; Infinity: as much as wanted. */
export const limit = () => Number(localStorage.getItem(LIMIT_KEY)) || Infinity
export function setLimit(bytes: number) {
  if (Number.isFinite(bytes)) localStorage.setItem(LIMIT_KEY, String(bytes))
  else localStorage.removeItem(LIMIT_KEY)
}

export type Kept = { key: string; cache: string; size: number }
/** Whether it has to stay; the id of its entry and which size of it this is. */
export type Stays = (id: string, size: string) => boolean

const named = (k: Kept) => k.key.split('/media-cache/')[1]?.split('/') ?? []
const staysHere = (k: Kept, stays: Stays) => {
  const [size, id] = named(k)
  return k.cache === SHEET_CACHE || size === '64' || stays(id, size)
}
/** what was shown so shortly ago is probably still looked at */
const NOW = 10 * 60_000

/** What has to go so that all of it takes no more than `goal`. `shown`: when it was last shown; `opened`: how much a file is worth. */
export const goingFrom = (all: Kept[], goal: number, now: number, shown: (key: string) => number, opened: (id: string) => number, stays: Stays) =>
  whatGoes(all, goal, (k) => ({ size: k.size, stays: staysHere(k, stays), now: now - shown(k.key) < NOW, worth: opened(named(k)[1]), seen: shown(k.key) }))

const sizeOf = async (res: Response) => Number(res.headers.get('content-length')) || (await res.blob()).size
async function readAll(): Promise<Map<string, Kept>> {
  const all = new Map<string, Kept>()
  for (const name of [BIG_CACHE, FILE_CACHE, CACHE, SHEET_CACHE]) {
    if (!(await caches.has(name))) continue
    const cache = await caches.open(name)
    const found = await Promise.all((await cache.keys()).map(async (req) => ({ key: req.url, res: await cache.match(req) })))
    for (const { key, res } of found) if (res) all.set(`${name} ${key}`, { key, cache: name, size: await sizeOf(res) })
  }
  return all
}

/** what is there; read once something may have to go, then kept up to date */
let index: Promise<Map<string, Kept>> | null = null
/** when something was shown last */
const seen = new Map<string, number>()
const href = (key: string) => new URL(key, location.origin).href
export const looked = (key: string) => void seen.set(href(key), Date.now())

let stays: Stays = () => true
/** The library says what has to stay (mediaStore.ts). */
export const setStays = (f: Stays) => void (stays = f)

let timer: ReturnType<typeof setTimeout> | undefined
/** Something new is on this device. */
export function added(key: string, cache: string, size: number) {
  looked(key)
  const k = { key: href(key), cache, size }
  void index?.then((all) => {
    all.delete(`${cache} ${k.key}`)
    all.set(`${cache} ${k.key}`, k)
  })
  timer ??= setTimeout(() => {
    timer = undefined
    void tidy()
  }, 1000)
}
/** They changed in another way: read again. */
export const recount = () => void (index = null)

async function drop(gone: Kept[]) {
  const all = await index
  for (const k of gone) {
    await (await caches.open(k.cache)).delete(k.key)
    all?.delete(`${k.cache} ${k.key}`)
  }
}

let working: Promise<void> = Promise.resolve()
const inTurn = (f: () => Promise<void>) => (working = working.then(f).catch((err) => console.error('media tidy', err)))

/** Removes what is over the limit, or what the browser has no room for. */
export const tidy = () =>
  inTurn(async () => {
    const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {}
    // the address book itself needs room too
    const over = quota ? usage - quota * 0.8 : 0
    if (limit() === Infinity && over <= 0) return
    const all = [...(await (index ??= readAll())).values()]
    const total = all.reduce((n, k) => n + k.size, 0)
    const faces = await photoCacheBytes().catch(() => 0)
    const now = Date.now(), goal = Math.max(0, Math.min(limit() - faces, over > 0 ? total - over : Infinity))
    await loadTiny()
    await drop(goingFrom(all, goal, now, (key) => seen.get(key) ?? 0, (id) => worth(openedOf(id), now), stays))
  })

/** What `emptyPictures` would free. */
export async function removableBytes() {
  return [...(await readAll()).values()].reduce((n, k) => n + (staysHere(k, stays) ? 0 : k.size), 0)
}
/** Removes everything that comes back when it is looked at. */
export const emptyPictures = () =>
  inTurn(async () => {
    index = readAll()
    await drop([...(await index).values()].filter((k) => !staysHere(k, stays)))
  })
