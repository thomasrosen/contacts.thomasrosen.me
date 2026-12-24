import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { loadTile, onTilesBack } from '@/model/tiles'

/** MapLibre as every map here uses it: with its worker, and the tiles from this device or the net (tiles.ts). */
maplibregl.setWorkerUrl(workerUrl)
maplibregl.addProtocol('tiles', async ({ url }, abort) => ({ data: await loadTile(url, abort.signal) }))

/** Tiles a map had to do without offline are asked for again once the net is back. */
export const followTiles = (map: maplibregl.Map) => onTilesBack(() => map.getSource('osm') && map.refreshTiles('osm'))

export { maplibregl }
