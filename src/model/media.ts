/*
 * Photos and other files: the shared library. Shared by the app and the server (no browser or
 * Worker types here).
 *
 * An entry is a thing with free props like everything else, but it does not live in the Yjs
 * document: tens of thousands of them would fill the memory of every phone. The server keeps them
 * in tables of their own (worker/media.ts), devices load what changed since their last visit
 * (src/model/mediaStore.ts). The files are in the R2 bucket under the entry's id; the name they
 * had is only stored here.
 */

/** Positions and sizes in percent: x and widths of the picture's width, y and heights of its height; the radius of its width. */
export type Circle = { t: 'circle'; x: number; y: number; r: number }
export type Rect = { t: 'rect'; x: number; y: number; w: number; h: number }
export type Shape = Circle | Rect

/** Somebody or something in the picture: a person (circle), an organisation or a place (rectangle), or without a spot. */
export type MediaLink = { id: string; thing: string; shape?: Shape; /** the nickname they go by there; see identities.ts */ as?: string }
/** Like the date props of a thing: what it is, a date of which parts may be missing, how exact. */
export type MediaDate = { id: string; label?: string; value: string; approx?: string }
/** A face found in the picture. `off`: it is none, or nobody one wants to name; never shown again. */
export type Face = Circle & { off?: boolean }
export type Look = { x: number; y: number; r: number; q: number }
export type Camera = { make?: string; model?: string; lens?: string; focal?: number; focal35?: number; aperture?: number; exposure?: string; iso?: number; flash?: boolean }

export type Turn = 0 | 90 | 180 | 270
/**
 * How the picture is changed for looking at it. The file, its previews and every position kept
 * with it stay as they were; only the devices show them differently (`asShown`, mediaStore.ts).
 */
export type Edits = { /** degrees clockwise */ turn?: Turn }

export type MediaProps = {
  edits?: Edits
  title?: string
  note?: string
  dates?: MediaDate[]
  /** "lat,lng" like the geo prop of places */
  geo?: string
  camera?: Camera
  /** missing: nobody looked for faces yet */
  faces?: Face[]
  /** which version of the search found them (`FACES_VERSION`); missing: the first */
  facesBy?: number
  /** when they were looked for last */
  facesAt?: number
  /** how good the faces of named people look, 0–100 (faceLook.ts), to choose their profile picture */
  looks?: Look[]
  /** which version said so (`LOOKS_VERSION`) */
  looksBy?: number
  /** loaded from a profile in the web */
  source?: { service: string; user: string }
}

/** ok: 64, 400 and 1600 px exist. self: the file is small enough to be its own preview. client: the server can't, a browser that has the file makes them. none: no picture. */
export type PreviewState = 'wait' | 'ok' | 'self' | 'client' | 'none'

export type Media = {
  id: string
  /** counts up with every change of any entry */
  seq: number
  name: string
  mime: string
  size: number
  hash: string
  w?: number
  h?: number
  /** the file has arrived in the bucket */
  ready: boolean
  preview: PreviewState
  props: MediaProps
  links: MediaLink[]
  createdAt: number
  createdBy: string
  updatedAt: number
  updatedBy: string
  deletedAt?: number
  /** gone for good: the devices forget it */
  purged?: boolean
}

/** What a device sends to change an entry. A prop set to null is removed. */
export type MediaPatch = {
  by: string
  props?: { [K in keyof MediaProps]?: MediaProps[K] | null }
  links?: (MediaLink | { id: string; gone: true })[]
  deleted?: boolean
}
export type MediaCreate = {
  by: string
  at: number
  name: string
  mime: string
  size: number
  hash: string
  w?: number
  h?: number
  props: MediaProps
  links: MediaLink[]
  /** every tag found in the file */
  exif?: ExifTag[]
}
export type ExifTag = [group: string, name: string, value: string]

export type PreviewSize = 64 | 400 | 1600
export const PREVIEW_SIZES: PreviewSize[] = [64, 400, 1600]
/** deleted entries stay this long, then their files go too */
export const TRASH_DAYS = 30
/** files above this are sent in parts (each at least 5 MiB, all but the last the same size) */
export const PART_BYTES = 16 * 1024 * 1024
/** the most Cloudflare Images takes */
export const MAX_SERVER_PREVIEW = 20_000_000

const RAW = /\.(dng|cr2|cr3|crw|nef|nrw|arw|srf|sr2|raf|orf|rw2|pef|srw|3fr|iiq|x3f|rwl|gpr)$/i
const HEIC = /\.(heic|heif)$/i
export type MediaKind = 'image' | 'raw' | 'video' | 'audio' | 'file'
export function mediaKind({ name, mime }: { name: string; mime: string }): MediaKind {
  if (RAW.test(name) || /^image\/x-/.test(mime)) return 'raw'
  if (mime.startsWith('image/') || HEIC.test(name)) return 'image'
  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  return 'file'
}
export const isHeic = ({ name, mime }: { name: string; mime: string }) => /^image\/hei[cf]/.test(mime) || HEIC.test(name)
export const isPicture = (m: Pick<Media, 'name' | 'mime'>) => ['image', 'raw'].includes(mediaKind(m))

const round = (n: number) => Math.round(n * 100) / 100
/** Stored with two decimals: finer than a pixel of any picture. */
export const roundShape = <T extends Shape>(s: T): T => roundNumbers(s)
function roundNumbers<T extends object>(s: T): T {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v])) as T
}

// ---------------------------------------------------------------- turned pictures

/** Degrees clockwise the picture is turned by. */
export const turnOf = (m: { props: MediaProps }): Turn => m.props.edits?.turn ?? 0
const turnBy = (turn: number) => ((((Math.round(turn / 90) * 90) % 360) + 360) % 360) as Turn

/** Where a spot of a picture of w × h px is once that is turned clockwise. */
function turnSpot<T extends { x: number; y: number; r: number } | Rect>(s: T, turn: Turn, w = 1, h = 1): T {
  for (let left = turn; left > 0; left -= 90) {
    // the radius is measured by the width, which is the height now
    s = 'r' in s ? { ...s, x: 100 - s.y, y: s.x, r: (s.r * w) / h } : { ...s, x: 100 - s.y - s.h, y: s.x, w: s.h, h: s.w }
    ;[w, h] = [h, w]
  }
  return s
}

/** An entry as people see it: its size and every position in the turned picture. */
export function asShown(m: Media): Media {
  const turn = turnOf(m), { w, h } = m, { faces, looks } = m.props
  if (!turn) return m
  return {
    ...m,
    ...(turn === 180 || !w || !h ? {} : { w: h, h: w }),
    props: { ...m.props, ...(faces && { faces: faces.map((f) => turnSpot(f, turn, w, h)) }), ...(looks && { looks: looks.map((l) => turnSpot(l, turn, w, h)) }) },
    links: m.links.map((l) => (l.shape ? { ...l, shape: turnSpot(l.shape, turn, w, h) } : l)),
  }
}

/** The way back: a change with positions in the picture as it is shown, for the entry as it is stored. */
export function asStored(p: MediaPatch, m: Media): MediaPatch {
  const turn = turnOf(m), { faces, looks } = p.props ?? {}
  if (!turn) return p
  const [w, h] = turn === 180 ? [m.w, m.h] : [m.h, m.w]
  const back = <T extends { x: number; y: number; r: number } | Rect>(s: T) => roundNumbers(turnSpot(s, turnBy(-turn), w, h))
  return {
    ...p,
    ...(p.props && { props: { ...p.props, ...(faces && { faces: faces.map(back) }), ...(looks && { looks: looks.map(back) }) } }),
    ...(p.links && { links: p.links.map((l) => ('shape' in l && l.shape ? { ...l, shape: back(l.shape) } : l)) }),
  }
}

/** Turns a picture on by so many degrees. What was found in it is looked for once more: more can be seen in it upright. */
export function turnPatch(m: Media, by: string, degrees: number): MediaPatch {
  const { turn: _, ...rest } = m.props.edits ?? {}, turn = turnBy(turnOf(m) + degrees)
  const edits: Edits = { ...rest, ...(turn && { turn }) }
  return { by, props: { edits: Object.keys(edits).length ? edits : null, facesBy: null, looksBy: null } }
}

/** A patch applied to an entry (on the device right away, on the server for good). */
/** Found by a device on its own: nobody changed anything. */
export const onlyFound = (p: MediaPatch) => !p.links?.length && p.deleted === undefined && Object.keys(p.props ?? {}).every((k) => ['faces', 'facesBy', 'facesAt', 'looks', 'looksBy'].includes(k))

export function applyPatch(m: Media, p: MediaPatch, now: number): Media {
  const props = { ...m.props } as Record<string, unknown>
  for (const [k, v] of Object.entries(p.props ?? {})) {
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length && k !== 'faces')) delete props[k]
    else props[k] = v
  }
  let links = m.links
  for (const l of p.links ?? []) {
    if ('gone' in l) links = links.filter((x) => x.id !== l.id)
    else links = links.some((x) => x.id === l.id) ? links.map((x) => (x.id === l.id ? l : x)) : [...links, l]
  }
  const next: Media = { ...m, props: props as MediaProps, links, ...(onlyFound(p) ? {} : { updatedAt: now, updatedBy: p.by }) }
  if (p.deleted === true) next.deletedAt = m.deletedAt ?? now
  if (p.deleted === false) delete next.deletedAt
  return next
}

/** When it was taken: the first date with that name, else the first one. */
export const takenAt = (m: Media) => (m.props.dates?.find((d) => d.label === TAKEN) ?? m.props.dates?.[0])?.value ?? ''
export const TAKEN = 'Aufgenommen'
/** Order of the library: when taken, else when added. */
export function sortTime(m: Media): number {
  const p = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?(?:T(\d\d):?(\d\d)?(?::(\d\d))?)?/.exec(takenAt(m))
  if (!p) return m.createdAt
  return new Date(Number(p[1]), Number(p[2] ?? 1) - 1, Number(p[3] ?? 1), Number(p[4] ?? 0), Number(p[5] ?? 0), Number(p[6] ?? 0)).getTime()
}

/** Every head and other spot known in a picture. */
export const spotsOf = (m: Media): Shape[] => [...m.links.flatMap((l) => l.shape ?? []), ...(m.props.faces ?? []).filter((f) => !f.off).map(({ x, y, r }) => ({ t: 'circle' as const, x, y, r }))]

/** The square around one person, close enough that nobody next to them is in it. */
export function cropAlone(s: Shape, others: Shape[], w: number, h: number) {
  if (s.t !== 'circle') return cropSquare(s, w, h)
  const own = (s.r / 100) * w
  let half = own * 1.3
  for (const o of others) {
    if (o.t !== 'circle') continue
    const r = (o.r / 100) * w, away = Math.max((Math.abs(o.x - s.x) / 100) * w, (Math.abs(o.y - s.y) / 100) * h)
    // the same head, found or marked twice
    if (away < Math.max(own, r) * 0.6) continue
    half = Math.min(half, away - r * 0.7)
  }
  return cropSquare(s, w, h, Math.max(half / own, 0.8))
}

/** Air around a head where somebody is shown small: the face fills it, and a little of what is around it stays. */
export const FACE_AIR = 1.45
/** Fewer pixels than this are only a blur: a tiny head is shown with more around it. */
const CROP_MIN = 64

/** The square around a spot, with some air, inside a picture of w × h px. */
export function cropSquare(s: Shape, w: number, h: number, air = FACE_AIR) {
  const cx = ((s.t === 'circle' ? s.x : s.x + s.w / 2) / 100) * w, cy = ((s.t === 'circle' ? s.y : s.y + s.h / 2) / 100) * h
  const want = s.t === 'circle' ? Math.max((s.r / 100) * w * 2 * air, CROP_MIN) : Math.max((s.w / 100) * w, (s.h / 100) * h)
  const side = Math.min(want, w, h)
  const into = (v: number, max: number) => Math.min(Math.max(v, 0), max)
  return { x: into(cx - side / 2, w - side), y: into(cy - side / 2, h - side), side }
}
