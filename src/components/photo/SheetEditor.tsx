import { Check, Eye, EyeOff, Trash2, X } from 'lucide-react'
import type { GeoJSONSource } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import type { Media, Sheet } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { parseGeo } from '@/model/places'
import { cutSheet, SHEET_VERSION } from '@/model/sheetFind'
import { fitOf, fromWorld, toWorld, WHOLE, type LngLat, type XY } from '@/model/sheetFit'
import { laid, ratioOf } from '@/model/sheetLaid'
import { useUi } from '@/state/ui'
import { floatPill, floatSurface } from '../MainViewSwitch'
import { followTiles, maplibregl } from '../mapEngine'
import { followDark, mapStyle } from '../mapStyle'
import { RoundButton, SheetDialog, SheetHeader } from '../SheetDialog'
import { showSheets } from '../sheetTiles'

/*
 * Laying a picture of a map on the real one by hand: the picture and the map next to each other,
 * the same spots marked on both. From the second one on the other side is guessed and only has to
 * be corrected. The picture is a small flat map of its own, so both are moved and zoomed alike.
 */

/** A spot on both sides; one of them may still be missing. */
type Pin = { id: number; pic?: XY; at?: LngLat }
const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

/** The picture lies in the middle of a world of its own, this wide. */
const WIDE = 1 / 32
const onTable = ([x, y]: XY, ratio: number): LngLat => fromWorld([0.5 + (x / 100 - 0.5) * WIDE, 0.5 + ((y / 100 - 0.5) * WIDE) / ratio])
const offTable = (at: LngLat, ratio: number): XY => {
  const [x, y] = toWorld(at), into = (v: number) => Math.min(100, Math.max(0, v))
  return [into(((x - 0.5) / WIDE + 0.5) * 100), into((((y - 0.5) * ratio) / WIDE + 0.5) * 100)]
}

type Bounds = [number, number, number, number]
const boundsOf = ([w, n, e, s]: Bounds): maplibregl.LngLatBoundsLike => [fromWorld([w, s]), fromWorld([e, n])]

/** A map with numbered pins that can be dragged. */
function Pane({ start, style, pins, chosen, onTap, onMove, onChoose, onMap, label, children }: { start: { bounds?: maplibregl.LngLatBoundsLike; center?: LngLat; zoom?: number }; style: () => maplibregl.StyleSpecification; pins: { id: number; n: number; at: LngLat }[]; chosen: number; onTap: (at: LngLat) => void; onMove: (id: number, at: LngLat) => void; onChoose: (id: number) => void; onMap: (map: maplibregl.Map) => (() => void) | void; label: string; children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [map, setMap] = useState<maplibregl.Map | null>(null)
  const live = useRef({ onTap, onMove, onChoose, onMap })
  useEffect(() => {
    live.current = { onTap, onMove, onChoose, onMap }
  })
  useEffect(() => {
    const map = new maplibregl.Map({
      container: box.current!,
      style: style(),
      ...(start.bounds ? { bounds: start.bounds, fitBoundsOptions: { padding: 24 } } : { center: start.center, zoom: start.zoom }),
      maxZoom: 20,
      renderWorldCopies: false,
      attributionControl: false,
      pitchWithRotate: false,
      dragRotate: false,
      fadeDuration: 0,
    })
    map.touchZoomRotate.disableRotation()
    map.on('click', (e) => live.current.onTap([e.lngLat.lng, e.lngLat.lat]))
    let off: (() => void) | void
    map.once('style.load', () => {
      off = live.current.onMap(map)
      setMap(map)
    })
    const ro = new ResizeObserver(() => map.resize())
    ro.observe(box.current!)
    return () => {
      off?.()
      ro.disconnect()
      setMap(null)
      map.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const markers = useRef(new Map<number, maplibregl.Marker>())
  useEffect(() => {
    if (!map) return
    const all = markers.current
    for (const [id, marker] of all)
      if (!pins.some((p) => p.id === id)) {
        marker.remove()
        all.delete(id)
      }
    for (const { id, n, at } of pins) {
      let marker = all.get(id)
      if (!marker) {
        const el = document.createElement('div')
        el.className = 'place-pin is-moving sheet-pin'
        el.append(document.createElement('span'))
        el.addEventListener('click', (e) => {
          e.stopPropagation()
          live.current.onChoose(id)
        })
        marker = new maplibregl.Marker({ element: el, anchor: 'bottom', offset: [0, -8], draggable: true }).setLngLat(at).addTo(map)
        const own = marker
        own.on('dragstart', () => live.current.onChoose(id))
        own.on('dragend', () => live.current.onMove(id, [own.getLngLat().lng, own.getLngLat().lat]))
        all.set(id, own)
      }
      marker.setLngLat(at)
      const el = marker.getElement()
      el.firstElementChild!.textContent = String(n)
      el.setAttribute('aria-label', `Punkt ${n}`)
      el.classList.toggle('is-chosen', id === chosen)
    }
  }, [map, pins, chosen])
  useEffect(() => {
    const all = markers.current
    return () => all.clear()
  }, [map])

  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl bg-background ring-1 ring-black/10 dark:ring-white/10" role="group" aria-label={label}>
      <div className="absolute inset-0">
        <div ref={box} className="size-full" />
      </div>
      {children}
    </div>
  )
}

export default function SheetEditor({ m, onClose }: { m: Media; onClose: () => void }) {
  const { user } = useApp()
  const ratio = ratioOf(m), before = m.props.sheet
  const [pins, setPins] = useState<Pin[]>(() => (before?.points ?? []).map((p, id) => ({ id, pic: [p.x, p.y], at: p.at })))
  const [area, setArea] = useState<XY[]>(() => before?.area ?? WHOLE)
  const [touched, setTouched] = useState(false)
  const [chosen, setChosen] = useState(-1)
  const [preview, setPreview] = useState(true)
  const next = useRef(pins.length)
  const [first] = useState({ pins, area })

  const sheet = useMemo((): Sheet => ({ points: pins.flatMap(({ pic, at }) => (pic && at ? [{ x: round(pic[0], 2), y: round(pic[1], 2), at: [round(at[0], 6), round(at[1], 6)] as LngLat }] : [])), area: area.map(([x, y]) => [round(x, 2), round(y, 2)]) }), [pins, area])
  const fit = fitOf(sheet, ratio)
  /** what the other side has to answer */
  const open = pins.find((p) => !p.pic || !p.at)

  const move = (id: number, p: Partial<Pin>) => setPins((all) => all.map((x) => (x.id === id ? { ...x, ...p } : x)))
  const tap = (p: { pic: XY } | { at: LngLat }) => {
    // the missing side of the last one, or that side once more
    if (open) return move(open.id, p)
    const id = next.current++
    const other = !fit ? {} : 'pic' in p ? { at: fromWorld(fit.to(p.pic)) } : { pic: fit.from(toWorld(p.at)).map((v) => Math.min(100, Math.max(0, v))) as XY }
    setPins((all) => [...all, { id, ...other, ...p }])
    setChosen(id)
  }
  const remove = () => {
    setPins((all) => all.filter((p) => p.id !== chosen))
    setChosen(-1)
  }
  const save = () => {
    // only looked at: it stays one that a device found
    if (pins !== first.pins || area !== first.area) patchMedia(m.id, { by: user, props: { sheet: { points: sheet.points, ...(area === WHOLE ? {} : { area: sheet.area }) }, sheetBy: SHEET_VERSION } })
    onClose()
  }

  // only the map without the board around it, as long as nobody moved a corner
  const cutting = useRef(0), uncut = !before?.area && !touched, ready = !!fit && !open
  useEffect(() => {
    const mine = ++cutting.current
    if (!uncut || !ready) return
    void cutSheet(m, sheet.points)
      .catch(() => undefined)
      .then((found) => mine === cutting.current && setArea(found ?? WHOLE))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pins, uncut, ready])

  // ---- the picture, with the corners of what is the map
  const [table, setTable] = useState<maplibregl.Map | null>(null), [world, setWorld] = useState<maplibregl.Map | null>(null)
  useEffect(() => {
    if (!table) return
    const corners = area.map((p, i) => {
      const el = document.createElement('div')
      el.className = 'sheet-corner'
      el.setAttribute('aria-label', 'Ecke der Karte')
      el.addEventListener('click', (e) => e.stopPropagation())
      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(onTable(p, ratio)).addTo(table)
      const at = () => offTable([marker.getLngLat().lng, marker.getLngLat().lat], ratio)
      marker.on('drag', () => rim(area.map((q, j) => (j === i ? at() : q))))
      marker.on('dragend', () => {
        setTouched(true)
        setArea(area.map((q, j) => (j === i ? at() : q)))
      })
      return marker
    })
    const rim = (ps: XY[]) => (table.getSource('rim') as GeoJSONSource | undefined)?.setData({ type: 'Polygon', coordinates: [[...ps, ps[0]].map((p) => onTable(p, ratio))] })
    rim(area)
    return () => corners.forEach((c) => c.remove())
  }, [table, area, ratio])

  // ---- the map, with the picture on it as it would lie
  useEffect(() => {
    if (!world) return
    const one = preview && fit && laid(m, sheet)
    showSheets(world, one ? [one] : [], { opacity: 0.65 })
  }, [world, preview, fit, sheet, m])

  const geo = parseGeo(m.props.geo ?? ''), camera = useUi.getState().mapCamera
  const n = (id: number) => pins.findIndex((p) => p.id === id) + 1
  const wanting = open ? n(open.id) : 0
  const half = (side: 'pic' | 'at') => open && !open[side]
  const pill = cn(floatPill, 'pointer-events-none absolute top-2 left-1/2 z-10 flex -translate-x-1/2 items-center whitespace-nowrap')
  const tool = cn(floatSurface, 'absolute right-2 bottom-2 z-10 flex size-10 items-center justify-center rounded-full [&_svg]:size-5')
  return (
    <SheetDialog onOpenChange={(o) => !o && onClose()} label="Karte ausrichten" className="sm:max-w-[min(80rem,94vw)]">
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Abbrechen" onClick={onClose}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Karte ausrichten"
          subtitle="Gleiche Stellen auf Bild und Karte antippen"
          right={
            <RoundButton green title="Fertig" disabled={!fit} onClick={save}>
              <Check className="size-5" strokeWidth={2.5} />
            </RoundButton>
          }
        />
        <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 pt-0 sm:flex-row">
          <Pane
            label="Bild"
            start={{ bounds: boundsOf([0.5 - WIDE / 2, 0.5 - WIDE / 2 / ratio, 0.5 + WIDE / 2, 0.5 + WIDE / 2 / ratio]) }}
            style={() => ({ version: 8, sources: { rim: { type: 'geojson', data: { type: 'FeatureCollection', features: [] } } }, layers: [{ id: 'rim', type: 'line', source: 'rim', paint: { 'line-color': '#0a84ff', 'line-width': 2 } }] })}
            onMap={(map) => {
              const corners: XY[] = [[0, 0], [100, 0], [0, 100]]
              const flat = laid(m, { points: corners.map(([x, y]) => ({ x, y, at: onTable([x, y], ratio) })) })
              if (flat) showSheets(map, [flat], { before: 'rim' })
              setTable(map)
              return () => setTable(null)
            }}
            pins={pins.flatMap((p) => (p.pic ? [{ id: p.id, n: n(p.id), at: onTable(p.pic, ratio) }] : []))}
            chosen={chosen}
            onChoose={setChosen}
            onTap={(at) => tap({ pic: offTable(at, ratio) })}
            onMove={(id, at) => move(id, { pic: offTable(at, ratio) })}
          >
            {half('pic') && <span className={pill}>Punkt {wanting} hier antippen</span>}
            {chosen >= 0 && (
              <button className={cn(tool, 'text-destructive')} title={`Punkt ${n(chosen)} entfernen`} aria-label={`Punkt ${n(chosen)} entfernen`} onClick={remove}>
                <Trash2 />
              </button>
            )}
          </Pane>
          <Pane
            label="Karte"
            start={fit ? { bounds: boundsOf(fit.box) } : geo ? { center: geo, zoom: 13 } : { center: camera?.center ?? [10, 51], zoom: camera?.zoom ?? 5 }}
            style={() => mapStyle({ globe: false })}
            onMap={(map) => {
              if (import.meta.env.DEV) (window as unknown as { __sheet: maplibregl.Map }).__sheet = map
              const offDark = followDark(map, () => ({})), offTiles = followTiles(map)
              setWorld(map)
              return () => {
                offDark()
                offTiles()
                setWorld(null)
              }
            }}
            pins={pins.flatMap((p) => (p.at ? [{ id: p.id, n: n(p.id), at: p.at }] : []))}
            chosen={chosen}
            onChoose={setChosen}
            onTap={(at) => tap({ at })}
            onMove={(id, at) => move(id, { at })}
          >
            {half('at') && <span className={pill}>Punkt {wanting} hier antippen</span>}
            {fit && (
              <button className={tool} title={preview ? 'Bild ausblenden' : 'Bild einblenden'} aria-label={preview ? 'Bild ausblenden' : 'Bild einblenden'} onClick={() => setPreview(!preview)}>
                {preview ? <Eye /> : <EyeOff />}
              </button>
            )}
          </Pane>
        </div>
      </div>
    </SheetDialog>
  )
}
