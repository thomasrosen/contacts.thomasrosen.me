import { locale } from '../i18n'
import { fullSrc, mediaBlob, mediaOf, patchMedia } from './mediaStore'
import { isPicture, turnOf, type Media, type Sheet } from './media'
import { hasText, textNow } from './mediaText'
import { drawable } from './mediaFile'
import { readPicture, type Line } from './ocr'
import { ask, distance, type Hit } from './placeFind'
import { lettersOn, lookOpen, wordsOn } from './photoLook'
import { apply, boxOf, fromWorld, matrixFor, metresAt, toWorld, WHOLE, type LngLat, type Matrix, type XY } from './sheetFit'
import type { RawTile, SheetAnswer, SheetJob } from './sheet.worker'
import type { Label } from './sheetMatch'
import { wholeTile } from './tiles'

/*
 * Finds out whether a picture shows a map, and of what: the names on it are read on the device and
 * looked for on the map around where it was taken (sheetMatch.ts), then it is moved until its
 * colours fit the forests, waters and roads there (sheetAlign.ts). No picture leaves the device;
 * only when nobody knows where it was taken are some of the names asked for at OpenStreetMap.
 */

/** Counts up when pictures should be looked at once more. */
export const SHEET_VERSION = 1
/** Counts up when those found by a device should be laid once more. 2: only the map, without the board around it. */
const LAID_VERSION = 2
/** Found by an older version, and nobody changed it. */
const laidBefore = (m: Media) => !!m.props.sheet?.auto && (m.props.sheetBy ?? 0) < LAID_VERSION

const MAP = 'Landkarte'
/** So many lines of text may be the names on a map. */
const ENOUGH = 6
export const looksLikeMap = (m: Media) => wordsOn(m).includes(MAP)
/** Worth looking: it looks like a map, or a lot is written on it and it is known where that was. */
const maybe = (m: Media) => isPicture(m) && (looksLikeMap(m) || (!!m.props.geo && (textNow(m.id)?.parts.length ?? 0) >= ENOUGH && !wordsOn(m).includes('Beleg')))
/** With so many it is looked at closely, though nobody knows yet that it is a map (phones don't look what is on a photo). */
const MANY = 12
/** Once it is known what is on it, it gets another chance. */
const lookedBy = (m: Media) => SHEET_VERSION - (lookOpen(m) ? 0.5 : 0)
/** Nobody looked yet whether it belongs on the map. Its text has to be read first. */
export const sheetOpen = (m: Media) => laidBefore(m) || (!m.props.sheet && (m.props.sheetBy ?? 0) < lookedBy(m) && !!hasText(m.id) && lettersOn(m).length > 20 && maybe(m))

// ---------------------------------------------------------------- the real map

const TIMEOUT = 25_000
/** Tiles of one zoom in a part of the world. */
async function tilesIn([x0, y0, x1, y1]: number[], z: number, most: number): Promise<RawTile[]> {
  const n = 2 ** z, keys: [number, number][] = []
  for (let x = Math.floor(x0 * n); x <= Math.floor(x1 * n); x++) for (let y = Math.max(0, Math.floor(y0 * n)); y <= Math.min(n - 1, Math.floor(y1 * n)); y++) keys.push([((x % n) + n) % n, y])
  if (keys.length > most) return []
  const signal = AbortSignal.timeout(TIMEOUT)
  const got = await Promise.all(keys.map(async ([x, y]) => ({ z, x, y, data: await wholeTile(`${z}/${x}/${y}`, signal).catch(() => null) })))
  return got.filter((t): t is RawTile => !!t.data)
}
const around = (at: LngLat, km: number) => {
  const [x, y] = toWorld(at), r = (km * 1000) / metresAt(y)
  return [x - r, y - r, x + r, y + r]
}

/** What maps show: a landscape, a wood or a park, a whole region. How far around to look for names, and in which tiles. */
const SIZES = [{ z: 10, km: 22 }, { z: 14, km: 2.2 }, { z: 12, km: 9 }, { z: 7, km: 200 }]

// ---------------------------------------------------------------- working it out

function work(job: SheetJob, transfer: Transferable[] = []): Promise<SheetAnswer> {
  const worker = new Worker(new URL('./sheet.worker.ts', import.meta.url), { type: 'module', name: locale })
  return new Promise<SheetAnswer>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<SheetAnswer>) => (data.error ? reject(new Error(data.error)) : resolve(data))
    worker.onerror = (e) => reject(new Error(e.message))
    worker.postMessage(job, transfer)
  }).finally(() => worker.terminate())
}

/** Pieces of about this many pixels, made as big as the reading wants them. */
const PIECE = 1100, READ = 1600
/** What names are read from may have mistakes: the map knows what they should be. */
const UNSURE = 0.5
/** Small letters are only read close up: the picture in overlapping pieces, at most twelve. */
async function readClosely(picture: ImageBitmap): Promise<Line[]> {
  const { width: W, height: H } = picture, side = Math.max(PIECE, Math.max(W, H) / 3.4), out: Line[] = []
  const w = Math.min(W, Math.round(side)), h = Math.min(H, Math.round(side)), k = Math.min(2, READ / Math.max(w, h))
  const starts = (all: number, one: number) => {
    const n = all > one ? Math.max(2, Math.ceil((all - one * 0.15) / (one * 0.85))) : 1
    return Array.from({ length: n }, (_, i) => (n > 1 ? Math.round(((all - one) * i) / (n - 1)) : 0))
  }
  for (const y of starts(H, h))
    for (const x of starts(W, w)) {
      const part = await createImageBitmap(picture, x, y, w, h, { resizeWidth: Math.round(w * k), resizeHeight: Math.round(h * k), resizeQuality: 'high' })
      for (const { text, at } of await readPicture(part, UNSURE)) out.push({ text, at: [(((at[0] / 100) * w + x) / W) * 100, (((at[1] / 100) * h + y) / H) * 100, (at[2] * w) / W, (at[3] * h) / H] })
      part.close()
    }
  return out
}
const labels = (lines: Pick<Line, 'text' | 'at'>[], W: number, H: number): Label[] =>
  lines.map(({ text, at: [x, y, w, h] }) => ({ text, at: [((x + w / 2) / 100) * W, ((y + h / 2) / 100) * H] as XY, w: (w / 100) * W, h: (h / 100) * H }))

/** Where most of the names are near each other, for a picture nobody knows the place of. */
async function guessPlace(lines: Label[], key: string): Promise<LngLat | undefined> {
  const names = [...new Set(lines.filter((l) => /^\p{Lu}[\p{L} .-]{4,}$/u.test(l.text) && l.text.split(' ').length < 4).sort((a, b) => b.h - a.h).map((l) => l.text))].slice(0, 10)
  const found: { name: string; at: LngLat }[] = []
  for (const q of names) {
    try {
      for (const h of await ask<Hit[]>('/api/geo/find', { q }, key)) if (h.category !== 'highway') found.push({ name: q, at: [Number(h.lon), Number(h.lat)] })
    } catch {
      // busy: the next one may still be answered
    }
    await new Promise((r) => setTimeout(r, 300))
  }
  let best: { at: LngLat; count: number } | undefined
  for (const f of found) {
    const near = found.filter((o) => distance(o.at, f.at) < 30_000), count = new Set(near.map((o) => o.name)).size
    if (count > (best?.count ?? 2)) best = { at: [near.reduce((s, o) => s + o.at[0], 0) / near.length, near.reduce((s, o) => s + o.at[1], 0) / near.length], count }
  }
  return best?.at
}

export type Found = Sheet & { /** for tests */ how: { names: number; chance: number; before: number; after: number; zoom: number } }

/** Where a picture of a map belongs; undefined when that can't be told. */
export async function findSheet(picture: ImageBitmap, { lines, geo, key, closely }: { /** read in it already */ lines?: Pick<Line, 'text' | 'at'>[]; geo?: LngLat; key: string; /** it surely is a map: read the small letters too */ closely: boolean }): Promise<Found | undefined> {
  const { width: W, height: H } = picture
  let texts = labels(lines ?? (await readPicture(picture)), W, H)
  const look = async (at: LngLat) => {
    for (const { z, km } of SIZES) {
      const tiles = await tilesIn(around(at, km), z, 25)
      const { match } = tiles.length ? await work({ want: 'match', tiles, lines: texts, w: W, h: H }) : {}
      if (match) return { match, z }
    }
  }
  let found = geo && (await look(geo))
  if (!found && closely) {
    texts = [...texts, ...labels(await readClosely(picture), W, H)]
    if (geo) found = await look(geo)
    // a photo of a map at home shows another place than where it was taken
    const other = found ? undefined : await guessPlace(texts, key)
    if (other) found = await look(other)
  }
  if (!found) return undefined
  const { match } = found, names = match.pairs.map((p) => p.from)
  // the part with names and some around it, drawn as finely as few tiles allow
  const box = boxOf(match.pairs.map((p) => p.to), 0.35), size = Math.max(box[2] - box[0], box[3] - box[1])
  const zoom = Math.min(14, Math.max(4, Math.floor(Math.log2(5 / size))))
  const tiles = await tilesIn(box, zoom, 49)
  const copy = await createImageBitmap(picture)
  const { aligned } = tiles.length ? await work({ want: 'align', tiles, picture: copy, starts: [match.matrix, matrixFor(match.pairs, 'same') ?? match.matrix], names }, [copy]) : {}
  const matrix: Matrix = aligned?.matrix ?? match.matrix
  const area = aligned?.area ?? ([[0, 0], [W, 0], [W, H], [0, H]] as XY[])
  const round = (v: number) => Math.round(v * 100) / 100
  // four spots say the same as the matrix, and can be moved by hand later
  const mid: XY = [area.reduce((s, c) => s + c[0], 0) / 4, area.reduce((s, c) => s + c[1], 0) / 4]
  const points = area.map(([x, y]) => {
    const px = round(((x + (mid[0] - x) * 0.3) / W) * 100), py = round(((y + (mid[1] - y) * 0.3) / H) * 100)
    const [lng, lat] = fromWorld(apply(matrix, [(px / 100) * W, (py / 100) * H]))
    return { x: px, y: py, at: [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6] as LngLat }
  })
  return { points, area: area.map(([x, y]) => [round((x / W) * 100), round((y / H) * 100)]), auto: true, how: { names: match.pairs.length, chance: match.chance, before: aligned?.before ?? 0, after: aligned?.after ?? 0, zoom: found.z } }
}

const spot = (geo?: string): LngLat | undefined => {
  const [lat, lng] = (geo ?? '').split(',').map(Number)
  return geo && Number.isFinite(lat) && Number.isFinite(lng) ? [lng, lat] : undefined
}

/** Finer than this no name is written, and a phone has only so much memory. */
const LONGEST = 4000
async function wholePicture(m: Media): Promise<ImageBitmap | null> {
  const src = await fullSrc(m), blob = src ? await (await fetch(src)).blob() : await mediaBlob(m, 1600)
  const whole = blob && (await drawable(blob, m.name))
  if (!whole || Math.max(whole.width, whole.height) <= LONGEST) return whole
  const k = LONGEST / Math.max(whole.width, whole.height)
  const small = await createImageBitmap(whole, { resizeWidth: Math.round(whole.width * k), resizeHeight: Math.round(whole.height * k), resizeQuality: 'high' })
  whole.close()
  return small
}

/** Puts a picture on the map if it is one. `asked`: somebody says that it is. False when it can't be told now; `found` says how it went. */
export async function placeSheet(m: Media, by: string, key: string, asked = false): Promise<{ done: boolean; found: boolean }> {
  try {
    const picture = await wholePicture(m), lines = textNow(m.id)?.parts.flatMap((p) => (p.at ? [{ text: p.text, at: p.at }] : []))
    if (!picture) return { done: false, found: false }
    const found = await findSheet(picture, { lines, geo: spot(m.props.geo), key, closely: asked || !!m.props.sheet || looksLikeMap(m) || (lines?.length ?? 0) >= MANY })
    picture.close()
    const now = mediaOf(m.id) ?? m
    if (turnOf(now) !== turnOf(m)) return { done: false, found: false }
    const { how: _, ...sheet } = found ?? {}
    // somebody was faster
    if (found && (!now.props.sheet || laidBefore(now))) patchMedia(m.id, { by, props: { sheet: sheet as Sheet, sheetBy: LAID_VERSION } })
    else if (now.props.sheet) laidBefore(now) && navigator.onLine && patchMedia(m.id, { by, props: { sheetBy: LAID_VERSION } })
    // without a net it is only not known yet
    else if (navigator.onLine) patchMedia(m.id, { by, props: { sheetBy: lookedBy(now) } })
    return { done: !!found || navigator.onLine, found: !!found }
  } catch (err) {
    console.error('sheet', err)
    return { done: false, found: false }
  }
}

/** Which part of a picture somebody lays by hand is the map, in percent, before anything is known about where it belongs; undefined: that can't be told. */
export async function cutSheet(m: Media): Promise<XY[] | undefined> {
  const blob = await mediaBlob(m, 1600), picture = blob && (await drawable(blob, m.name))
  if (!picture) return undefined
  const { width: w, height: h } = picture
  // whoever takes a picture of a map has it in the middle
  const names = MIDDLE.map(([x, y]): XY => [x * w, y * h])
  const { area } = await work({ want: 'cut', picture, matrix: [1, 0, 0, 0, 1, 0, 0, 0, 1], names }, [picture])
  const part = area?.map(([x, y]): XY => [Math.round((x / w) * 1e4) / 100, Math.round((y / h) * 1e4) / 100])
  return part?.some((p, i) => Math.hypot(p[0] - WHOLE[i][0], p[1] - WHOLE[i][1]) > 1) ? part : undefined
}
const MIDDLE: XY[] = [[0.35, 0.35], [0.65, 0.35], [0.65, 0.65], [0.35, 0.65]]
