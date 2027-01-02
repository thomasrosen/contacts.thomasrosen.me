/*
 * Photos and other files: the shared library. Shared by the app and the server (no browser or
 * Worker types here).
 *
 * An entry is a thing with free props like everything else, but it does not live in the Yjs
 * document: tens of thousands of them would fill the memory of every phone. The server keeps them
 * in tables of their own (src/server/media.ts), devices load what changed since their last visit
 * (src/model/mediaStore.ts). The files are in a store under the entry's id; the name they
 * had is only stored here.
 */

import { MAIN } from './areas/scope'
import type { Booking } from './booking'
import type { Corners, Paper } from './paperFit'
import type { Piece } from './paperJoin'
import type { PhotoColor } from './photoColors'

/** Positions and sizes in percent: x and widths of the picture's width, y and heights of its height; the radius of its width. */
export type Circle = { t: 'circle'; x: number; y: number; r: number } & Moment
export type Rect = { t: 'rect'; x: number; y: number; w: number; h: number } & Moment
/** Where in a video a spot is: seconds, and the number of the picture there (from 0). Without: on the picture that stands for it. */
export type Moment = { at?: number; frame?: number }
export type Shape = Circle | Rect

/** Somebody or something in the picture: a person (circle), an organisation or a place (rectangle), or without a spot. */
export type MediaLink = { id: string; thing: string; shape?: Shape; /** the nickname they go by there; see identities.ts */ as?: string }
/** Like the date props of a thing: what it is, a date of which parts may be missing, how exact. */
export type MediaDate = { id: string; label?: string; value: string; approx?: string }
/** A face found in the picture. `off`: it is none, or nobody one wants to name; never shown again. */
export type Face = Circle & { off?: boolean }
export type Look = { x: number; y: number; r: number; q: number }
/** What a device made of a picture (photoLook.ts). `print`: 384 bits, alike for photos that look alike. `vector`: the same finer, compared with words by the search (photoMeaning.ts). `map`: it shows one. `nobody`: it shows no people, whatever looks like a head. */
export type Seen = { print: string; vector?: string; map?: boolean; nobody?: boolean }
/** A label nobody gave by hand: which one, and who found it (mediaLabels.ts). */
export type AutoLabel = { id: string; by: string }
export type Camera = { make?: string; model?: string; lens?: string; focal?: number; focal35?: number; aperture?: number; exposure?: string; iso?: number; flash?: boolean; /** the number of this very camera */ serial?: string }

export type Turn = 0 | 90 | 180 | 270
/**
 * How the picture is changed for looking at it. The file, its previews and every position kept
 * with it stay as they were; only the devices show them differently (`asShown`, mediaStore.ts).
 */
export type Edits = { /** degrees clockwise */ turn?: Turn }

/** A spot of a picture of a map (percent) and where it is in the world. */
export type SheetPoint = { x: number; y: number; at: [lng: number, lat: number] }
/** A picture of a map lies on the map like this (sheetFit.ts). */
export type Sheet = {
  points: SheetPoint[]
  /** corners of the part of the picture that is the map, in percent, any number of them (rounded by `outlineOf`, sheetFit.ts); missing: all of it */
  area?: [x: number, y: number][]
  /** how the board or the sheet it is on lies in the photo: seen from the side, bent, folded. Known, the picture is made straight and flat before it is laid on the world; older apps don't know it and only go by the points */
  paper?: Paper
  /** a device found it out, nobody changed it */
  auto?: boolean
  /** of a PDF: which page (missing: the first), and its width by its height */
  page?: number
  ratio?: number
}

/** One more original of the same file (copies.ts). `on`: it lies on the disk of this archive. `gone`: it is to be taken away there. */
export type Copy = { id: string; name: string; at: number; by: string; on?: string; gone?: { by: string; at: number } }

export type MediaProps = {
  /** the areas it lies in (src/model/areas); missing: only the first one. Changed with `MediaPatch.areas`, never with the other props */
  areas?: string[]
  edits?: Edits
  title?: string
  /** SHA-256 of the whole file, where `hash` covers only its ends (`wholeSum`). Missing: nobody read it whole yet */
  sum?: string
  /** the same file under other names (copies.ts) */
  copies?: Copy[]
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
  seen?: Seen
  /** which version found it (`LOOK_VERSION`) */
  seenBy?: number
  /** when it was looked at last */
  seenAt?: number
  /** labels given by hand, found by themselves, and taken off by hand; see mediaLabels.ts */
  labels?: string[]
  auto?: AutoLabel[]
  labelsOff?: string[]
  /** what it is made of, at most five, the most frequent first; empty: nothing to be seen */
  colors?: PhotoColor[]
  /** photos that were taken somewhere else, though it looks the same */
  notAt?: string[]
  /** its fingerprint (photoPrint.ts); '-': it has none */
  dhash?: string
  /** a camera took several in one go: the same for all of them (Apple's BurstUUID) */
  burst?: string
  /** said by hand: in one stack with these photos, and never with those (stacks.ts) */
  with?: string[]
  apart?: string[]
  /** photos of its stack whose date is not that of this one */
  notWhen?: string[]
  /** how long a video is, and how big its small version is (0: the file itself is good enough; missing: there is none yet) */
  video?: { seconds: number; stream?: number; /** pictures per second */ fps?: number }
  sheet?: Sheet
  /** which version of the search looked whether it is a map (`SHEET_VERSION`, sheetFind.ts) */
  sheetBy?: number
  /** a map that is not to be seen on the big one */
  sheetOff?: boolean
  /** a photo of a letter, a bill or a receipt: how the paper lies in it, to show only that, flat and clean (paper.ts) */
  paper?: Paper
  /** which version of the search looked for it (`PAPER_VERSION`) */
  paperBy?: number
  /** when it was looked at last */
  paperAt?: number
  /** somebody said that it is none */
  paperOff?: boolean
  /** one of several photos of parts of one sheet of paper: which part it shows, to draw all of it from them (paperJoin.ts) */
  piece?: Piece
  /** which version of the search looked for others like that (`PIECE_VERSION`) */
  pieceBy?: number
  /** somebody said that it stands for itself */
  pieceOff?: boolean
  /** somebody said that it is of one sheet with these, and no device put them together yet */
  pieceWith?: string[]
  /** what was spent, where it is a receipt, a bill or any other proof of it (booking.ts) */
  booking?: Booking
  /** which version of the reading looked for it (`BOOKING_VERSION`, bookingRead.ts) */
  bookingBy?: number
  /** of which sheet: `paperKey` then. Another one is read once more */
  bookingOf?: string
  /** somebody said that there is none */
  bookingOff?: boolean
  /** the file itself says that it is a screenshot (screenshots.ts) */
  shot?: true
  /** loaded from a profile in the web */
  source?: { service: string; user: string }
  /** PDF: how many pages */
  pages?: number
  /** audio: how long, in seconds */
  seconds?: number
  /** audio: how loud it is, a few bars from 0 to 100 (wave.ts) */
  wave?: number[]
  /** recordings and videos: who speaks when and what else is to be heard, as a device found it (voices.ts) */
  heard?: Heard
  /** which version found it (`HEARD_VERSION`); missing: nobody listened yet */
  heardBy?: number
  /** a model wrote down by itself what is said in it (SAID_VERSION in transcribe.ts); it does so only once */
  saidBy?: number
  /** whose voices these are, as somebody said */
  speakers?: Speaker[]
  /** what the columns of a table are (table.ts) */
  table?: TableInfo
  /** who took, filmed or wrote it (people, organisations), not who is on it; missing: nobody said so yet */
  madeBy?: string[]
  /** who probably made it, because they added it; nobody said yes yet (`answerMaker`). Counts for nothing but the question, like all that is learned (makers.ts) */
  maybeBy?: string[]
  /** who did not make it, as somebody said: they are not suggested again */
  notBy?: string[]
  /** what it says is kept in the database, not as a file (writtenText.ts) */
  written?: boolean
  /** the recording or video it is the transcript of */
  transcriptOf?: string
  /** a note that is on nothing (or only linked like any other file) */
  sticky?: boolean
  /** a note: the person, event, connection ... it is on. Its id is that of the note there (src/server/notes.ts) */
  noteOf?: string
  /** the document of a fact: its sentence with whom it names (src/server/facts.ts). Its id is that of the fact */
  fact?: boolean
  /** a note on a file, or on one field or spot of something: this is what on. Called comment everywhere in the code */
  comment?: CommentSpot
  /** the AI that wrote it down for them, by its name; missing: none */
  madeWith?: string
  /** whose name is in it, but who it has nothing to do with */
  notOn?: string[]
  /** what words that were read in it mean, where somebody said so: folded → ids; none: nothing (textFind.ts). In a text that is written they stand in it as `@{ID|words}` */
  means?: Record<string, string[]>
}

/** Tenths of a second. `voices`: of each the pause before it speaks and how long it does, again and again. `noises`: what (soundKinds.ts), from, to. `narrow`: sounds like a telephone. */
export type Heard = { voices: number[][]; noises?: [kind: string, from: number, to: number][]; narrow?: boolean }
/** Whoever speaks at that second is `who`; '': nobody one wants to name. By the second, so that it still fits when somebody listens once more. */
export type Speaker = { at: number; who: string }

/** What a comment is on, and where in it: positions in percent of the picture or page. Only spots, no areas. */
export type CommentSpot = {
  /** a file, or a person, event or whatever else of the address book */
  on: string
  /** of something of the address book: which of its entries (prop) */
  prop?: string
  /** recordings and videos: second */
  start?: number
  x?: number
  y?: number
  /** PDF: which page, from 1 */
  page?: number
  /** texts and cells of tables: the sign that stands in it (writtenText.ts) */
  mark?: string
}

export type ColumnType = 'text' | 'number' | 'date' | 'duration' | 'person' | 'org' | 'place' | 'yesno' | 'link' | 'skip'
export type Column = {
  name: string
  type: ColumnType
  /** "kWh", "€" */
  unit?: string
  /** number: a meter that only goes up; what counts is by how much */
  meter?: boolean
  /** number: written "1.234,5" */
  comma?: boolean
  /** date: which part comes first where that can't be seen from the value */
  order?: 'dmy' | 'mdy'
}
/** How a table is read. The rows themselves are only in the file. */
export type TableInfo = {
  /** the first line has the names */
  header: boolean
  columns: Column[]
  rows: number
  /** the first rows, to show it small */
  sample: string[][]
  /** who or what a name in a person, organisation or place column is, where it was said by hand: "column|name" → id */
  who?: Record<string, string>
}

/** Text that belongs to an entry: what was read in it or said in it. Not in its props: it can be long (mediaText.ts). */
export type TextPart = { text: string; page?: number; /** x, y, width, height in percent */ at?: [number, number, number, number]; /** slanted: see `Line` (ocr.ts) */ tilt?: [number, number, number]; start?: number; end?: number; speaker?: string; /** when each word of it is said, after `start`, in hundredths of a second (spoken.ts) */ words?: number[] }
export type MediaText = { /** who or what read it, with its version; '' when it is written by hand */ by: string; parts: TextPart[] }
/** As the server sends it. `state`: the whole text as Yjs update, `update`: only a change of it (both base64). */
export type MediaTextRow = { media: string; seq: number; by: string; parts?: TextPart[]; state?: string; update?: string; /** too long to send around: ask for it */ more?: boolean }

/** ok: 64, 400 and 1600 px exist. self: the file is small enough to be its own preview. client: not made yet, a device that can read the file does it. none: no picture. */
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
  /** the file has arrived on the server, or lies in an archive (`away`) */
  ready: boolean
  /** the archives that said they have the original whole, by the id of the server (src/server/homes.ts) */
  homes?: string[]
  /** the original is not in the cloud, only in an archive */
  away?: true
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

/** Its original was in an archive only and is not found there any more: whoever has the same file brings it back. */
export const isLost = (m: Media) => m.ready && !!m.away && !m.homes?.length && !m.props.written

const SUM = /^[0-9a-f]{64}$/
/** The checksum of the whole file. That of very big ones is not their `hash`: older versions know them only by size, beginning and end. */
export const wholeSum = (m: { hash: string; props?: MediaProps }) => [m.hash, m.props?.sum].find((s) => s && SUM.test(s))
/** The same `hash`, and still not the same file: they differ in the middle. */
export const differsInside = (a: { hash: string; props?: MediaProps }, b: { hash: string; props?: MediaProps }) => !!wholeSum(a) && !!wholeSum(b) && wholeSum(a) !== wholeSum(b)

/** What a device sends to change an entry. A prop set to null is removed. */
export type MediaPatch = {
  by: string
  props?: { [K in keyof MediaProps]?: MediaProps[K] | null }
  links?: (MediaLink | { id: string; gone: true })[]
  deleted?: boolean
  /** another file name: only when the original of that name goes and others stay (copies.ts) */
  name?: string
  /** into further areas, or out of some; it always stays in one */
  areas?: { add?: string[]; out?: string[] }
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
  /** a text written in the app: there is no file, only this */
  text?: string
}
export type ExifTag = [group: string, name: string, value: string]

export type PreviewSize = 64 | 400 | 1600
export const PREVIEW_SIZES: PreviewSize[] = [64, 400, 1600]
/** So many of a size are given in one answer: about 100 KB, or half a megabyte. */
export const AT_ONCE_OF = { 64: 100, 400: 20, 1600: 0 } satisfies Record<PreviewSize, number>
/** deleted entries stay this long, then their files go too */
export const TRASH_DAYS = 30
/** files above this are sent in parts (each at least 5 MiB, all but the last the same size) */
export const PART_BYTES = 16 * 1024 * 1024

const RAW = /\.(dng|cr2|cr3|crw|nef|nrw|arw|srf|sr2|raf|orf|rw2|pef|srw|3fr|iiq|x3f|rwl|gpr)$/i
const HEIC = /\.(heic|heif)$/i
const VIDEO = /\.(mov|mp4|m4v|webm|mkv|3gp)$/i
export type MediaKind = 'image' | 'raw' | 'video' | 'audio' | 'file'
export function mediaKind({ name, mime }: { name: string; mime: string }): MediaKind {
  if (RAW.test(name) || /^image\/x-/.test(mime)) return 'raw'
  if (mime.startsWith('image/') || HEIC.test(name)) return 'image'
  if (mime.startsWith('video/') || (VIDEO.test(name) && !mime.startsWith('audio/'))) return 'video'
  if (mime.startsWith('audio/')) return 'audio'
  return 'file'
}
export const isHeic = ({ name, mime }: { name: string; mime: string }) => /^image\/hei[cf]/.test(mime) || HEIC.test(name)
export const isSvg = ({ name, mime }: { name: string; mime: string }) => mime === 'image/svg+xml' || /\.svg$/i.test(name)
export const isPdf = ({ name, mime }: { name: string; mime: string }) => mime === 'application/pdf' || /\.pdf$/i.test(name)
/** Several files in one. */
export const isPacked = ({ name, mime }: { name: string; mime: string }) => /\.(zip|rar|7z|tar|gz|tgz|bz2|xz)$/i.test(name) || /^application\/(x-)?(zip|zip-compressed|7z-compressed|rar-compressed|vnd\.rar|gzip|tar)$/.test(mime)
const TABLE = /\.(csv|tsv|tab|xlsx)$/i, TABLE_MIME = /^text\/(csv|tab-separated-values)|spreadsheetml/
const TEXT = /\.(md|markdown|txt)$/i
/** Written for programs: data, settings, logs, code. */
const CODE = /\.(json|json5|jsonc|jsonl|ndjson|geojson|topojson|webmanifest|har|ipynb|ya?ml|toml|ini|cfg|conf|config|env|properties|plist|log|xml|xsd|xslt?|rss|atom|gpx|kml|tcx|html?|xhtml|css|scss|less|m?js|cjs|jsx|tsx|vue|svelte|py|rb|php|java|kt|swift|[ch]|cpp|hpp|cs|go|rs|sh|bash|zsh|fish|bat|cmd|ps1|sql|graphql|proto|lua|diff|patch|srt|vtt|tex|bib|ics|vcf)$/i
const CODE_MIME = /^text\/(?!plain|markdown|(x-)?rtf|csv|tab-separated-values)|^application\/((.+\+)?(json|xml|yaml)|x-yaml|toml|javascript|x-javascript|x-sh|sql)\b/
/** In the order they stand in. */
export const DOC_KINDS = ['image', 'video', 'pdf', 'table', 'text', 'audio', 'file'] as const
export type DocKind = (typeof DOC_KINDS)[number]
/** Notes are documents too, but look like a yellow sheet and stand apart from the other files. */
export const isNote = (m: { props: MediaProps }) => !!(m.props.comment || m.props.noteOf || m.props.sticky)
/** Plain text that is no prose: shown letter by letter as it stands in the file, all letters of the same width. */
export const isCode = (m: { name: string; mime: string }) => mediaKind(m) === 'file' && !isPdf(m) && !TABLE.test(m.name) && !TEXT.test(m.name) && (CODE.test(m.name) || (!TABLE_MIME.test(m.mime) && CODE_MIME.test(m.mime)))
export function docKind(m: { name: string; mime: string }): DocKind {
  const kind = mediaKind(m)
  if (kind === 'audio' || kind === 'video') return kind
  if (kind !== 'file') return 'image'
  if (isPdf(m)) return 'pdf'
  if (isCode(m)) return 'text'
  if (TABLE.test(m.name) || TABLE_MIME.test(m.mime)) return 'table'
  if (TEXT.test(m.name) || /^text\/(plain|markdown)/.test(m.mime)) return 'text'
  return 'file'
}
/** Everything but pictures and films, which have a view of their own (all of it stands under „Dateien“). Only what kind of file it is decides; all are stored alike. */
export const isDocument = (m: Pick<Media, 'name' | 'mime'>) => !hasPicture(m)
export const isPicture = (m: Pick<Media, 'name' | 'mime'>) => ['image', 'raw'].includes(mediaKind(m))
export const isVideo = (m: Pick<Media, 'name' | 'mime'>) => mediaKind(m) === 'video'
/** Shown by a picture: photos, and videos by one out of them. */
export const hasPicture = (m: Pick<Media, 'name' | 'mime'>) => isPicture(m) || isVideo(m)
/** A small picture of it can be made: photos, videos, and the first page of a PDF. */
export const hasPreview = (m: Pick<Media, 'name' | 'mime'>) => hasPicture(m) || isPdf(m)

const round = (n: number) => Math.round(n * 100) / 100
/** Stored with two decimals: finer than a pixel of any picture. */
export const roundShape = <T extends Shape>(s: T): T => roundNumbers(s)
function roundNumbers<T extends object>(s: T): T {
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, typeof v === 'number' ? round(v) : v])) as T
}

// ---------------------------------------------------------------- turned pictures

/** Degrees clockwise the picture is turned by. */
export const turnOf = (m: { props: MediaProps }): Turn => m.props.edits?.turn ?? 0
export const turnBy = (turn: number) => ((((Math.round(turn / 90) * 90) % 360) + 360) % 360) as Turn

/** Where a spot of a picture of w × h px is once that is turned clockwise. */
export function turnSpot<T extends { x: number; y: number; r: number } | Rect>(s: T, turn: Turn, w = 1, h = 1): T {
  for (let left = turn; left > 0; left -= 90) {
    // the radius is measured by the width, which is the height now
    s = 'r' in s ? { ...s, x: 100 - s.y, y: s.x, r: (s.r * w) / h } : { ...s, x: 100 - s.y - s.h, y: s.x, w: s.h, h: s.w }
    ;[w, h] = [h, w]
  }
  return s
}

/** The same for the spots and corners of a map. */
function turnSheet(s: Sheet, turn: Turn): Sheet {
  const at = (x: number, y: number) => turnSpot({ x, y, r: 0 }, turn)
  return { ...s, points: s.points.map((p) => ({ ...p, ...roundNumbers({ x: at(p.x, p.y).x, y: at(p.x, p.y).y }) })), ...(s.area && { area: s.area.map(([x, y]): [number, number] => [round(at(x, y).x), round(at(x, y).y)]) }), ...(s.paper && { paper: turnCorners(s.paper, turn) }) }
}

/** And for a sheet of paper: its bend belongs to the sheet and not to the picture. */
function turnCorners<T extends Pick<Paper, 'corners'>>(p: T, turn: Turn): T {
  return { ...p, corners: p.corners.map(([x, y]) => ((s) => [round(s.x), round(s.y)])(turnSpot({ x, y, r: 0 }, turn))) as Corners }
}

/** An entry as people see it: its size and every position in the turned picture. */
export function asShown(m: Media): Media {
  const turn = turnOf(m), { w, h } = m, { faces, looks, sheet, paper, piece } = m.props
  if (!turn) return m
  return {
    ...m,
    ...(turn === 180 || !w || !h ? {} : { w: h, h: w }),
    props: { ...m.props, ...(faces && { faces: faces.map((f) => turnSpot(f, turn, w, h)) }), ...(looks && { looks: looks.map((l) => turnSpot(l, turn, w, h)) }), ...(sheet && { sheet: turnSheet(sheet, turn) }), ...(paper && { paper: turnCorners(paper, turn) }), ...(piece && { piece: turnCorners(piece, turn) }) },
    links: m.links.map((l) => (l.shape ? { ...l, shape: turnSpot(l.shape, turn, w, h) } : l)),
  }
}

/** The way back: a change with positions in the picture as it is shown, for the entry as it is stored. */
export function asStored(p: MediaPatch, m: Media): MediaPatch {
  const turn = turnOf(m), { faces, looks, sheet, paper, piece } = p.props ?? {}
  if (!turn) return p
  const [w, h] = turn === 180 ? [m.w, m.h] : [m.h, m.w]
  const back = <T extends { x: number; y: number; r: number } | Rect>(s: T) => roundNumbers(turnSpot(s, turnBy(-turn), w, h))
  return {
    ...p,
    ...(p.props && { props: { ...p.props, ...(faces && { faces: faces.map(back) }), ...(looks && { looks: looks.map(back) }), ...(sheet && { sheet: turnSheet(sheet, turnBy(-turn)) }), ...(paper && { paper: turnCorners(paper, turnBy(-turn)) }), ...(piece && { piece: turnCorners(piece, turnBy(-turn)) }) } }),
    ...(p.links && { links: p.links.map((l) => ('shape' in l && l.shape ? { ...l, shape: back(l.shape) } : l)) }),
  }
}

/** Turns a picture on by so many degrees. What was found in it is looked for once more: more can be seen in it upright (text: `textBy` in photoLook.ts). */
export function turnPatch(m: Media, by: string, degrees: number): MediaPatch {
  const { turn: _, ...rest } = m.props.edits ?? {}, turn = turnBy(turnOf(m) + degrees)
  const edits: Edits = { ...rest, ...(turn && { turn }) }
  return { by, props: { edits: Object.keys(edits).length ? edits : null, facesBy: null, looksBy: null, seenBy: null, dhash: null } }
}

/** Who is asked about: probably made it, and nobody said so or named somebody else yet. */
export const askedMakers = (m: { props: MediaProps }) => (m.props.madeBy?.length ? [] : (m.props.maybeBy ?? []))
/** Yes: they made it. No: it is not known who did, only that it was not them. `who`: who was suggested. */
export const answerMaker = (m: { props: MediaProps }, by: string, yes: boolean, who = askedMakers(m)): MediaPatch => ({ by, props: yes ? { madeBy: who, maybeBy: null } : { notBy: [...new Set([...(m.props.notBy ?? []), ...who])], maybeBy: null } })
/** They did not make it, whether somebody was suggested or they were named. */
export const notMaker = (m: { props: MediaProps }, by: string, who: string[]): MediaPatch => {
  const { madeBy = [], maybeBy = [] } = m.props, less = (list: string[]) => list.filter((x) => !who.includes(x))
  return { by, props: { ...(madeBy.some((x) => who.includes(x)) ? { madeBy: less(madeBy) } : {}), ...(maybeBy.length ? { maybeBy: less(maybeBy) } : {}), notBy: [...new Set([...(m.props.notBy ?? []), ...who])] } }
}

/** A patch applied to an entry (on the device right away, on the server for good). */
/** Found by a device on its own: nobody changed anything. */
export const onlyFound = (p: MediaPatch) => !p.links?.length && p.deleted === undefined && !p.name && !p.areas && Object.keys(p.props ?? {}).every((k) => (k === 'sheet' && p.props!.sheet?.auto) || (k === 'paper' && (!p.props!.paper || !!p.props!.paper.auto) && !!p.props!.paperBy) || (k === 'piece' && (!p.props!.piece || !!p.props!.piece.auto) && !!p.props!.pieceBy) || (k === 'booking' && (!p.props!.booking || !!p.props!.booking.auto) && !!p.props!.bookingBy) || (k === 'copies' && !p.by) || ['sheetBy', 'paperBy', 'paperAt', 'pieceBy', 'bookingBy', 'bookingOf', 'faces', 'facesBy', 'facesAt', 'looks', 'looksBy', 'pages', 'seconds', 'seenBy', 'seenAt', 'seen', 'auto', 'colors', 'video', 'wave', 'heard', 'heardBy', 'saidBy', 'dhash', 'burst', 'sum'].includes(k))

export function applyPatch(m: Media, p: MediaPatch, now: number): Media {
  const props = { ...m.props } as Record<string, unknown>
  for (const [k, v] of Object.entries(p.props ?? {})) {
    if (k === 'areas') continue
    if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length && !['faces', 'colors'].includes(k))) delete props[k]
    else props[k] = v
  }
  // somebody said who made it, or took them off: nothing left to ask
  if (p.props && 'madeBy' in p.props) {
    delete props.maybeBy
    // whoever was taken off is not suggested again, whoever is named now can be
    const made = p.props.madeBy ?? [], not = new Set([...((props.notBy as string[] | undefined) ?? []), ...(m.props.madeBy ?? [])].filter((x) => !made.includes(x)))
    if (not.size) props.notBy = [...not]
    else delete props.notBy
  }
  let links = m.links
  for (const l of p.links ?? []) {
    if ('gone' in l) links = links.filter((x) => x.id !== l.id)
    else links = links.some((x) => x.id === l.id) ? links.map((x) => (x.id === l.id ? l : x)) : [...links, l]
  }
  const next: Media = { ...m, props: props as MediaProps, links, ...(onlyFound(p) ? {} : { updatedAt: now, updatedBy: p.by }) }
  if (p.name) next.name = p.name
  if (p.areas) {
    const out = new Set(p.areas.out ?? []), now = [...new Set([...areasOfFile(m), ...(p.areas.add ?? [])])].filter((a) => !out.has(a))
    // what is in no area nobody would find again
    if (now.length) next.props = { ...next.props, areas: now }
  }
  if (p.deleted === true) next.deletedAt = m.deletedAt ?? now
  if (p.deleted === false) delete next.deletedAt
  return next
}

/** The areas a photo or file lies in. What was there before there were areas lies in the first one. */
export const areasOfFile = (m: { props?: Pick<MediaProps, 'areas'> }): string[] => (m.props?.areas?.length ? m.props.areas : [MAIN])

/** When it was taken: the first date with that name, else the first one. */
export const takenAt = (m: Media) => (m.props.dates?.find((d) => d.label === TAKEN) ?? m.props.dates?.[0])?.value ?? ''
export const TAKEN = 'Aufgenommen'
/** Order of the library: when taken, else when added. */
export function sortTime(m: Media): number {
  const p = /^(\d{4})(?:-(\d\d))?(?:-(\d\d))?(?:T(\d\d):?(\d\d)?(?::(\d\d))?)?/.exec(takenAt(m))
  if (!p) return m.createdAt
  return new Date(Number(p[1]), Number(p[2] ?? 1) - 1, Number(p[3] ?? 1), Number(p[4] ?? 0), Number(p[5] ?? 0), Number(p[6] ?? 0)).getTime()
}

/** Only where it is, without what else is known about it. */
export const circleOf = ({ x, y, r, at, frame }: Circle): Circle => ({ t: 'circle', x, y, r, ...(at === undefined ? {} : { at }), ...(frame === undefined ? {} : { frame }) })
/** On the same picture of a video (always, in a photo). */
export const sameMoment = (a: Moment | undefined, b: Moment | undefined) => (a?.at === undefined || b?.at === undefined ? a?.at === b?.at : Math.abs(a.at - b.at) < 0.011)
/** Whether two circles mean the same head (in a picture of that shape). */
export function sameSpot(a: Circle, b: Circle, m: Pick<Media, 'w' | 'h'>) {
  if (!sameMoment(a, b)) return false
  const flat = (m.h ?? 1) / (m.w ?? 1)
  return Math.hypot(a.x - b.x, (a.y - b.y) * flat) < Math.max(a.r, b.r) * 0.8
}
/** Every head and other spot known in a picture. */
export const spotsOf = (m: Media): Shape[] => [...m.links.flatMap((l) => l.shape ?? []), ...(m.props.faces ?? []).filter((f) => !f.off).map(circleOf)]

/** The square around one person, close enough that nobody next to them is in it. */
export function cropAlone(s: Shape, others: Shape[], w: number, h: number) {
  if (s.t !== 'circle') return cropSquare(s, w, h)
  const own = (s.r / 100) * w
  let half = own * 1.3
  for (const o of others) {
    if (o.t !== 'circle' || !sameMoment(o, s)) continue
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

/** Faces nobody is connected with yet. */
export const openFaces = (m: Media) =>
  (m.props.faces ?? []).map((face, i) => ({ face, i })).filter(({ face }) => !face.off && !m.links.some((l) => l.shape?.t === 'circle' && sameSpot(l.shape, face, m)))
