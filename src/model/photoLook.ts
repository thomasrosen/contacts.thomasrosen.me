import type * as Y from 'yjs'
import { drawable } from './mediaFile'
import { guideKind } from './guide'
import { docKind, isPdf, isPicture, isSvg, isVideo, takenAt, turnOf, type Media, type MediaText, type TextPart } from './media'
import { ALGORITHM, foundLabels, isReceipt, MODELS, type AutoKey } from './mediaLabels'
import { library, mediaOf, patchMedia } from './mediaStore'
import { MAX_SECONDS } from './mediaMend'
import { mediaBlob, mediaFile } from './mediaPictures'
import { hasText, setMediaText, textNow } from './mediaText'
import { getThing, isDeleted, kindOf, resolveWho } from './ops'
import { OCR_VERSION, readPicture } from './ocr'
import { isShot } from './screenshots'
import { mainColors, type PhotoColor } from './photoColors'
import { KIND } from './schema'
import { askSeeing } from './seeing'
import { fold } from './text'

/*
 * What is on a photo, what is written in it and which colours it has, found on the device
 * (photoLookRun.ts, ocrRead.ts, photoColors.ts) and then known to all: it gets labels (mediaLabels.ts),
 * the search uses it, and a photo without a place is compared with others.
 */

/** Counts up with another model or other questions. Older ones are looked at again when somebody asks for it (`seeAll`). */
export const LOOK_VERSION = 2

/** Nobody looked at it yet, or it was turned since. */
export const lookOpen = (m: Media) => !m.props.seenBy
/** Text is read once more when the picture is turned: lying on its side it can't be. And in all of a video, not only in the picture that stands for it. */
const textOf = (m: Media) => (isVideo(m) ? ' video' : turnOf(m) ? ` ${turnOf(m)}°` : '')
/** So much of a video there is to read: not while there is no small version of it. */
const readable = (m: Media) => !isPdf(m) && (!isVideo(m) || (m.props.video?.stream !== undefined && m.props.video.seconds <= MAX_SECONDS))
/** Read as it is shown now, by whatever version. */
const wasRead = (m: Media) => /^ocr-\d+(.*)$/.exec(hasText(m.id))?.[1] === textOf(m)
/** Nobody read it yet. */
export const textOpen = (m: Media) => readable(m) && !wasRead(m)
/** Or not as well as it goes now. */
export const textOld = (m: Media) => readable(m) && hasText(m.id) !== OCR_VERSION + textOf(m)
/** The lines in a picture where they are; none while that is not known. */
export const linesOn = (m: Media): TextPart[] => (isPicture(m) && wasRead(m) ? (textNow(m.id)?.parts ?? []).filter((p) => p.at) : [])

const reading = new Map<string, Promise<boolean>>()
/** Reads what is written in it and keeps it; false when it can't be done now. `picture`: it, where somebody has it already. */
export function readText(m: Media, picture?: ImageBitmap): Promise<boolean> {
  let p = reading.get(m.id)
  if (!p) {
    p = (async () => {
      const own = picture || isVideo(m) ? undefined : await pictureOf(m)
      try {
        const parts = isVideo(m) ? await (await import('./videoText')).textInVideo(m) : (picture ?? own) && (await readPicture((picture ?? own)!))
        // turned in the meantime: these are not the places any more
        if (!parts || turnOf(mediaOf(m.id) ?? m) !== turnOf(m)) return false
        await setMediaText(m.id, { by: OCR_VERSION + textOf(m), parts })
        return true
      } finally {
        own?.close()
      }
    })()
      .catch((err) => (console.error('text', err), false))
      .finally(() => reading.delete(m.id))
    reading.set(m.id, p)
  }
  return p
}

/** The longest side of what colours are counted on. */
const COUNTED = 240
/** The picture as this browser draws it; a drawing made of shapes from the file itself, where its colours are exact. */
async function pictureOf(m: Media): Promise<ImageBitmap | null> {
  const blob = isSvg(m) ? new Blob([await (await mediaFile(m)).arrayBuffer()], { type: 'image/svg+xml' }) : await mediaBlob(m, 1600)
  return blob && drawable(blob, '')
}
export function colorsOf(picture: ImageBitmap): PhotoColor[] {
  const k = Math.min(1, COUNTED / Math.max(picture.width, picture.height)), w = Math.max(1, Math.round(picture.width * k)), h = Math.max(1, Math.round(picture.height * k))
  const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!
  // single pixels instead of mixtures of them: a colour stays exactly what it is
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(picture, 0, 0, w, h)
  return mainColors(ctx.getImageData(0, 0, w, h).data)
}

/** Only a piece of paper filling the picture is one: street signs have words on them too. */
const PAPER = 0.02
/** A screenshot: of 44 of apps 34 are found, of games hardly any; of 35 photos none is one by mistake. */
const SCREEN = 0.05
/** So many letters are a page, then it may look a little more like a photo. */
const PAGE = 150, PAGE_PAPER = 0.1
/** A picture of a few even colours is drawn: it has no surroundings, whatever it looks like. */
const isFlat = (colors: PhotoColor[], photo: number) => photo < 0.3 && colors.length <= 3 && colors.reduce((sum, c) => sum + c.share, 0) > 0.95
/** So many letters have to be on it. */
const LETTERS = { document: 40, receipt: 15, poster: 4, screenshot: 15 }
const letters = (text: string) => text.match(/\p{L}/gu)?.length ?? 0

/** Does what nobody did yet, or all of it `again`; false when it can't be done now. `things`: also what is in it (22 MB to load). */
export async function lookAtPhoto(m: Media, by: string, things: boolean, again = false): Promise<boolean> {
  try {
    const picture = await pictureOf(m)
    if (!picture) return false
    try {
      if ((again ? textOld(m) : textOpen(m)) && !(await readText(m, picture))) return false
      const pdf = isPdf(m), see = things && (again || lookOpen(m))
      const colors = !pdf && (again || !m.props.colors) ? colorsOf(picture) : undefined
      const look = see ? (await askSeeing(picture, 'things')).look : undefined
      if (see && !look) return false
      const now = mediaOf(m.id) ?? m
      // turned in the meantime: it is looked at the way it is now
      if (turnOf(now) !== turnOf(m)) return false
      const found: { key: AutoKey; by: string }[] = []
      if (look) {
        // a video says too much for that
        const text = isVideo(m) ? '' : fold((textNow(m.id)?.parts ?? []).map((p) => p.text).join('\n')), kind = look.else
        if (isReceipt(text)) found.push({ key: 'receipt', by: MODELS.text })
        else if ((kind === 'document' || kind === 'receipt' || kind === 'poster') && look.photo < (letters(text) >= PAGE ? PAGE_PAPER : PAPER) && letters(text) >= LETTERS[kind]) found.push({ key: kind, by: MODELS.look })
        else if (kind === 'screen' && look.photo < SCREEN && letters(text) >= LETTERS.screenshot && !m.props.camera && !isShot(m)) found.push({ key: 'screenshot', by: MODELS.look })
        // whatever else a file with pages is, it is a document
        else if (pdf) found.push({ key: 'document', by: ALGORITHM })
        // a piece of paper has no surroundings, though the table it lies on is inside
        if (!found.length && !isFlat(colors ?? now.props.colors ?? [], look.photo)) found.push(...look.labels.map((key) => ({ key, by: MODELS.look })))
      }
      if (colors || look) patchMedia(m.id, { by, props: { ...(colors ? { colors } : {}), ...(look ? { seen: look.seen, auto: foundLabels(now, found), seenBy: LOOK_VERSION, seenAt: Date.now() } : {}) } })
      return true
    } finally {
      picture.close()
    }
  } catch (err) {
    console.error('look', err)
    return false
  }
}

/** The label of a file that has no picture, by what it says. */
export function labelFile(m: Media, by: string) {
  const raw = (textNow(m.id)?.parts ?? []).map((p) => p.text).join('\n'), text = fold(raw), guide = docKind(m) === 'text' ? guideKind(raw) : undefined
  patchMedia(m.id, { by, props: { auto: foundLabels(m, text.trim() ? [isReceipt(text) ? { key: 'receipt', by: ALGORITHM } : { key: 'document', by: ALGORITHM }, ...(guide ? [{ key: guide, by: ALGORITHM }] : [])] : []), seenBy: LOOK_VERSION, seenAt: Date.now() } })
}

const kept = new Map<string, { text: MediaText['parts'] | undefined; letters: string; tight: string }>()
function written(m: Media) {
  const before = kept.get(m.id), text = textNow(m.id)?.parts
  if (before && before.text === text) return before
  const letters = isPicture(m) ? fold((text ?? []).map((p) => p.text).join(' \n')) : ''
  const now = { text, letters, /** a word can be torn apart by the reading or by the end of a line */ tight: letters.replace(/[\s-]+/g, '') }
  kept.set(m.id, now)
  return now
}
/** What is written on a photo, folded. */
export const lettersOn = (m: Media) => written(m).letters
/** Whether a typed word (folded) is written on it. */
export const says = (m: Media, typed: string) => (typed.length > 2 && written(m).letters.includes(typed)) || (typed.length > 4 && written(m).tight.includes(typed))
/** Whether it looks like a map; before there were labels that was a word on it. */
export const looksLikeMap = (m: Media) => !!m.props.seen?.map || !!(m.props.seen as { words?: string[] } | undefined)?.words?.includes('Landkarte')

// ---------------------------------------------------------------- where it may have been

/**
 * So much of the prints has to be the same. Tried with two pieces of the same photo in other
 * light: about half of them are above, of 1800 others the closest one in fewer than 1 of 50.
 */
const ALIKE = 0.83
/** Minutes in which one is mostly still at the same place. */
const SOON = 60

const bytesOf = new Map<string, Uint8Array>()
const unpack = (s: string) => {
  let b = bytesOf.get(s)
  if (!b) bytesOf.set(s, (b = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))))
  return b
}
export function alike(a: string, b: string) {
  const x = unpack(a), y = unpack(b)
  let other = 0
  for (let i = 0; i < x.length; i++) for (let v = x[i] ^ y[i]; v; v &= v - 1) other++
  return 1 - other / (x.length * 8)
}

const placeOn = (doc: Y.Doc, m: Media) => m.links.map((l) => resolveWho(doc, l.thing)).find((id) => kindOf(getThing(doc, id)) === KIND.place && !isDeleted(getThing(doc, id)))
const minuteOf = (m: Media) => (/T\d\d:\d\d/.test(takenAt(m)) ? new Date(takenAt(m)).getTime() / 60_000 : NaN)

/** `photo` was taken at the same place, probably: minutes apart, or it looks the same. */
export type PlaceHint = { photo: Media; geo?: string; place?: string; minutes?: number }

/** Where a photo without a place was probably taken. */
export function placeHint(doc: Y.Doc, m: Media): PlaceHint | undefined {
  if (!isPicture(m) || m.props.geo || placeOn(doc, m)) return
  const at = minuteOf(m), print = m.props.seen?.print, not = m.props.notAt ?? []
  let best: PlaceHint | undefined, much = 0
  for (const o of library().live) {
    if (o.id === m.id || !isPicture(o) || not.includes(o.id)) continue
    const place = placeOn(doc, o)
    if (!o.props.geo && !place) continue
    const off = Math.abs(minuteOf(o) - at), same = print && o.props.seen?.print ? alike(print, o.props.seen.print) : 0
    // close in time says more than looks
    const now = off <= SOON ? 2 - off / SOON : same >= ALIKE ? same : 0
    if (now <= much) continue
    much = now
    best = { photo: o, geo: o.props.geo, place, ...(off <= SOON ? { minutes: Math.round(off) } : {}) }
  }
  return best
}
