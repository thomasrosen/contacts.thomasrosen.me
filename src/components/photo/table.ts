import type { LngLatBoundsLike } from 'maplibre-gl'
import type { Media, Sheet } from '@/model/media'
import { fromWorld, toWorld, type LngLat, type XY } from '@/model/sheetFit'
import { laid } from '@/model/sheetLaid'

/*
 * A picture as a small flat map of its own: moved and zoomed like every map, but as it was drawn,
 * nothing is bent. It lies in the middle of an empty world.
 */

/** This much of that world is as wide as the picture. */
const WIDE = 1 / 32
export const onTable = ([x, y]: XY, ratio: number): LngLat => fromWorld([0.5 + (x / 100 - 0.5) * WIDE, 0.5 + ((y / 100 - 0.5) * WIDE) / ratio])
export const offTable = (at: LngLat, ratio: number): XY => {
  const [x, y] = toWorld(at), into = (v: number) => Math.min(100, Math.max(0, v))
  return [into(((x - 0.5) / WIDE + 0.5) * 100), into((((y - 0.5) * ratio) / WIDE + 0.5) * 100)]
}
/** The bounds of a part of it. */
export function boundsOnTable(points: XY[], ratio: number): LngLatBoundsLike {
  const xs = points.map((p) => p[0]), ys = points.map((p) => p[1])
  return [onTable([Math.min(...xs), Math.max(...ys)], ratio), onTable([Math.max(...xs), Math.min(...ys)], ratio)]
}
/** All of it, for `showSheets`. */
export const flatOf = (m: Media, ratio: number, page?: number) => laid(m, { page, ratio, points: ([[0, 0], [100, 0], [0, 100]] as XY[]).map(([x, y]) => ({ x, y, at: onTable([x, y], ratio) })) } satisfies Sheet)
