import { isPdf } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { fullSrc, mediaFile, mediaSrc } from '@/model/mediaPictures'
import { LONGEST, pdfPicture } from '@/model/pdfPicture'
import { drawStraight, free, levelsOf, pictureOf, type Picture } from '@/model/sheetDraw'
import type { Laid } from '@/model/sheetLaid'

/* The pictures of maps that are drawn from, and only the map in them as a picture of its own. Without MapLibre, so everything can use it. */

// ---------------------------------------------------------------- the pictures in memory

export const SMALL = 1600
/** Whole pictures are big (12 megapixels: 48 MB), small ones have 8 MB. */
const KEEP = { small: 8, whole: 2 }
/** Nobody needed it for this long: its memory is given back. */
const IDLE = 15_000
type Open = { picture: Promise<Picture | null>; uses: number; idle?: ReturnType<typeof setTimeout> }
const pictures = { small: new Map<string, Open>(), whole: new Map<string, Open>() }

/** How many pixels a map has from left to right: a PDF is drawn as finely as anybody wants to see it. */
export const widthOf = ({ m, ratio }: Pick<Laid, 'm' | 'ratio'>) => (isPdf(m) ? LONGEST * Math.min(1, ratio) : Math.max(m.w ?? SMALL, 1))

export async function withPicture<T>({ m, page }: Laid, wanted: 'small' | 'whole', draw: (picture: Picture) => T | Promise<T>): Promise<T | null> {
  // the small picture of a PDF is its first page, once there is one: that is quickly there
  const size = isPdf(m) && (page > 1 || (mediaOf(m.id) ?? m).preview !== 'ok') ? 'whole' : wanted
  const all = pictures[size], key = `${m.id}/${m.props.edits?.turn ?? 0}/${page}`
  const load = async () => {
    const now = mediaOf(m.id) ?? m
    if (size === 'whole' && isPdf(now)) return pdfPicture(await mediaFile(now), page)
    const src = (size === 'whole' ? await fullSrc(now) : null) ?? (await mediaSrc(now, SMALL)) ?? (await fullSrc(now))
    return src ? pictureOf(await levelsOf(await (await fetch(src)).blob(), size === 'whole' && now.w && now.h ? { w: now.w, h: now.h } : undefined)) : null
  }
  const open = all.get(key) ?? { picture: load().catch(() => null), uses: 0 }
  // used again: last in line
  all.delete(key)
  all.set(key, open)
  open.uses++
  clearTimeout(open.idle)
  try {
    const picture = await open.picture
    // not there yet, or offline: asked again next time
    if (!picture) all.delete(key)
    return picture && (await draw(picture))
  } finally {
    open.uses--
    const drop = (k: string, o: Open) => {
      if (o.uses || all.get(k) !== o) return
      all.delete(k)
      clearTimeout(o.idle)
      void o.picture.then((p) => p?.close())
    }
    if (!open.uses) open.idle = setTimeout(drop, IDLE, key, open)
    for (const [k, o] of all) {
      if (all.size <= KEEP[size]) break
      if (k !== key) drop(k, o)
    }
  }
}

// ---------------------------------------------------------------- as a picture

/** Longer side of the pictures of only the map, straight: as an icon, and while it unfolds. */
export const ICON = 420, OPEN = 1000
const KEEP_STRAIGHT = 60
const flat = new Map<string, { src?: string; coming: Promise<string | undefined> }>()
const nameOf = (l: Laid, size: number) => `${l.key}/${size}`
/** Only the map in a photo, seen straight from above. */
export function straightSrc(l: Laid, size: number): Promise<string | undefined> {
  const name = nameOf(l, size), had = flat.get(name)
  if (had) {
    flat.delete(name)
    flat.set(name, had)
    return had.coming
  }
  const one: { src?: string; coming: Promise<string | undefined> } = {
    coming: withPicture(l, 'small', (picture) => drawStraight(picture, l.fit, size))
      .then(async (canvas) => (canvas ? (one.src = await srcOf(canvas)) : undefined))
      .catch(() => undefined)
      .then((src) => (src || flat.delete(name), src)),
  }
  flat.set(name, one)
  for (const [key, old] of flat) {
    if (flat.size <= KEEP_STRAIGHT) break
    flat.delete(key)
    // whoever shows it has it already
    if (old.src) setTimeout(URL.revokeObjectURL, 10_000, old.src)
  }
  return one.coming
}
export const knownStraight = (l: Laid, size: number) => flat.get(nameOf(l, size))?.src
/** As a file; the canvas is empty after that. */
export async function srcOf(canvas: OffscreenCanvas) {
  const src = URL.createObjectURL(await canvas.convertToBlob())
  free(canvas)
  return src
}
