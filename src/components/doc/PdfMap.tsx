import { GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { Loader, ZoomIn, ZoomOut } from '@/components/icons'
import { useEffect, useRef, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import type { Media } from '@/model/media'
import { metresAt, toWorld, WHOLE, type XY } from '@/model/sheetFit'
import { ratioOf } from '@/model/sheetLaid'
import { controlColumn } from '../MainViewSwitch'
import { maplibregl } from '../mapEngine'
import { locationDot } from '../myLocation'
import { HerePill, useHere } from '../photo/Here'
import { boundsOnTable, flatOf, onTable } from '../photo/table'
import { withPicture } from '../sheetPicture'
import { showSheets } from '../sheetTiles'
import { useWhere } from '../whereAmI'

/**
 * The page of a PDF that is a map, just as it was drawn: moved and zoomed like a map and sharp at
 * every size. One's own place moves on it the way the page is bent, so it stands at the right drawing.
 */
export function PdfMap({ m }: { m: Media }) {
  const { compact } = useApp()
  const box = useRef<HTMLDivElement>(null), [map, setMap] = useState<maplibregl.Map | null>(null), [ready, setReady] = useState(false)
  /** zoom at which all of the map is seen */
  const start = useRef(0)
  const sheet = m.props.sheet, ratio = ratioOf(m, sheet), page = sheet?.page
  const here = useHere(m, (spot) => map?.easeTo({ center: onTable(spot, ratio), zoom: Math.max(map.getZoom(), start.current + 1.5), duration: 600 }))
  const { at, acc } = useWhere(), fit = here.fit
  useEffect(() => {
    const el = box.current!, style = getComputedStyle(el), flat = flatOf(m, ratio, page)
    const pad = (side: 'Top' | 'Right' | 'Bottom' | 'Left') => parseFloat(style[`padding${side}`]) || 0
    const map = new maplibregl.Map({
      container: el.firstElementChild as HTMLElement,
      // the empty page is there at once
      style: {
        version: 8,
        sources: { page: { type: 'geojson', data: { type: 'Polygon', coordinates: [[...WHOLE, WHOLE[0]].map((p) => onTable(p, ratio))] } } },
        layers: [{ id: 'page', type: 'fill', source: 'page', paint: { 'fill-color': '#fff' } }],
      },
      bounds: boundsOnTable(fit?.area ?? WHOLE, ratio),
      fitBoundsOptions: { padding: { top: pad('Top'), right: pad('Right'), bottom: pad('Bottom'), left: pad('Left') } },
      maxZoom: 13,
      renderWorldCopies: false,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      fadeDuration: 0,
    })
    map.touchZoomRotate.disableRotation()
    start.current = map.getZoom()
    map.setMinZoom(Math.min(start.current, map.cameraForBounds(boundsOnTable(WHOLE, ratio))?.zoom ?? 0) - 0.5)
    map.once('style.load', () => {
      if (flat) showSheets(map, [flat])
      setMap(map)
    })
    map.once('idle', () => setReady(true))
    if (import.meta.env.DEV) (window as unknown as { __pdf: maplibregl.Map }).__pdf = map
    // the file stays open as long as it is looked at: opening it takes a second
    let done = () => {}
    const seen = new Promise<void>((resolve) => (done = resolve))
    if (flat) void withPicture(flat, 'whole', () => seen)
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(el)
    return () => {
      done()
      ro.disconnect()
      setMap(null)
      map.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id, page, ratio])

  const spot = fit && at && !here.away ? fit.from(toWorld(at)) : undefined, [x, y] = spot ?? []
  useEffect(() => {
    if (!map || !fit || !at || x === undefined || y === undefined) return
    const el = locationDot(), [u, v] = toWorld(at), centre = onTable([x, y], ratio)
    el.setAttribute('role', 'img')
    el.setAttribute('aria-label', tr('common.my-location'))
    const marker = new maplibregl.Marker({ element: el, anchor: 'center' }).setLngLat(centre).addTo(map)
    // as far as it may be off: that is more on a part of the map that is drawn bigger
    const edge = onTable(fit.from([u + acc / metresAt(v), v]) as XY, ratio)
    const size = () => {
      const a = map.project(centre), b = map.project(edge)
      el.style.setProperty('--acc', `${Math.min(200, Math.hypot(a.x - b.x, a.y - b.y))}px`)
    }
    size()
    map.on('zoom', size)
    return () => {
      map.off('zoom', size)
      marker.remove()
    }
  }, [map, fit, at, acc, x, y, ratio])

  return (
    <div ref={box} role="group" aria-label={tr('common.map')} className={cn('absolute inset-0 p-4 pb-[calc(var(--edge-b)+1rem)]', compact ? 'pt-[calc(var(--safe-t)+4.5rem)]' : 'pt-[calc(var(--edge-t)+4.5rem)] pr-[calc(var(--pane-r,0px)+5rem)] pl-[calc(var(--pane-l,0px)+1.5rem)]')}>
      <div className="absolute! inset-0" />
      {!ready && <Loader role="status" aria-label={tr('common.loading')} className="pointer-events-none absolute top-1/2 left-1/2 size-6 -translate-1/2 animate-spin text-neutral-500" />}
      {fit && <HerePill {...here} className={cn('absolute left-1/2 z-10 -translate-x-1/2', compact ? 'top-[calc(var(--safe-t)+4rem)]' : 'top-[calc(var(--edge-t)+3.75rem)]')} />}
      <GlassGroup className={cn(controlColumn, '[&>button]:flex [&>button]:items-center [&>button]:justify-center')}>
        <button title={tr('common.bigger')} aria-label={tr('common.bigger')} onClick={() => map?.zoomIn()}>
          <ZoomIn />
        </button>
        <button title={tr('common.smaller')} aria-label={tr('common.smaller')} onClick={() => map?.zoomOut()}>
          <ZoomOut />
        </button>
      </GlassGroup>
    </div>
  )
}
