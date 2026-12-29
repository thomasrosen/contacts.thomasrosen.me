import { useEffect, useRef, useState } from 'react'
import { shownEntry } from '@/model/geoCache'
import { focusBox } from '@/model/geoData'
import { useDark } from '@/hooks/useDark'
import { maplibregl } from './mapEngine'
import { mapStyle } from './mapStyle'
import type { LngLat } from '@/model/geoData'

const ZOOM: Record<string, number> = { house: 16, street: 15.5, area: 12.5, city: 10, region: 6, country: 4 }
/** key|version|width x height|light/dark → picture; drawn once, then only the image is kept (no WebGL context per address). */
const pictures = new Map<string, string>()

/**
 * A small still picture of a place (like the map next to an address in Apple Calendar): drawn
 * once with MapLibre off screen, kept as an image. A place with an outline (placeKey) or only a spot.
 */
export default function PlaceThumb({ placeKey = '', spot, width, height }: { placeKey?: string; spot?: LngLat; width: number; height: number }) {
  const e = spot ? undefined : shownEntry(placeKey)
  const dark = useDark()
  const id = `${spot ?? placeKey}|${e?.at}|${width}x${height}|${dark ? 'dark' : 'light'}`
  const [, setDrawn] = useState(0)
  const src = pictures.get(id)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (src || !(e || spot) || !ref.current) return
    const map = new maplibregl.Map({
      container: ref.current,
      // only a building or street is highlighted; an outline would cover the whole little picture
      style: mapStyle({ globe: false, focus: e?.kind === 'house' || e?.kind === 'street' ? placeKey : null, labels: false, dark }),
      center: spot ?? e!.center,
      zoom: ZOOM[e?.kind ?? 'street'] ?? 12,
      interactive: false,
      attributionControl: false,
      fadeDuration: 0,
      renderWorldCopies: false,
      pixelRatio: Math.min(2, window.devicePixelRatio || 1),
      canvasContextAttributes: { preserveDrawingBuffer: true },
    })
    // the place a bit larger than in the big map: a thumbnail is about the spot, not its whole area
    // zoomed to the place's size, but centred on its spot (where the pin is)
    if (e && e.kind !== 'house') {
      const [w, s, east, n] = focusBox(e)
      const tiny = Math.abs(east - w) < 0.0008 && Math.abs(n - s) < 0.0008
      const cam = tiny ? undefined : map.cameraForBounds([w, s, east, n], { padding: 4, maxZoom: 16.5 })
      if (cam?.zoom) map.jumpTo({ center: e.center, zoom: cam.zoom })
    }
    let done = false
    map.once('idle', () => {
      if (done) return
      done = true
      try {
        const url = map.getCanvas().toDataURL('image/webp', 0.85)
        pictures.set(id, url)
        setDrawn((n) => n + 1)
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
    <span className="relative block overflow-hidden rounded-xl bg-[#f3f1ec] dark:bg-[#2b2c30] ring-1 ring-black/10 dark:ring-white/10" style={{ width, height }}>
      {src ? <img src={src} alt="" className="size-full" draggable={false} /> : <div ref={ref} style={{ width, height }} />}
    </span>
  )
}
