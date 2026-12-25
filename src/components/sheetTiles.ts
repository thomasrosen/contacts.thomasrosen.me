import type { Map as MLMap, RasterSourceSpecification } from 'maplibre-gl'
import { drawTile, sharpZoom } from '@/model/sheetDraw'
import { edge, fromWorld } from '@/model/sheetFit'
import { sizeOf, type Laid } from '@/model/sheetLaid'
import { maplibregl } from './mapEngine'
import { SMALL, withPicture } from './sheetPicture'

/*
 * Pictures of maps on a map: each is a source of its own whose tiles are drawn from the picture
 * (sheetDraw.ts), so also huge ones are sharp and lie right, however bent the paper was.
 */

// ---------------------------------------------------------------- as tiles

const known = new Map<string, Laid>()
/** In pixels of the map, and how many each has: screens with small pixels get finer ones. */
const SIZE = 256, TILE = SIZE * (devicePixelRatio > 1.3 ? 2 : 1), FINER = Math.log2(TILE / 512)
let nothing: Promise<ImageBitmap> | undefined
/** MapLibre has them in its own memory right after they came. */
const USED = 5000
maplibregl.addProtocol('sheet', async ({ url }, abort) => {
  const [, key, z, x, y] = /^sheet:\/\/([^/]+)\/(\d+)\/(\d+)\/(\d+)$/.exec(url)!.map(decodeURIComponent)
  const one = known.get(key)
  const data = one && (await withPicture(one.m, Number(z) + FINER > sharpZoom(one.fit, SMALL) + 0.3 ? 'whole' : 'small', (levels) => (abort.signal.aborted ? null : drawTile(levels, one.fit, Number(z), Number(x), Number(y), TILE, bright()))))
  if (data) setTimeout(() => data.close(), USED)
  nothing ??= createImageBitmap(new ImageData(1, 1))
  return { data: data ?? (await createImageBitmap(await nothing)) }
})

let light: boolean | undefined
/** Safari gives WebGL half transparent pixels at full brightness: a soft edge would shine. */
function bright() {
  if (light !== undefined) return light
  const from = new OffscreenCanvas(1, 1), ctx = from.getContext('2d')!, gl = new OffscreenCanvas(1, 1).getContext('webgl2'), out = new Uint8Array(4)
  if (!gl) return (light = false)
  ctx.fillStyle = 'rgb(255 0 0 / 0.5)'
  ctx.fillRect(0, 0, 1, 1)
  const texture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1)
  gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, from.transferToImageBitmap())
  gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer())
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  return (light = out[0] > 190)
}

const PREFIX = 'sheet:', SHADE = 'shade:'
const west = (v: number) => Math.max(-85, Math.min(85, v))
function source({ m, fit, key }: Laid): RasterSourceSpecification {
  const [w, s] = fromWorld([fit.box[0], fit.box[3]]), [e, n] = fromWorld([fit.box[2], fit.box[1]])
  const sharp = sharpZoom(fit, Math.max(m.w ?? SMALL, 1)) - FINER
  return { type: 'raster', tiles: [`sheet://${encodeURIComponent(key)}/{z}/{x}/{y}`], tileSize: SIZE, bounds: [Math.max(-180, w), west(s), Math.min(180, e), west(n)], minzoom: 0, maxzoom: Math.max(1, Math.min(22, Math.ceil(sharp))) }
}

type How = { /** the layer it lies under; nothing: over all of them */ before?: string; opacity?: number }
/** Lays exactly these on a map, the finest on top, each with a soft shadow around it. */
export function showSheets(map: MLMap, all: Laid[], how: How | ((l: Laid) => How) = {}) {
  const wanted = new Map(all.map((l) => [PREFIX + l.key, l]))
  for (const id of map.getLayersOrder().filter((id) => id.startsWith(PREFIX) && !wanted.has(id))) {
    for (const x of [id, SHADE + id]) {
      if (map.getLayer(x)) map.removeLayer(x)
      if (map.getSource(x)) map.removeSource(x)
    }
    known.delete(id.slice(PREFIX.length))
  }
  for (const [id, l] of [...wanted].sort((a, b) => sizeOf(b[1]) - sizeOf(a[1]))) {
    const { before, opacity = 1 } = typeof how === 'function' ? how(l) : how, shade = SHADE + id
    if (map.getLayer(id)) {
      map.moveLayer(id, before)
      map.moveLayer(shade, id)
      map.setPaintProperty(id, 'raster-opacity', opacity)
      map.setPaintProperty(shade, 'line-opacity', opacity * DARK)
      continue
    }
    known.set(l.key, l)
    map.addSource(id, source(l))
    map.addSource(shade, { type: 'geojson', data: { type: 'Polygon', coordinates: [[...edge(l.fit.area), l.fit.area[0]].map((p) => fromWorld(l.fit.to(p)))] } })
    map.addLayer({ id, type: 'raster', source: id, paint: { 'raster-opacity': opacity, 'raster-opacity-transition': { duration: 0 }, 'raster-fade-duration': 150 } }, before)
    // half of it is below the map
    map.addLayer({ id: shade, type: 'line', source: shade, layout: { 'line-join': 'round' }, paint: { 'line-color': '#000', 'line-width': 12, 'line-blur': 10, 'line-opacity': opacity * DARK, 'line-opacity-transition': { duration: 0 } } }, id)
    // tiles out of sight are quickly drawn again, but five zooms of them for every map are too much for a phone
    const kept = (map.style.tileManagers as Record<string, { _maxTileCacheZoomLevels?: number } | undefined>)?.[id]
    if (kept) kept._maxTileCacheZoomLevels = 1
  }
}
const DARK = 0.45
/** Whether all of it that is in view is drawn. */
export const sheetReady = (map: MLMap, l: Laid) => !!map.getSource(PREFIX + l.key) && map.isSourceLoaded(PREFIX + l.key)
