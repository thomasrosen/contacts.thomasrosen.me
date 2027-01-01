import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { loadHills, loadTile, onTilesBack } from '@/model/tiles'

/** MapLibre as every map here uses it: with its worker, and the tiles from this device or the net (tiles.ts). */
maplibregl.setWorkerUrl(workerUrl)
maplibregl.addProtocol('tiles', async ({ url }, abort) => ({ data: await loadTile(url, abort.signal) }))
maplibregl.addProtocol('hills', async ({ url }, abort) => ({ data: await loadHills(url, abort.signal) }))

/** Tiles a map had to do without offline are asked for again once the net is back. */
export const followTiles = (map: maplibregl.Map) => onTilesBack(() => ['osm', 'hills'].forEach((s) => map.getSource(s) && map.refreshTiles(s)))

/** So often, in ms, those who wait for the end of a movement (`moveend`) hear of it while the size goes on changing. */
const PAUSE = 150

/**
 * Keeps a map as large as its element (every map here has `trackResize: false`). A canvas is empty as soon as its size
 * changes, so the map has to be drawn again before that frame is shown, or it flickers: MapLibre's own way does so only
 * every 50 ms. The window says that it changed before the frame is drawn, so then the map is drawn once, as always;
 * whatever else changes the element is only known afterwards, and the map is drawn at once. `then`: also in time for it.
 */
export function followSize(map: maplibregl.Map, then?: () => void) {
  const el = map.getContainer()
  let w = el.clientWidth, h = el.clientHeight, over: ReturnType<typeof setTimeout> | undefined
  const fit = () => {
    const { clientWidth, clientHeight } = el
    // hidden: it stays as it is
    if (!clientWidth || !clientHeight || (clientWidth === w && clientHeight === h)) return false
    w = clientWidth
    h = clientHeight
    map.resize({ goesOn: true })
    then?.()
    map.triggerRepaint()
    over ??= setTimeout(() => {
      over = undefined
      if (!map.isMoving()) map.jumpTo({})
    }, PAUSE)
    return true
  }
  const ro = new ResizeObserver(() => fit() && map.redraw())
  addEventListener('resize', fit)
  ro.observe(el)
  return () => {
    removeEventListener('resize', fit)
    ro.disconnect()
    clearTimeout(over)
  }
}

export { maplibregl }
