import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import { useEffect, useRef, useState } from 'react'
import { geoEntry } from '@/model/geoCache'
import { focusBox } from '@/model/geoData'
import { mapStyle } from './mapStyle'

maplibregl.setWorkerUrl(workerUrl)

const ZOOM: Record<string, number> = { house: 16, street: 15.5, area: 12.5, city: 10, region: 6, country: 4 }
/** key|version|width x height → picture; drawn once, then only the image is kept (no WebGL context per address). */
const pictures = new Map<string, string>()

/**
 * A small still picture of a place (like the map next to an address in Apple Calendar): drawn
 * once with MapLibre off screen, kept as an image.
 */
export default function PlaceThumb({ placeKey, width, height }: { placeKey: string; width: number; height: number }) {
  const e = geoEntry(placeKey)
  const id = `${placeKey}|${e?.at}|${width}x${height}`
  const [src, setSrc] = useState(() => pictures.get(id))
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (src || !e || !ref.current) return
    const [w, s, east, n] = focusBox(e)
    const tiny = Math.abs(east - w) < 0.0008 && Math.abs(n - s) < 0.0008
    const map = new maplibregl.Map({
      container: ref.current,
      // only a building or street is highlighted; an outline would cover the whole little picture
      style: mapStyle({ globe: false, focus: e.kind === 'house' || e.kind === 'street' ? placeKey : null, labels: false }),
      center: e.center,
      zoom: ZOOM[e.kind] ?? 12,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      renderWorldCopies: false,
      pixelRatio: Math.min(2, window.devicePixelRatio || 1),
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })
    // the place a bit larger than in the big map: a thumbnail is about the spot, not its whole area
    // zoomed to the place's size, but centred on its spot (where the pin is)
    if (!tiny && e.kind !== 'house') {
      const cam = map.cameraForBounds([w, s, east, n], { padding: 4, maxZoom: 16.5 })
      if (cam?.zoom) map.jumpTo({ center: e.center, zoom: cam.zoom })
    }
    let done = false
    map.once('idle', () => {
      if (done) return
      done = true
      try {
        const url = map.getCanvas().toDataURL('image/webp', 0.85)
        pictures.set(id, url)
        setSrc(url)
      } catch {
        /* keep the live map */
        return
      }
      map.remove()
    })
    return () => {
      done = true
      map.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  return (
    <span className="relative block overflow-hidden rounded-xl bg-[#f3f1ec] ring-1 ring-black/10" style={{ width, height }}>
      {src ? <img src={src} alt="" className="size-full" draggable={false} /> : <div ref={ref} style={{ width, height }} />}
      {/* the spot, like the pin in Apple Calendar */}
      <span className="absolute top-1/2 left-1/2 flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-[#ff3b30] shadow-md ring-2 ring-white">
        <span className="size-1.5 rounded-full bg-white" />
      </span>
    </span>
  )
}
