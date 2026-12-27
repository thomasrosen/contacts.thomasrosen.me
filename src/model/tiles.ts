import type { LngLat } from './geoData'
import { HILL_ZOOMS, hillPicture, hillUrl, packHills } from './hills'
import { slimTile, withGround } from './tileSlim'

/*
 * The tiles of the map (OpenFreeMap: OpenStreetMap in the OpenMapTiles schema, no key) and which of
 * them stay on this device, so that the map works offline.
 *
 * Every tile the map asks for comes from here: from this device if it is there, else from the net
 * and then kept. There is a fixed amount of space. When it is full, the tiles that are needed least
 * go: what counts is how many people, organisations, places and photos are in a tile, and how often
 * it was looked at lately (`need`). While online, the most needed ones are fetched ahead.
 *
 * A tile that is not here while offline answers "404"; MapLibre then draws the nearest coarser one
 * that is here, cut to its place (`sparse` in mapStyle.ts). Below all of it is the built-in world.
 *
 * The heights for the hills (hills.ts) are kept the same way, in the same space; their keys start
 * with "h/".
 *
 * Measured: everything from a country down to the houses around one spot (zoom 4–14) is about
 * 1.1 MB as it is stored (slimmed and gzipped, 40 % of what comes over the net); spots near each
 * other share most of it.
 */

export const TILE_URL = 'tiles://{z}/{x}/{y}'
export const TILE_ZOOMS = { min: 4, max: 14 }
export const TILE_BUDGET = 150_000_000
/** fetched ahead per day at most, so a phone on mobile data is not surprised */
const AHEAD_PER_DAY = 40_000_000
const TILESET = 'https://tiles.openfreemap.org/planet'
const DAY = 24 * 60 * 60 * 1000
/** older ones are fetched again when they are looked at */
const STALE = 90 * DAY
/** looking at a tile counts half after this time */
const HALF_LIFE = 45 * DAY

type Meta = { key: string; size: number; views: number; at: number; got: number }

const DB = 'map-tiles'
let dbp: Promise<IDBDatabase> | null = null
const db = () =>
  (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('meta', { keyPath: 'key' })
      req.result.createObjectStore('data')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))

const done = (tx: IDBTransaction) =>
  new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = tx.onabort = () => reject(tx.error)
  })

const metas = new Map<string, Meta>()
let total = 0
let loaded: Promise<void> | null = null
const load = () =>
  (loaded ??= (async () => {
    try {
      const all = await new Promise<Meta[]>((resolve, reject) => {
        void db().then((d) => {
          const req = d.transaction('meta').objectStore('meta').getAll()
          req.onsuccess = () => resolve(req.result as Meta[])
          req.onerror = () => reject(req.error)
        }, reject)
      })
      for (const m of all) metas.set(m.key, m)
      total = all.reduce((s, m) => s + m.size, 0)
    } catch {
      /* no IndexedDB (private mode): tiles come from the net */
    }
  })())

const through = async (data: Uint8Array | ArrayBuffer, stream: CompressionStream | DecompressionStream) => new Uint8Array(await new Response(new Blob([data as BlobPart]).stream().pipeThrough(stream)).arrayBuffer())

async function read(key: string): Promise<Uint8Array | null> {
  try {
    const d = await db()
    const data = await new Promise<ArrayBuffer | undefined>((resolve, reject) => {
      const req = d.transaction('data').objectStore('data').get(key)
      req.onsuccess = () => resolve(req.result as ArrayBuffer | undefined)
      req.onerror = () => reject(req.error)
    })
    return data ? await through(data, new DecompressionStream('gzip')) : null
  } catch {
    return null
  }
}

const isHill = (key: string) => key.startsWith('h/')
/** zoom, x, y */
const place = (key: string) => (isHill(key) ? key.slice(2) : key).split('/').map(Number) as [number, number, number]

/** `tile`: already as small as it gets */
async function keep(key: string, tile: Uint8Array, seen: boolean) {
  const data = await through(tile, new CompressionStream('gzip'))
  const old = metas.get(key), now = Date.now()
  const m: Meta = { key, size: data.length, views: (old?.views ?? 0) + (seen && !old ? 1 : 0), at: seen ? now : (old?.at ?? now), got: now }
  const tx = (await db()).transaction(['meta', 'data'], 'readwrite')
  tx.objectStore('meta').put(m)
  tx.objectStore('data').put(data.buffer, key)
  await done(tx)
  total += m.size - (old?.size ?? 0)
  metas.set(key, m)
  if (total > TILE_BUDGET) await evict()
  return m.size
}

// ---------------------------------------------------------------- what is needed

/** How many things are in each tile, by its key. */
let things: Map<string, number> | null = null

const tileAt = ([lng, lat]: LngLat, z: number) => {
  const n = 2 ** z, r = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180
  return [((lng + 180) / 360) * n, ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n]
}
/** The tiles a spot needs at one zoom: close up also the one next to it when it is near its edge. */
function tilesAround(at: LngLat, z: number) {
  const [x, y] = tileAt(at, z), near = z >= 12 ? 0.25 : 0
  const keys = new Set<string>()
  for (const dx of [-near, near]) for (const dy of [-near, near]) keys.add(`${z}/${Math.floor(x + dx)}/${Math.floor(y + dy)}`)
  return keys
}

function need(key: string, m = metas.get(key)) {
  const views = m ? m.views * 0.5 ** ((Date.now() - m.at) / HALF_LIFE) : 0
  // a coarse one stands in for many finer ones that are missing
  return 2 * Math.log2(1 + (things?.get(key) ?? 0)) + Math.log2(1 + views) + (TILE_ZOOMS.max - place(key)[0]) * 0.1 - (isHill(key) ? 0.5 : 0)
}

async function evict() {
  // before it is known where everything is, nothing can be judged
  if (!things) return
  const order = [...metas.values()].map((m) => ({ m, need: need(m.key, m) })).sort((a, b) => a.need - b.need || a.m.at - b.m.at)
  const gone: string[] = []
  for (const { m } of order) {
    if (total <= TILE_BUDGET * 0.97) break
    total -= m.size
    metas.delete(m.key)
    gone.push(m.key)
  }
  if (!gone.length) return
  const tx = (await db()).transaction(['meta', 'data'], 'readwrite')
  for (const key of gone) {
    tx.objectStore('meta').delete(key)
    tx.objectStore('data').delete(key)
  }
  await done(tx)
}

const viewed = new Set<string>()
let viewTimer: ReturnType<typeof setTimeout> | undefined
function look(m: Meta) {
  m.views++
  m.at = Date.now()
  viewed.add(m.key)
  viewTimer ??= setTimeout(() => {
    viewTimer = undefined
    void db().then((d) => {
      const store = d.transaction('meta', 'readwrite').objectStore('meta')
      for (const key of viewed) if (metas.has(key)) store.put(metas.get(key))
      viewed.clear()
    })
  }, 3000)
}

// ---------------------------------------------------------------- the net

let template: Promise<string> | null = null
/** The address changes with every edition of the map (about weekly). */
const tileset = () =>
  (template ??= fetch(TILESET)
    .then((r) => r.json() as Promise<{ tiles: string[] }>)
    .then((j) => j.tiles[0])
    .catch((e) => {
      template = null
      throw e
    }))

async function download(key: string, signal?: AbortSignal): Promise<Uint8Array | null> {
  const [z, x, y] = place(key)
  const url = isHill(key) ? hillUrl(z, x, y) : (await tileset()).replace('{z}', `${z}`).replace('{x}', `${x}`).replace('{y}', `${y}`)
  const timeout = AbortSignal.timeout(15_000)
  const res = await fetch(url, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
  if (!res.ok) return null
  const data = await res.arrayBuffer()
  return isHill(key) ? packHills(data, z) : new Uint8Array(data)
}
const slim = (key: string, tile: Uint8Array) => (isHill(key) ? tile : slimTile(tile))

/** Something could not be fetched: the maps ask again once the net is back. */
let missed = false
const waiting = new Set<() => void>()
/** Called when tiles that were missing can be had now. */
export const onTilesBack = (f: () => void) => {
  waiting.add(f)
  return () => void waiting.delete(f)
}
const back = () => {
  if (!missed) return
  missed = false
  waiting.forEach((f) => f())
}
window.addEventListener('online', back)

const NOT_HERE = () => Object.assign(new Error('Kachel nicht da'), { status: 404 })
const idle = (f: () => void) => ('requestIdleCallback' in window ? requestIdleCallback(f, { timeout: 5000 }) : setTimeout(f, 500))

/** A tile from this device, or from the net and then kept. */
async function tile(key: string, signal: AbortSignal): Promise<Uint8Array> {
  await load()
  const m = metas.get(key)
  if (m) {
    const here = await read(key)
    if (here) {
      look(m)
      if (navigator.onLine && Date.now() - m.got > STALE) idle(() => void download(key).then((t) => t && keep(key, slim(key, t), false)).catch(() => {}))
      return here
    }
  }
  try {
    if (!navigator.onLine) throw NOT_HERE()
    const got = await download(key, signal)
    if (!got) throw NOT_HERE()
    idle(() => void keep(key, slim(key, got), true).catch(() => {}))
    back()
    return got
  } catch (e) {
    if (signal.aborted) throw e
    missed = true
    throw NOT_HERE()
  }
}

/** A tile with everything the net has in it (names the map does not draw); what this device has when there is no net. */
export async function wholeTile(key: string, signal: AbortSignal): Promise<Uint8Array | null> {
  try {
    const got = navigator.onLine ? await download(key, signal) : null
    if (got) return got
  } catch (e) {
    if (signal.aborted) throw e
  }
  return tile(key, signal).catch(() => null)
}

/** What the map gets for `tiles://z/x/y`. */
export const loadTile = async (url: string, signal: AbortSignal) => withGround(await tile(url.replace('tiles://', ''), signal))

/** What the map gets for `hills://z/x/y`: where the tile is not to be had, a part of the nearest coarser one that is here. */
export async function loadHills(url: string, signal: AbortSignal): Promise<ImageBitmap> {
  const key = url.replace('hills://', 'h/')
  const [z, x, y] = place(key)
  try {
    return await hillPicture(await tile(key, signal), z, x, y)
  } catch (e) {
    if (signal.aborted) throw e
    for (let from = z - 1; from >= HILL_ZOOMS.min; from--) {
      const above = `h/${from}/${x >> (z - from)}/${y >> (z - from)}`
      const data = metas.has(above) ? await read(above) : null
      if (data) return hillPicture(data, z, x, y, from)
    }
    throw e
  }
}

// ---------------------------------------------------------------- ahead of time

let filling = false
/** Where the people, organisations, places and photos are: decides which tiles stay, and which are fetched ahead. */
export async function setTileThings(spots: LngLat[]) {
  const next = new Map<string, number>()
  for (const at of spots) {
    for (let z = TILE_ZOOMS.min; z <= TILE_ZOOMS.max; z++) for (const key of tilesAround(at, z)) next.set(key, (next.get(key) ?? 0) + 1)
    for (let z = HILL_ZOOMS.min; z <= HILL_ZOOMS.max; z++) for (const key of tilesAround(at, z)) next.set(`h/${key}`, (next.get(`h/${key}`) ?? 0) + 1)
  }
  things = next
  await load()
  if (total > TILE_BUDGET) await evict()
  void fill()
}

const AHEAD_KEY = 'tilesAhead'
const today = () => new Date().toISOString().slice(0, 10)
function spent(add = 0) {
  let s = { day: '', bytes: 0 }
  try {
    s = JSON.parse(localStorage.getItem(AHEAD_KEY) ?? '') as typeof s
  } catch {
    /* nothing yet */
  }
  if (s.day !== today()) s = { day: today(), bytes: 0 }
  if (add) localStorage.setItem(AHEAD_KEY, JSON.stringify({ ...s, bytes: s.bytes + add }))
  return s.bytes + add
}

async function fill() {
  const saving = (navigator as { connection?: { saveData?: boolean } }).connection?.saveData
  if (filling || !things || saving || !navigator.onLine) return
  filling = true
  try {
    const wanted = [...things.keys()].filter((key) => !metas.has(key)).map((key) => ({ key, need: need(key) })).sort((a, b) => b.need - a.need)
    // full: only what is needed more than the least needed that is here
    const least = () => Math.min(...[...metas.values()].map((m) => need(m.key, m)))
    let failed = 0
    const worker = async () => {
      for (let w = wanted.shift(); w; w = wanted.shift()) {
        if (!navigator.onLine || failed > 5 || spent() > AHEAD_PER_DAY) return
        if (total > TILE_BUDGET * 0.96 && w.need <= least()) return
        try {
          const got = await download(w.key)
          if (got && !metas.has(w.key)) spent(await keep(w.key, slim(w.key, got), false))
        } catch {
          failed++
        }
      }
    }
    await Promise.all([worker(), worker(), worker()])
  } finally {
    filling = false
  }
}

export async function tileStats() {
  await load()
  return { n: metas.size, bytes: total, budget: TILE_BUDGET }
}

/** Makes room on this device: what is looked at comes back at once, what is fetched ahead from tomorrow on. */
export async function emptyTiles() {
  await load()
  spent(AHEAD_PER_DAY)
  const tx = (await db()).transaction(['meta', 'data'], 'readwrite')
  tx.objectStore('meta').clear()
  tx.objectStore('data').clear()
  await done(tx)
  metas.clear()
  viewed.clear()
  total = 0
}

export async function clearTiles() {
  metas.clear()
  total = 0
  loaded = null
  const d = await dbp?.catch(() => null)
  d?.close()
  dbp = null
  localStorage.removeItem(AHEAD_KEY)
  await new Promise<void>((r) => {
    const req = indexedDB.deleteDatabase(DB)
    req.onsuccess = req.onerror = req.onblocked = () => r()
  })
}
