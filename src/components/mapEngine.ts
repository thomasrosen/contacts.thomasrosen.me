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

export { maplibregl }
