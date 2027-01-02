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
import type { XY } from './sheetFit'

/*
 * Photos of letters, bills and receipts: finds the sheet of paper in them by itself (paperFind.ts) and
 * gives the picture of it alone, flat, without creases and shadows (`paperSrc`). Only how the sheet lies
 * in the photo is kept with it (`props.paper`); its picture is made where it is looked at, and stays there.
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

/** Nobody looked yet whether it shows a sheet of paper. Its text has to be read first, and on a computer what is on it. */
export const paperOpen = (m: Media) =>
  isPicture(m) && !isSvg(m) && !m.props.paperOff && (!m.props.paper || !!m.props.paper.auto) && (m.props.paperBy ?? 0) < PAPER_VERSION && !!hasText(m.id) && !(strong() && lookOpen(m)) && maybe(m)
function maybe(m: Media) {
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

const worker = askWorker<PaperJob, PaperAnswer>(() => new Worker(new URL('./paper.worker.ts', import.meta.url), { type: 'module' }))
/** One after the other: each needs a lot of memory. */
const line = lineOf(1)

const small = async (m: Media) => {
  const blob = await mediaBlob(m, 1600)
  return blob && drawable(blob, m.name)
}

/** Looks for a sheet of paper in a photo and keeps how it lies there. False: that can't be told now. */
export async function placePaper(m: Media, by: string): Promise<boolean> {
  try {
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
      props: { paperBy: PAPER_VERSION, ...(good ? { paper: found.paper, ...(isPaper(now) ? {} : { auto: foundLabels(now, [isReceipt(lettersOn(now)) ? { key: 'receipt', by: MODELS.text } : { key: 'document', by: MODELS.paper }]) }) } : now.props.paper ? { paper: null } : {}) },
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

const keyOf = (m: Media, p: Paper) => {
  let n = 5381
  for (const c of JSON.stringify([DRAWN, turnOf(m), p.corners, p.bend, p.ratio])) n = ((n * 33) ^ c.charCodeAt(0)) >>> 0
  return `paper/${m.id}/${n.toString(36)}`
}
/** A phone has only so much memory. */
const size = () => (strong() ? { longest: 4000, most: 6e6 } : { longest: 3000, most: 3.5e6 })

/** The picture of only the sheet of paper, if it was shown before. */
export const cachedPaper = (m: Media) => (m.props.paper ? cachedPicture(keyOf(m, m.props.paper)) : undefined)
/** The picture of only the sheet of paper in a photo, flat and clean: kept on this device, else made now. null: there is none, or not now. */
export async function paperSrc(m: Media): Promise<string | null> {
  const paper = m.props.paper
  if (!paper) return null
  return pictureMade(keyOf(m, paper), () =>
    line.add(m.id, async () => {
      const { longest, most } = size(), picture = await wholePicture(m, longest)
      return picture ? ((await worker.ask({ want: 'draw', picture, paper, most, file: true }, [picture])).file ?? null) : null
    }),
  )
}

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
      ? { paper, paperBy: PAPER_VERSION, paperOff: null, ...(now.props.bookingBy && (!now.props.booking || now.props.booking.auto) ? { /* read once more, from this sheet */ bookingBy: null } : {}), ...(isPaper(now) ? {} : { auto: [...auto, { id: labelId('document'), by: MODELS.paper }] }) }
      : { paper: null, paperBy: PAPER_VERSION, paperOff: true, ...(auto.some((a) => a.by === MODELS.paper) ? { auto: auto.filter((a) => a.by !== MODELS.paper) } : {}) },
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
