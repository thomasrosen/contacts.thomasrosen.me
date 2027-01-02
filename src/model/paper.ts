import { askWorker } from './askWorker'
import { strong } from './mediaMend'
import { foundLabels, isReceipt, labelId, labelIds, MODELS } from './mediaLabels'
import { cachedPicture, mediaBlob, pictureMade, wholePicture } from './mediaPictures'
import { drawable, redrawn } from './mediaFile'
import { mediaOf, patchMedia } from './mediaStore'
import { isPicture, isSvg, turnOf, type Media, type TextPart } from './media'
import { hasText } from './mediaText'
import { lineOf } from './onScreen'
import type { PaperAnswer, PaperJob } from './paper.worker'
import { ROUGH, SURE_PAPER, type FoundPaper, type Reading } from './paperFind'
import { onPaper, slantOf, type Corners, type Paper } from './paperFit'
import { lettersOn, linesOn, lookOpen, looksLikeMap } from './photoLook'
import { isShot } from './screenshots'
import { turnPiece, type Piece } from './paperJoin'
import type { XY } from './sheetFit'

/*
 * Photos of letters, bills and receipts: finds the sheet of paper in them by itself (paperFind.ts) and
 * gives the picture of it alone, flat, without creases and shadows (`paperSrc`). Only how the sheet lies
 * in the photo is kept with it (`props.paper`); its picture is made where it is looked at, and stays there.
 * A sheet in several photos is drawn from all of them (`wholeOf`); what finds those is paperTogether.ts.
 */

/** Counts up when photos should be looked at once more; those somebody changed by hand stay. */
export const PAPER_VERSION = 1
/** Counts up when the picture of the sheet is drawn differently. */
const DRAWN = 1

// ---------------------------------------------------------------- which photos

/** So many letters have to be on the sheet; a receipt says by its words that it is one. */
const LETTERS = 40, RECEIPT = 15
/** How sure the corners have to be. Of 60 photos of receipts and letters 58 are above, of walls and windows hardly one. */
const SURE = 0.45
/** So much of the photo has to be paper, and so much of what is written has to stand on it. */
const SHARE = 0.08, ON_IT = 0.6
/** A board has right angles. */
const SLANT = 0.25
/** The corners of a board have to be this sure, or its sides this clear; more so when it fills the photo (`ALL`): a screenshot or a scan is none. */
const CLEAR = 0.55, CLEARER = 0.9, ALL = 0.8
export const isBoard = ({ sure, share, clear = 0, paper }: FoundPaper, ratio: number) => share > SHARE && share < 0.95 && slantOf(paper.corners, ratio, 1) < SLANT && (sure > SURE_PAPER || clear > (share < ALL ? CLEAR : CLEARER))
const letters = (text: string) => text.match(/[\p{L}\p{N}]/gu)?.length ?? 0
const PAPERS = (['document', 'receipt'] as const).map(labelId)
const isPaper = (m: Media) => PAPERS.some((id) => labelIds(m).has(id))

/** One that was looked at, unless somebody said that there is no sheet on it: for looking at all once more. */
export const wasPaper = (m: Media) => !!m.props.paperBy && !m.props.paperOff && isPicture(m)
/** Nobody looked yet whether it shows a sheet of paper. Its text has to be read first, and on a computer what is on it. */
export const paperOpen = (m: Media) =>
  isPicture(m) && !isSvg(m) && !m.props.paperOff && (!m.props.paper || !!m.props.paper.auto) && (m.props.paperBy ?? 0) < PAPER_VERSION && !!hasText(m.id) && !(strong() && lookOpen(m)) && maybe(m)
/** What is written in it may stand on a sheet of paper. */
export function maybe(m: Media) {
  const text = lettersOn(m)
  if (isPaper(m) || isReceipt(text)) return letters(text) >= RECEIPT
  // a sign or a poster outside is none
  return letters(text) >= LETTERS && !m.props.sheet && !looksLikeMap(m) && !isShot(m) && !['outside', 'screenshot', 'poster'].some((k) => labelIds(m).has(labelId(k)))
}

/** A line of text, in percent of the picture: from its middle to its end, the way it is read. */
function reading({ text, at, tilt }: Pick<TextPart, 'text' | 'at' | 'tilt'>, ratio: number): Reading {
  const [x, y, w, h] = at!, [degrees, long] = tilt ?? [0, w], a = (degrees * Math.PI) / 180, mid: [number, number] = [x + w / 2, y + h / 2]
  return { at: mid, to: [mid[0] + (Math.cos(a) * long) / 2, mid[1] + ((Math.sin(a) * long) / 2) * ratio], long: letters(text) }
}
const linesIn = (m: Media) => linesOn(m).filter((l) => l.at).map((l) => reading(l, m.w && m.h ? m.w / m.h : 1))

// ---------------------------------------------------------------- finding it

/** Everything that is found or drawn goes through this one. */
export const worker = askWorker<PaperJob, PaperAnswer>(() => new Worker(new URL('./paper.worker.ts', import.meta.url), { type: 'module' }))
/** One after the other: each needs a lot of memory. */
export const line = lineOf(1)

export const small = async (m: Media) => {
  const blob = await mediaBlob(m, 1600)
  return blob && drawable(blob, m.name)
}

/** Looks for a sheet of paper in a photo and keeps how it lies there. What somebody cut out by hand stays. False: that can't be told now. */
export async function placePaper(m: Media, by: string): Promise<boolean> {
  try {
    if (m.props.paper && !m.props.paper.auto) return patchMedia(m.id, { by, props: { paperBy: PAPER_VERSION, paperAt: Date.now(), pieceBy: null } }), true
    const picture = await small(m)
    if (!picture) return false
    const lines = linesIn(m), { found } = await line.add(m.id, () => worker.ask({ want: 'find', picture, lines }, [picture]))
    const now = mediaOf(m.id) ?? m
    // turned in the meantime: these are not the places any more
    if (turnOf(now) !== turnOf(m)) return false
    // somebody was faster
    if (now.props.paperOff || (now.props.paper && !now.props.paper.auto)) return true
    const all = lines.reduce((sum, l) => sum + l.long, 0), flat = found && onPaper(found.paper)
    const on = flat ? lines.filter((l) => flat(l.at).every((v) => v > -0.02 && v < 1.02)).reduce((sum, l) => sum + l.long, 0) : 0
    const least = isPaper(now) || isReceipt(lettersOn(now)) ? RECEIPT : LETTERS
    const good = found && found.sure >= SURE && found.share >= SHARE && on >= least && on >= all * ON_IT
    patchMedia(m.id, {
      by,
      props: { paperBy: PAPER_VERSION, paperAt: Date.now(), pieceBy: null, ...(good ? { paper: found.paper, ...(isPaper(now) ? {} : { auto: foundLabels(now, [isReceipt(lettersOn(now)) ? { key: 'receipt', by: MODELS.text } : { key: 'document', by: MODELS.paper }]) }) } : now.props.paper ? { paper: null } : {}) },
    })
    // ready before somebody opens it
    if (good && strong()) void paperSrc(mediaOf(m.id) ?? now)
    return true
  } catch (err) {
    console.error('paper', err)
    return false
  }
}

// ---------------------------------------------------------------- its picture

const keyOf = (id: string, what: unknown[]) => {
  let n = 5381
  for (const c of JSON.stringify([DRAWN, ...what])) n = ((n * 33) ^ c.charCodeAt(0)) >>> 0
  return `paper/${id}/${n.toString(36)}`
}
const keyAlone = (m: Media, p: Paper) => keyOf(m.id, [turnOf(m), p.corners, p.bend, p.ratio])
const keyWhole = ({ parts }: Whole) => keyOf(parts[0].m.id, parts.map(({ m, piece: p }) => [m.id, turnOf(m), p.corners, p.bend, p.box, p.ratio]))
/** A phone has only so much memory. */
const size = () => (strong() ? { longest: 4000, most: 6e6, whole: 12e6 } : { longest: 3000, most: 3.5e6, whole: 5e6 })

/** A sheet of paper that several photos show parts of. */
export type Whole = { ratio: number; parts: { m: Media; piece: Piece }[] }
/** All photos of the sheet this one shows a part of; undefined: it is all in this one, or the others are gone. */
export function wholeOf(m: Media): Whole | undefined {
  const own = m.props.piece
  if (!own || m.deletedAt) return undefined
  const all = own.all.join(), parts = own.all.flatMap((id) => { const x = id === m.id ? m : mediaOf(id), piece = x?.props.piece; return x && !x.deletedAt && piece?.all.join() === all ? [{ m: x, piece }] : [] })
  return parts.length > 1 ? { ratio: own.ratio, parts } : undefined
}
/** Of several photos of one sheet the one that stands for it (the first that came), else the photo itself. */
export const leadOf = (m: Media): Media => wholeOf(m)?.parts[0].m ?? m
/** Changes whenever the sheet on a photo would be drawn differently; undefined: there is none. */
export const paperKey = (m: Media) => { const whole = wholeOf(m); return whole ? keyWhole(whole) : m.props.paper && keyAlone(m, m.props.paper) }
/** Turned clockwise by so many quarters. */
export const turnWhole = ({ parts }: Whole, quarters: number): Whole => {
  const next = parts.map(({ m, piece }) => { const turned = turnPiece(piece, quarters); return { m: { ...m, props: { ...m.props, piece: turned } }, piece: turned } })
  return { ratio: next[0].piece.ratio, parts: next }
}

/** What is shown of a photo: only the sheet of paper on it, or the whole one it shows a part of. */
export type Shown = { src: string; ratio: number; paper?: Paper; whole?: Whole }
/** The same if it was shown before. */
export function cachedPaper(m: Media): Shown | undefined {
  const whole = wholeOf(m), { paper } = m.props, all = whole && cachedPicture(keyWhole(whole))
  if (whole) return all ? { src: all, ratio: whole.ratio, whole } : undefined
  const src = paper && cachedPicture(keyAlone(m, paper))
  return src ? { src, ratio: paper.ratio, paper } : undefined
}
/** The picture of only the sheet of paper in a photo, flat and clean: kept on this device, else made now. null: there is none, or not now. */
export async function paperShown(m: Media): Promise<Shown | null> {
  const whole = wholeOf(m), all = whole && (await wholeSrc(whole).catch((err) => (console.error('paper', err), null)))
  if (whole && all) return { src: all, ratio: whole.ratio, whole }
  // one of the others can't be had now: then at least what is on this one
  const { paper } = m.props, src = paper && (await aloneSrc(m, paper))
  return src ? { src, ratio: paper.ratio, paper } : null
}
export const paperSrc = (m: Media) => paperShown(m).then((s) => s?.src ?? null)

const aloneSrc = (m: Media, paper: Paper) =>
  pictureMade(keyAlone(m, paper), () =>
    line.add(m.id, async () => {
      const { longest, most } = size(), picture = await wholePicture(m, longest)
      return picture ? ((await worker.ask({ want: 'draw', picture, paper, most, file: true }, [picture])).file ?? null) : null
    }),
  )
/** One photo after the other, so never more than one of them is in memory. */
export const wholeSrc = (whole: Whole) =>
  pictureMade(keyWhole(whole), () =>
    line.add(whole.parts[0].m.id, async () => {
      const { longest, whole: most } = size(), { ratio, parts } = whole, sizes = parts.map(({ m, piece: { corners, bend, box } }) => {
        const k = Math.min(1, longest / Math.max(m.w ?? longest, m.h ?? longest))
        return { corners, bend, box, w: (m.w ?? longest) * k, h: (m.h ?? longest) * k }
      })
      const draw = async (clean: boolean): Promise<Blob | null | undefined> => {
        const { order = [] } = await worker.ask({ want: 'begin', parts: sizes, ratio, line: parts[0].piece.line, most, clean })
        for (const i of order) {
          const picture = await wholePicture(parts[i].m, longest)
          if (!picture) return null
          if ((await worker.ask({ want: 'part', i, picture }, [picture])).plain) return undefined
        }
        return (await worker.ask({ want: 'whole' })).file ?? null
      }
      const white = await draw(true)
      return (white === undefined ? await draw(false) : white) ?? null
    }),
  )

/** The same as a file to give away: as JPEG, which everything can read. */
export async function paperFile(m: Media): Promise<File | null> {
  const src = await paperSrc(m), blob = src && (await redrawn(await (await fetch(src)).blob(), ''))
  return blob ? new File([blob], `${m.name.replace(/\.[^.]+$/, '')}.jpg`, { type: 'image/jpeg' }) : null
}

// ---------------------------------------------------------------- by hand

/** How the sheet lies there, as somebody says; null: there is none, and it is not looked for again. */
export function setPaper(m: Media, user: string, paper: Paper | null) {
  const now = mediaOf(m.id) ?? m, { auto = [] } = now.props
  patchMedia(m.id, {
    by: user,
    props: paper
      ? { paper, paperBy: PAPER_VERSION, paperOff: null, pieceBy: null, ...(isPaper(now) ? {} : { auto: [...auto, { id: labelId('document'), by: MODELS.paper }] }) }
      : { paper: null, paperBy: PAPER_VERSION, paperOff: true, piece: null, pieceOff: true, ...(auto.some((a) => a.by === MODELS.paper) ? { auto: auto.filter((a) => a.by !== MODELS.paper) } : {}) },
  })
}

export type FoundMap = { paper: Paper; area: XY[] }
/** For changing by hand: the photo stays with a worker of its own, so that every look at the sheet is quick. */
export async function paperBench(m: Media) {
  const picture = await small(m)
  if (!picture) return null
  const own = askWorker<PaperJob, PaperAnswer>(() => new Worker(new URL('./paper.worker.ts', import.meta.url), { type: 'module' }), Infinity)
  const ratio = picture.width / picture.height, lines = linesIn(m)
  let first: ImageBitmap | undefined = picture
  const give = () => {
    const picture = first
    first = undefined
    return picture ? ([{ picture }, [picture]] as const) : ([{}, []] as const)
  }
  return {
    ratio,
    /** `near`: corners somebody put there. */
    find: async (near?: Corners): Promise<Paper | undefined> => {
      const [p, t] = give()
      return (await own.ask({ want: 'find', lines, near, ...p }, [...t])).found?.paper
    },
    /** The same for a map, which may be on a board or a sheet of paper: how that lies in the photo, and which part of it is the map (percent). `near`: somebody put its corners about there. */
    findMap: async (near?: Corners): Promise<FoundMap | undefined> => {
      const look = async (near?: Corners) => {
        const [p, t] = give(), { found } = await own.ask({ want: 'find', lines, near, board: true, ...p }, [...t])
        if (!found || !isBoard(found, ratio)) return undefined
        const { auto: _, ...paper } = found.paper
        return paper
      }
      const paper = await look(), part = paper && (await own.ask({ want: 'map', paper })).area
      if (!near) return paper && { paper, area: part ?? paper.corners }
      // the board itself or the map on it, whichever is meant
      const off = (area: XY[]) => Math.max(...near.map(([x, y], i) => Math.hypot((x - area[i][0]) * ratio, y - area[i][1]))) / Math.hypot(100 * ratio, 100)
      const best = paper && [part ?? paper.corners, paper.corners].sort((a, b) => off(a) - off(b))[0]
      if (paper && best && off(best) < ROUGH) return { paper, area: best }
      const other = await look(near)
      return other && { paper: other, area: other.corners }
    },
    draw: async (paper: Paper, most: number): Promise<ImageBitmap | undefined> => {
      const [p, t] = give()
      return (await own.ask({ want: 'draw', paper, most, ...p }, [...t])).drawn
    },
    stop: () => {
      first?.close()
      own.stop()
    },
  }
}
export type PaperBench = NonNullable<Awaited<ReturnType<typeof paperBench>>>
