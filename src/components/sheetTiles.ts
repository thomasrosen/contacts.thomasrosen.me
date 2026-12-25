import type { Map as MLMap, RasterSourceSpecification } from 'maplibre-gl'
import type { Media } from '@/model/media'
import { fullSrc, mediaOf, mediaSrc } from '@/model/mediaStore'
import { drawTile, levelsOf, sharpZoom, type Levels } from '@/model/sheetDraw'
import { fromWorld } from '@/model/sheetFit'
import { sizeOf, type Laid } from '@/model/sheetLaid'
import { maplibregl } from './mapEngine'

/*
 * Pictures of maps on a map: each is a source of its own whose tiles are drawn from the picture
 * (sheetDraw.ts), so also huge ones are sharp and lie right, however bent the paper was.
 */

// ---------------------------------------------------------------- the pictures in memory

const SMALL = 1600
/** whole pictures are big (12 megapixels: 48 MB), small ones are not */
const KEEP = { small: 16, whole: 2 }
type Open = { levels: Promise<Levels | null>; uses: number }
const pictures = { small: new Map<string, Open>(), whole: new Map<string, Open>() }

async function withPicture<T>(m: Media, size: 'small' | 'whole', draw: (levels: Levels) => T): Promise<T | null> {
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

// ---------------------------------------------------------------- as tiles

const known = new Map<string, Laid>()
/** Screens with small pixels get finer tiles. */
const TILE = 512 * (devicePixelRatio > 1.3 ? 2 : 1)
let nothing: Promise<ImageBitmap> | undefined
maplibregl.addProtocol('sheet', async ({ url }, abort) => {
  const [, key, z, x, y] = /^sheet:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url)!.map(decodeURIComponent)
  const one = known.get(key)
  const canvas = one && (await withPicture(one.m, Number(z) + Math.log2(TILE / 512) > sharpZoom(one.fit, SMALL) + 0.3 ? 'whole' : 'small', (levels) => (abort.signal.aborted ? null : drawTile(levels, one.fit, Number(z), Number(x), Number(y), TILE))))
  if (canvas) return { data: canvas.transferToImageBitmap() }
  nothing ??= createImageBitmap(new ImageData(1, 1))
  return { data: await createImageBitmap(await nothing) }
})

const PREFIX = 'sheet:'
const west = (v: number) => Math.max(-85, Math.min(85, v))
function source({ m, fit, key }: Laid): RasterSourceSpecification {
  const [w, s] = fromWorld([fit.box[0], fit.box[3]]), [e, n] = fromWorld([fit.box[2], fit.box[1]])
  const sharp = sharpZoom(fit, Math.max(m.w ?? SMALL, 1)) - Math.log2(TILE / 512)
  return { type: 'raster', tiles: [`sheet://${encodeURIComponent(key)}/{z}/{x}/{y}`], tileSize: 512, bounds: [Math.max(-180, w), west(s), Math.min(180, e), west(n)], minzoom: 0, maxzoom: Math.max(1, Math.min(22, Math.ceil(sharp))) }
}

/** Lays exactly these on a map, the finest on top, all under the layer `before`. */
export function showSheets(map: MLMap, all: Laid[], { before, opacity = 1 }: { before?: string; opacity?: number } = {}) {
  const wanted = new Map(all.map((l) => [PREFIX + l.key, l]))
  for (const id of map.getLayersOrder().filter((id) => id.startsWith(PREFIX) && !wanted.has(id))) {
    map.removeLayer(id)
    map.removeSource(id)
    known.delete(id.slice(PREFIX.length))
  }
  for (const [id, l] of [...wanted].sort((a, b) => sizeOf(b[1]) - sizeOf(a[1]))) {
    if (map.getLayer(id)) {
      map.moveLayer(id, before)
      map.setPaintProperty(id, 'raster-opacity', opacity)
      continue
    }
    known.set(l.key, l)
    map.addSource(id, source(l))
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': opacity, 'raster-fade-duration': 150 } }, before)
  }
}
