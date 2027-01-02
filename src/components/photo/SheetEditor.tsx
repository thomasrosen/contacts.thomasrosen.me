import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { Check, ChevronLeft, ChevronRight, Crop, Eye, EyeOff, Loader, LocateFixed, MapPin, Maximize, Plus, Sparkles, Trash, Warp, X } from '@/components/icons'
import type { Polygon } from 'geojson'
import type { GeoJSONSource } from 'maplibre-gl'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { isPdf, type Media, type Sheet } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { mediaFile } from '@/model/mediaPictures'
import { pdfPages } from '@/model/pdfPicture'
import { paperBench, type FoundMap, type PaperBench } from '@/model/paper'
import type { Corners, Paper } from '@/model/paperFit'
import { parseGeo } from '@/model/places'
import { cutSheet, SHEET_VERSION } from '@/model/sheetFind'
import { fitOf, flatWay, fromWorld, rimOf, toWorld, WHOLE, type LngLat, type XY } from '@/model/sheetFit'
import { laid, ratioOf } from '@/model/sheetLaid'
import { useUi } from '@/state/ui'
import { followSize, followTiles, maplibregl } from '../mapEngine'
import { followDark, mapStyle } from '../mapStyle'
import { appleGreen } from '../Grouped'
import { RoundButton, SheetDialog } from '../SheetDialog'
import { showSheets } from '../sheetTiles'
import { follow, useWhere } from '../whereAmI'
import { Glass } from './Glass'
import { boundsOnTable, flatOf, offTable, onTable } from './table'
import { HelpButton } from '../Help'

/*
 * Laying a picture of a map on the real one by hand, step by step: first the outline of the map in
 * the picture, then marker by marker the same spot on the picture and on the map next to it. From
 * the second marker on the other side is guessed and only has to be corrected.
 * The picture is a small flat map of its own, so both are moved and zoomed alike. Where the edge of
 * the board or sheet is found, it stands there straight and flat next to the map, however it was photographed.
 */

/** A marker on both sides; one of them may still be missing, or only be guessed so far. */
type Pin = { id: number; pic?: XY; at?: LngLat; guess?: 'pic' | 'at' }
/** A photo of a good map gains nothing from more than ten; one that is drawn freely gets better with every one. */
const MOST = 40
const SHAPE = -1
const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

type Bounds = [number, number, number, number]
const boundsOf = ([w, n, e, s]: Bounds): maplibregl.LngLatBoundsLike => [fromWorld([w, s]), fromWorld([e, n])]

/** A map with numbered pins that can be dragged. */
function Pane({ start, style, pins, chosen, onTap, onMove, onChoose, onMap, label, hidden, children }: { start: { bounds?: maplibregl.LngLatBoundsLike; center?: LngLat; zoom?: number }; style: () => maplibregl.StyleSpecification; pins: { id: number; n: number; at: LngLat; guess?: boolean }[]; chosen: number; onTap: (at: LngLat) => void; onMove: (id: number, at: LngLat) => void; onChoose: (id: number) => void; onMap: (map: maplibregl.Map) => (() => void) | void; label: string; hidden?: boolean; children?: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null), [map, setMap] = useState<maplibregl.Map | null>(null)
  const live = useRef({ onTap, onMove, onChoose, onMap })
  useEffect(() => {
    live.current = { onTap, onMove, onChoose, onMap }
  })
  useEffect(() => {
    const map = new maplibregl.Map({
      trackResize: false,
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
    const offSize = followSize(map)
    return () => {
      off?.()
      offSize()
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
    for (const { id, n, at, guess } of pins) {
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
      el.setAttribute('aria-label', tr('sheetEditor.marker-n', { n }))
      el.classList.toggle('is-chosen', id === chosen)
      el.classList.toggle('is-guess', !!guess)
    }
  }, [map, pins, chosen])
  useEffect(() => {
    const all = markers.current
    return () => all.clear()
  }, [map])

  return (
    <div className={cn('relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-2xl bg-background ring-1 ring-black/10 dark:ring-white/10', hidden && 'hidden')} role="group" aria-label={label}>
      <div className="absolute inset-0">
        <div ref={box} className="size-full" />
      </div>
      {children}
    </div>
  )
}

/** So much bigger the picture is in the glass. */
const CLOSER = 2.5
/** So far (percent) the outline may reach over the board or sheet that was found. */
const OVER = 6

/** What a marker is for. */
const HINTS = [
  tr('sheetEditor.hint-1'),
  tr('sheetEditor.hint-2'),
  tr('sheetEditor.hint-3'),
  tr('sheetEditor.hint-4'),
  tr('sheetEditor.hint-5'),
]

const seen = (el: HTMLElement | null) => el?.scrollIntoView({ block: 'nearest', inline: 'nearest' })

export default function SheetEditor({ m, onClose }: { m: Media; onClose: () => void }) {
  const sheet = m.props.sheet, pdf = isPdf(m)
  const [page, setPage] = useState(sheet?.page ?? 1)
  /** of a PDF: width by height of each page */
  const [pages, setPages] = useState<number[] | null>(null), [failed, setFailed] = useState(false)
  useEffect(() => {
    if (!pdf) return
    let alive = true
    mediaFile(m).then(pdfPages).then((all) => alive && setPages(all), () => alive && setFailed(true))
    return () => void (alive = false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.id])
  const shown = pdf ? { page, count: pages?.length ?? 1, onPage: setPage } : undefined
  return (
    <SheetDialog onOpenChange={(o) => !o && onClose()} label={tr('sheetEditor.title')} foot className="sm:max-w-[min(80rem,calc(100vw-22rem))]">
      {pdf && !pages ? (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex h-16 shrink-0 items-center px-3">
            <RoundButton title={tr('common.cancel')} onClick={onClose}>
              <X className="size-5" />
            </RoundButton>
          </div>
          <div className="flex flex-1 items-center justify-center px-6 pb-16 text-center text-sm text-muted-foreground">{failed ? tr('common.file-missing') : <Loader className="size-6 animate-spin" />}</div>
        </div>
      ) : (
        <Steps key={page} m={m} ratio={pages?.[page - 1] ?? ratioOf(m, sheet)} before={!pdf || page === (sheet?.page ?? 1) ? sheet : undefined} pdf={shown} onClose={onClose} />
      )}
    </SheetDialog>
  )
}

type Pdf = { page: number; count: number; onPage: (page: number) => void }
function Steps({ m, ratio, before, pdf, onClose }: { m: Media; ratio: number; before?: Sheet; pdf?: Pdf; onClose: () => void }) {
  const { user, compact } = useApp(), page = pdf?.page
  const [pins, setPins] = useState<Pin[]>(() => (before?.points ?? []).map((p, id) => ({ id, pic: [p.x, p.y], at: p.at })))
  const [area, setArea] = useState<XY[]>(() => before?.area ?? WHOLE)
  /** the outline, or which marker */
  const [step, setStep] = useState(SHAPE)
  const [corner, setCorner] = useState(-1)
  const [preview, setPreview] = useState(true)
  const next = useRef(pins.length)
  /** how the board or sheet lies in the photo, and whether the picture is straightened by that */
  const [paper, setPaper] = useState<Paper | undefined>(before?.paper), [straight, setStraight] = useState(true), used = straight ? paper : undefined
  const flat = useMemo(() => flatWay(ratio, used), [ratio, used])
  const [first] = useState({ pins, area, paper })
  /** how much of the world one percent of the picture is, as long as only one marker says anything */
  const [rough, setRough] = useState(0)

  const sheetOf = (some: Pin[]): Sheet => ({ ...(pdf && { page: pdf.page, ratio }), points: some.flatMap(({ pic, at, guess }) => (pic && at && !guess ? [{ x: round(pic[0], 2), y: round(pic[1], 2), at: [round(at[0], 6), round(at[1], 6)] as LngLat }] : [])), area: area.map(([x, y]) => [round(x, 2), round(y, 2)]), ...(used && { paper: used }) })
  /** With one marker only: north is up, and it is about as big as the map shows. */
  const guessed = (s: Sheet): Sheet => {
    if (s.points.length !== 1 || !rough) return s
    const [p] = s.points, [x, y] = toWorld(p.at), [u, v] = flat.on([p.x, p.y]), beside = flat.off([u + 30, v])
    return { ...s, points: [p, { x: beside[0], y: beside[1], at: fromWorld([x + 30 * rough, y]) }] }
  }
  const sheet = useMemo(() => sheetOf(pins), [pins, area, used]) // eslint-disable-line react-hooks/exhaustive-deps
  const fit = fitOf(sheet, ratio)
  const lies = useMemo(() => guessed(sheet), [sheet, rough]) // eslint-disable-line react-hooks/exhaustive-deps
  const pin = pins[step] as Pin | undefined, full = !!pin?.pic && !!pin.at && !pin.guess

  const go = (to: number) => {
    setCorner(-1)
    // half a marker says nothing
    const kept = pins.filter((p, i) => i === to || (p.pic && p.at && !p.guess)), chosen = pins[to]
    const all = to === SHAPE || chosen ? kept : [...kept, { id: next.current++ }]
    if (to === 1 && world && sheetOf(kept).points.length === 1) {
      const b = world.getBounds()
      setRough(((toWorld([b.getEast(), 0])[0] - toWorld([b.getWest(), 0])[0]) * 0.7) / 100)
    }
    if (all.length !== pins.length || chosen === undefined) setPins(all)
    setStep(to === SHAPE ? SHAPE : chosen ? all.indexOf(chosen) : all.length - 1)
  }
  /** One side of the marker of this step; the other one is guessed from the markers before. */
  const put = (id: number, p: { pic: XY } | { at: LngLat }) =>
    setPins((all) => {
      const old = all.find((x) => x.id === id)
      if (!old) return all
      const side = 'pic' in p ? 'pic' : 'at', other = side === 'pic' ? 'at' : 'pic'
      const now: Pin = { ...old, ...p, guess: old.guess === side ? undefined : old.guess }
      if (!now[other] || now.guess === other) {
        const known = fitOf(guessed(sheetOf(all.filter((x) => x.id !== id))), ratio)
        if (known && 'pic' in p) now.at = fromWorld(known.to(p.pic))
        else if (known && 'at' in p) now.pic = known.from(toWorld(p.at)).map((v) => Math.min(100, Math.max(0, v))) as XY
        if (known) now.guess = other
      }
      return all.map((x) => (x.id === id ? now : x))
    })
  const tap = (p: { pic: XY } | { at: LngLat }) => pin && put(pin.id, p)
  const choose = (id: number) => {
    const i = pins.findIndex((p) => p.id === id)
    if (i !== step) go(i)
  }
  const remove = () => {
    const all = pins.filter((_, i) => i !== step)
    setPins(all.length ? all : [{ id: next.current++ }])
    setStep(Math.max(0, Math.min(step, all.length - 1)))
  }
  const save = () => {
    // only looked at: it stays one that a device found
    if (pins !== first.pins || area !== first.area || used !== first.paper) patchMedia(m.id, { by: user, props: { sheet: { ...sheet, area: area === WHOLE ? undefined : sheet.area }, sheetBy: SHEET_VERSION } })
    onClose()
  }

  // ---- finding the edge: the photo stays with a worker as long as this is open
  const bench = useRef<Promise<PaperBench | null> | null>(null), search = useRef(0)
  useEffect(
    () => () => {
      search.current = -1
      void bench.current?.then((b) => b?.stop(), () => {})
      bench.current = null
    },
    [],
  )
  /** `near`: its corners as somebody put them. Undefined: nothing found, or something newer came in between. */
  const look = async (near?: XY[]): Promise<FoundMap | { area: XY[]; paper?: undefined } | undefined> => {
    const n = ++search.current
    const found = await (bench.current ??= paperBench(m)).then((b) => b?.findMap(near as Corners | undefined)).catch(() => undefined)
    const area = found || near || search.current !== n ? undefined : await cutSheet(m).catch(() => undefined)
    return search.current === n ? (found ?? (area && { area })) : undefined
  }
  // a first outline, as long as nobody made one; what is on the page of a PDF is no board in a landscape
  const known = !!before || !!pdf, touched = useRef(known), [cutting, setCutting] = useState(!known)
  const shape = (next: XY[]) => {
    touched.current = true
    search.current++
    setCutting(false)
    setArea(next)
    if (pdf || (paper && next.every((p) => flatWay(ratio, paper).on(p).every((v) => v > -OVER && v < 100 + OVER)))) return
    // not what was found: the corners themselves say how it is seen
    setPaper(undefined)
    if (next !== WHOLE && next.length === 4) void look(next).then((found) => found?.paper && setPaper(found.paper))
  }
  /** Looks for the edge, around the outline if somebody changed it. */
  const find = async (near?: XY[]) => {
    setCutting(true)
    const n = search.current + 1, found = await look(near)
    if (search.current !== n) return
    setCutting(false)
    if (!found) return
    setArea(found.area)
    setPaper(found.paper)
  }
  useEffect(() => {
    if (!touched.current) void find()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // ---- the picture, with the outline of what is the map
  const [table, setTable] = useState<maplibregl.Map | null>(null), [world, setWorld] = useState<maplibregl.Map | null>(null)
  const shaping = step === SHAPE
  /** the outline is set on the photo as it is, markers on what was made of it */
  const view = shaping ? undefined : used, seenAs = useMemo(() => flatWay(ratio, view), [ratio, view])
  const toTable = (p: XY) => onTable(seenAs.on(p), seenAs.ratio), fromTable = (at: LngLat) => seenAs.off(offTable(at, seenAs.ratio))
  /** the point of the outline that is pulled (percent), and how wide the picture is on the screen */
  const [held, setHeld] = useState<{ at: XY; wide: number } | null>(null), src = useAnySrc(pdf ? undefined : m, 1600)
  useEffect(() => {
    const one = table && flatOf(m, ratio, page, view)
    if (one) showSheets(table, [one], { before: 'rest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, m.id, ratio, page, view])
  useEffect(() => {
    if (!table) return
    const ring = (ps: XY[], to = toTable) => [...ps, ps[0]].map(to)
    const rim = (ps: XY[]) => {
      const line = ring(rimOf(ps, ratio, used)), data = (type: string, coordinates: LngLat[][]) => (table.getSource(type) as GeoJSONSource | undefined)?.setData({ type: 'Polygon', coordinates } as Polygon)
      data('rim', [line])
      data('rest', [ring([[-900, -900], [1000, -900], [1000, 1000], [-900, 1000]], (p) => onTable(p, seenAs.ratio)), line])
    }
    rim(area)
    if (!shaping) return
    const handle = (at: XY, label: string, className: string, moved: (at: XY) => XY[], onTap?: () => void) => {
      const el = document.createElement('div')
      el.className = className
      el.setAttribute('aria-label', label)
      el.addEventListener('click', (e) => {
        e.stopPropagation()
        onTap?.()
      })
      const marker = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(onTable(at, ratio)).addTo(table)
      const here = () => offTable([marker.getLngLat().lng, marker.getLngLat().lat], ratio)
      marker.on('drag', () => {
        const at = here()
        rim(moved(at))
        setHeld({ at, wide: table.project(onTable([100, 0], ratio)).x - table.project(onTable([0, 0], ratio)).x })
      })
      marker.on('dragend', () => {
        setHeld(null)
        // only one was taken away or moved: that stays chosen
        setCorner(-1)
        shape(moved(here()))
      })
      return marker
    }
    const all = [
      ...area.map((p, i) => handle(p, tr('sheetEditor.outline-point'), cn('sheet-corner', i === corner && 'is-chosen'), (at) => area.map((q, j) => (j === i ? at : q)), () => setCorner(i === corner ? -1 : i))),
      // between two of them: becomes one of its own when it is pulled
      ...area.map((p, i) => {
        const q = area[(i + 1) % area.length], a = flat.on(p), b = flat.on(q), mid = flat.off([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]), more = (at: XY) => [...area.slice(0, i + 1), at, ...area.slice(i + 1)]
        return handle(mid, tr('sheetEditor.point-add'), 'sheet-corner is-between', more, () => shape(more(mid)))
      }),
    ]
    return () => all.forEach((c) => c.remove())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [table, area, ratio, shaping, corner, used])

  // markers only stand on the map in the picture: that is seen big
  const was = useRef({ shaping, view })
  useEffect(() => {
    if (!table || (was.current.shaping === shaping && was.current.view === view)) return
    was.current = { shaping, view }
    // the other map just came or went next to it
    table.resize()
    table.fitBounds(boundsOnTable(shaping ? WHOLE : area.map(seenAs.on), seenAs.ratio), { padding: 24, duration: 400 })
  }, [table, shaping, area, view, seenAs])

  // ---- the map, with the picture on it as it would lie
  useEffect(() => {
    if (!world) return
    const one = preview && laid(m, lies)
    showSheets(world, one ? [one] : [], { opacity: 0.65 })
  }, [world, preview, lies, m])

  // ---- the first marker at one's own place
  const where = useWhere(), [wantsHere, setWantsHere] = useState(false), pinId = pin?.id
  useEffect(() => (wantsHere ? follow() : undefined), [wantsHere])
  const setAt = (at: LngLat) => {
    if (pinId === undefined) return
    put(pinId, { at })
    world?.easeTo({ center: at, zoom: Math.max(world.getZoom(), 13), duration: 600 })
  }
  useEffect(() => {
    if (!wantsHere || !where.at) return
    setAt(where.at)
    setWantsHere(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wantsHere, where.at])

  const geo = parseGeo(m.props.geo ?? ''), camera = useUi.getState().mapCamera, one = pins.find((p) => p.at)?.at
  const pill = cn('pointer-events-none absolute top-2 left-1/2 z-10 h-9 max-w-[calc(100%-1rem)] -translate-x-1/2 px-4 text-sm font-medium whitespace-nowrap')
  const tool = cn('h-10 min-w-10 gap-2 text-sm font-medium [&_svg]:size-5')
  const chip = 'flex size-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold tabular-nums transition-colors [&_svg]:size-4.5'
  const chosen = 'bg-blue-600 text-white', quiet = 'bg-foreground/[0.07] hover:bg-foreground/[0.12]'
  const straightWord = straight ? tr('sheetEditor.as-in-photo') : tr('sheetEditor.straighten')
  const many = pins.filter((p) => p.pic && p.at && !p.guess).length
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-16 shrink-0 items-center gap-2 px-3">
        <RoundButton title={tr('common.cancel')} onClick={onClose}>
          <X className="size-5" />
        </RoundButton>
        <nav aria-label={tr('sheetEditor.steps')} className="flex min-w-0 flex-1 items-center justify-center-safe gap-1.5 overflow-x-auto p-0.5 [scrollbar-width:none]">
          <button className={cn(chip, shaping ? chosen : quiet)} title={tr('sheetEditor.outline')} aria-label={tr('sheetEditor.outline')} aria-current={shaping ? 'step' : undefined} onClick={() => go(SHAPE)}>
            <Crop />
          </button>
          <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          {(pins.length ? pins : [undefined]).map((p, i) => (
            <button key={p?.id ?? 'first'} className={cn(chip, i === step ? chosen : quiet)} title={tr('sheetEditor.marker-n', { n: i + 1 })} aria-label={tr('sheetEditor.step-marker', { x: i + 1 })} aria-current={i === step ? 'step' : undefined} ref={i === step ? seen : undefined} onClick={() => go(i)}>
              {i + 1}
            </button>
          ))}
        </nav>
        <HelpButton id="map-sheets" size="lg" />
      </div>
      <p className="min-h-13 px-6 pb-2 text-center text-sm text-balance text-muted-foreground">
        <b className="block text-base font-semibold text-foreground">{shaping ? tr('sheetEditor.outline-title') : tr('sheetEditor.marker-n', { n: step + 1 })}</b>
        {shaping ? tr('sheetEditor.outline-hint') : used && (step === 2 || step === 3) ? tr('sheetEditor.hint-straight') : HINTS[Math.min(step, HINTS.length - 1)]}
      </p>
      <div className="flex min-h-0 flex-1 flex-col gap-2 px-2 sm:flex-row">
        <Pane
          label={tr('sheetEditor.picture')}
          start={{ bounds: boundsOnTable(WHOLE, ratio) }}
          style={() => ({
            version: 8,
            sources: Object.fromEntries(['rim', 'rest'].map((id) => [id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } }])),
            layers: [
              { id: 'rest', type: 'fill', source: 'rest', paint: { 'fill-color': '#000', 'fill-opacity': 0.45, 'fill-antialias': false } },
              { id: 'rim', type: 'line', source: 'rim', layout: { 'line-join': 'round' }, paint: { 'line-color': '#0a84ff', 'line-width': 2 } },
            ],
          })}
          onMap={(map) => {
            setTable(map)
            return () => setTable(null)
          }}
          pins={shaping ? [] : pins.flatMap((p, i) => (p.pic ? [{ id: p.id, n: i + 1, at: toTable(p.pic), guess: p.guess === 'pic' }] : []))}
          chosen={pin?.id ?? -1}
          onChoose={choose}
          onTap={(at) => (shaping ? setCorner(-1) : tap({ pic: fromTable(at) }))}
          onMove={(id, at) => put(id, { pic: fromTable(at) })}
        >
          {!shaping && !pin?.pic && <GlassGroup className={pill}>{tr('sheetEditor.marker-tap', { x: step + 1 })}</GlassGroup>}
          {!shaping && pin?.guess === 'pic' && <GlassGroup className={pill}>{tr('sheetEditor.marker-drag', { x: step + 1 })}</GlassGroup>}
          {shaping && cutting && (
            <GlassGroup className={cn(pill, 'gap-2')}>
              <Loader className="size-4 animate-spin" /> {tr('common.edge-searching')}
            </GlassGroup>
          )}
          {shaping && pdf && pdf.count > 1 && (
            <GlassGroup className="absolute bottom-2 left-2 z-10 h-10 text-sm font-medium tabular-nums [&>button]:flex [&>button]:size-10 [&>button]:items-center [&>button]:justify-center [&>button:disabled]:opacity-30 [&_svg]:size-5">
              <button title={tr('sheetEditor.page-previous')} aria-label={tr('sheetEditor.page-previous')} disabled={pdf.page < 2} onClick={() => pdf.onPage(pdf.page - 1)}>
                <ChevronLeft />
              </button>
              {tr('sheetEditor.page-of', { page: pdf.page, count: pdf.count })}
              <button title={tr('sheetEditor.page-next')} aria-label={tr('sheetEditor.page-next')} disabled={pdf.page >= pdf.count} onClick={() => pdf.onPage(pdf.page + 1)}>
                <ChevronRight />
              </button>
            </GlassGroup>
          )}
          {held && src && <Glass src={src} at={held.at} w={held.wide * CLOSER} h={(held.wide * CLOSER) / ratio} />}
          <div className="absolute right-2 bottom-2 z-10 flex gap-2">
            {shaping && corner >= 0 && area.length > 3 && (
              <GlassButton className={cn(tool, 'px-4 text-destructive')} onClick={() => (setCorner(-1), shape(area.filter((_, i) => i !== corner)))}>
                <Trash /> {tr('sheetEditor.point-remove')}
              </GlassButton>
            )}
            {shaping && !pdf && (
              <GlassButton className={tool} title={tr('common.edge-find')} aria-label={tr('common.edge-find')} disabled={cutting} onClick={() => (setCorner(-1), void find(area !== first.area && area !== WHOLE && area.length === 4 ? area : undefined))}>
                <Sparkles />
              </GlassButton>
            )}
            {!shaping && paper && (
              <GlassButton className={cn(tool, !compact && 'px-4')} title={straightWord} aria-label={straightWord} onClick={() => setStraight(!straight)}>
                <Warp /> {!compact && straightWord}
              </GlassButton>
            )}
            {shaping && area !== WHOLE && (
              <GlassButton className={tool} title={tr('common.whole-picture')} aria-label={tr('common.whole-picture')} onClick={() => (setCorner(-1), shape(WHOLE))}>
                <Maximize />
              </GlassButton>
            )}
            {!shaping && (pins.length > 1 || pin?.pic || pin?.at) && (
              <GlassButton className={cn(tool, 'text-destructive')} title={tr('sheetEditor.marker-remove', { n: step + 1 })} aria-label={tr('sheetEditor.marker-remove', { n: step + 1 })} onClick={remove}>
                <Trash />
              </GlassButton>
            )}
          </div>
        </Pane>
        <Pane
          label={tr('common.map')}
          hidden={shaping}
          start={fit ? { bounds: boundsOf(fit.box) } : geo || one ? { center: one ?? geo, zoom: 13 } : { center: camera?.center ?? [10, 51], zoom: camera?.zoom ?? 5 }}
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
          pins={pins.flatMap((p, i) => (p.at ? [{ id: p.id, n: i + 1, at: p.at, guess: p.guess === 'at' }] : []))}
          chosen={pin?.id ?? -1}
          onChoose={choose}
          onTap={(at) => tap({ at })}
          onMove={(id, at) => put(id, { at })}
        >
          {!shaping && !pin?.at && <GlassGroup className={pill}>{tr('sheetEditor.marker-tap', { x: step + 1 })}</GlassGroup>}
          {!shaping && pin?.guess === 'at' && <GlassGroup className={pill}>{tr('sheetEditor.marker-drag', { x: step + 1 })}</GlassGroup>}
          {step === 0 && !pin?.at && (
            <div className="absolute inset-x-2 bottom-2 z-10 flex flex-wrap justify-center gap-2">
              {geo && (
                <GlassButton className={cn(tool, 'px-4')} onClick={() => setAt(geo)}>
                  <MapPin /> {tr('sheetEditor.at-photo-place')}
                </GlassButton>
              )}
              <GlassButton className={cn(tool, 'px-4')} disabled={where.state === 'denied'} onClick={() => setWantsHere(true)}>
                {wantsHere && where.state === 'asking' ? <Loader className="animate-spin" /> : <LocateFixed />} {where.state === 'denied' ? tr('common.location-denied') : tr('sheetEditor.at-my-location')}
              </GlassButton>
            </div>
          )}
          {lies.points.length > 1 && (
            <GlassButton className={cn(tool, 'absolute right-2 bottom-2 z-10')} title={preview ? tr('sheetEditor.picture-hide') : tr('sheetEditor.picture-show')} aria-label={preview ? tr('sheetEditor.picture-hide') : tr('sheetEditor.picture-show')} onClick={() => setPreview(!preview)}>
              {preview ? <Eye /> : <EyeOff />}
            </GlassButton>
          )}
        </Pane>
      </div>
      <div className="flex h-15 shrink-0 items-center gap-2 px-3">
        <span className="flex-1" />
        {step > SHAPE && (
          <RoundButton title={tr('common.back')} onClick={() => go(step - 1)}>
            <ChevronLeft className="size-5" />
          </RoundButton>
        )}
        {step < pins.length - 1 || step < 1 ? (
          <Button className={cn('h-10 rounded-full px-5', !fit && 'bg-blue-600 text-white hover:bg-blue-600/90')} variant={fit ? 'secondary' : 'default'} disabled={step === 0 && !full} onClick={() => go(step + 1)}>
            {tr('common.next')}
          </Button>
        ) : (
          pins.length < MOST && (
            <Button variant="secondary" className="h-10 rounded-full bg-background px-4 shadow-xs" disabled={!full} onClick={() => go(pins.length)}>
              <Plus /> {tr('sheetEditor.marker')}
            </Button>
          )
        )}
        {(many > 1 || step > 0) && (
          <Button className={cn('h-10 rounded-full px-5', appleGreen)} title={tr('common.done')} disabled={!fit} onClick={save}>
            <Check bold /> {tr('common.done')}
          </Button>
        )}
      </div>
    </div>
  )
}
