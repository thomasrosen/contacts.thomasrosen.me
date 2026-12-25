import type { Media } from '@/model/media'
import { fullSrc, mediaOf, mediaSrc } from '@/model/mediaStore'
import { drawStraight, levelsOf, type Levels } from '@/model/sheetDraw'
import type { Laid } from '@/model/sheetLaid'

/* The pictures of maps that are drawn from, and only the map in them as a picture of its own. Without MapLibre, so everything can use it. */

// ---------------------------------------------------------------- the pictures in memory

export const SMALL = 1600
/** whole pictures are big (12 megapixels: 48 MB), small ones are not */
const KEEP = { small: 16, whole: 2 }
type Open = { levels: Promise<Levels | null>; uses: number }
const pictures = { small: new Map<string, Open>(), whole: new Map<string, Open>() }

export async function withPicture<T>(m: Media, size: 'small' | 'whole', draw: (levels: Levels) => T): Promise<T | null> {
  const all = pictures[size], key = `${m.id}/${m.props.edits?.turn ?? 0}`
  const load = async () => {
    const now = mediaOf(m.id) ?? m
    const src = (size === 'whole' ? await fullSrc(now) : null) ?? (await mediaSrc(now, SMALL)) ?? (await fullSrc(now))
    return src ? levelsOf(await (await fetch(src)).blob()) : null
  }
  const open = all.get(key) ?? { levels: load().catch(() => null), uses: 0 }
  // used again: last in line
  all.delete(key)
  all.set(key, open)
  open.uses++
  try {
    const levels = await open.levels
    // not there yet, or offline: asked again next time
    if (!levels) all.delete(key)
    return levels && draw(levels)
  } finally {
    open.uses--
    for (const [k, o] of all) {
      if (all.size <= KEEP[size]) break
      if (o.uses || k === key) continue
      all.delete(k)
      void o.levels.then((l) => l?.forEach((b) => b.close()))
    }
  }
}

// ---------------------------------------------------------------- as a picture

/** Longer side of the pictures of only the map, straight: as an icon, and while it unfolds. */
const STRAIGHT = 1000, KEEP_STRAIGHT = 40
const flat = new Map<string, { src?: string; coming: Promise<string | undefined> }>()
/** Only the map in a photo, seen straight from above. */
export function straightSrc(l: Laid): Promise<string | undefined> {
  const had = flat.get(l.key)
  if (had) {
    flat.delete(l.key)
    flat.set(l.key, had)
    return had.coming
  }
  const one: { src?: string; coming: Promise<string | undefined> } = {
    coming: withPicture(l.m, 'small', (levels) => drawStraight(levels, l.fit, STRAIGHT))
      .then(async (canvas) => (canvas ? (one.src = URL.createObjectURL(await canvas.convertToBlob())) : undefined))
      .catch(() => undefined)
      .then((src) => (src || flat.delete(l.key), src)),
  }
  flat.set(l.key, one)
  for (const [key, old] of flat) {
    if (flat.size <= KEEP_STRAIGHT) break
    flat.delete(key)
    // whoever shows it has it already
    if (old.src) setTimeout(URL.revokeObjectURL, 10_000, old.src)
  }
  return one.coming
}
export const knownStraight = (l: Laid) => flat.get(l.key)?.src
