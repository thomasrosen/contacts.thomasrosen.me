import { GlassGroup } from '@/components/glass/GlassButton'
import { number, tr } from '@/i18n'
import { IconButton } from '@/components/IconButton'
import { useVirtualizer } from '@tanstack/react-virtual'
import { CircleX, MapPinPlus, Search } from '@/components/icons'
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useApp, type Selection } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { LABEL_H, stopsOf } from '@/lib/floating'
import { cn } from '@/lib/utils'
import { useGeoVersion } from '@/model/geoCache'
import type { LngLat } from '@/model/geoData'
import { placeSpot } from '@/model/geoPeople'
import { sortTime, type Media } from '@/model/media'
import { monthTitle } from '@/model/mediaFilter'
import { photos } from '@/model/documents'
import { useMediaVersion } from '@/model/mediaStore'
import { collator, displayName, kindOf } from '@/model/ops'
import { allPlaces, createPlace, parseGeo, partsText, placeTitle } from '@/model/places'
import { signMark } from '@/model/sign'
import { KIND } from '@/model/schema'
import { selectionKey, useUi } from '@/state/ui'
import { FloatingLabel, FloatingLabels } from './FloatingLabel'
import { requestMapCamera } from './mapCamera'
import { MediaCrop } from './photo/MediaView'
import { useAllPicks } from './picks'
import { PlaceSign } from './PlaceSign'

type Entry = { key: string; title: string; sub: string; town: string; mark: string; open: Selection; at?: LngLat }
type Suggestion = { key: string; at: LngLat; photos: Media[] }
type Row = { k: 'head'; title: string } | { k: 'place'; e: Entry } | { k: 'photos'; s: Suggestion }

const NO_TOWN = tr('common.no-address')
/** Photos taken this close together (about 500 m), and at least this many, are a place worth keeping. */
const CELL = 0.005, FEW = 3, MOST = 5

/** Where many photos were taken without a place anywhere near. */
function suggestions(known: LngLat[]): Suggestion[] {
  const cell = ([x, y]: LngLat) => [Math.round(x / CELL), Math.round(y / CELL)] as const
  const taken = new Set(known.flatMap((at) => {
    const [x, y] = cell(at)
    return [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dy) => `${x + dx},${y + dy}`))
  }))
  const by = new Map<string, Suggestion>()
  for (const m of photos()) {
    const at = m.props.geo && parseGeo(m.props.geo)
    if (!at) continue
    const key = cell(at).join()
    if (taken.has(key)) continue
    const s = by.get(key)
    if (s) s.photos.push(m)
    else by.set(key, { key, at, photos: [m] })
  }
  return [...by.values()]
    .filter((s) => s.photos.length >= FEW)
    .sort((a, b) => b.photos.length - a.photos.length)
    .slice(0, MOST)
    .map((s) => {
      const photos = s.photos.sort((a, b) => sortTime(b) - sortTime(a)), mid = photos.map((m) => parseGeo(m.props.geo!)!)
      return { ...s, photos, at: [0, 1].map((i) => mid.reduce((sum, p) => sum + p[i], 0) / mid.length) as LngLat }
    })
}

function useRows(query: string) {
  const { doc } = useApp()
  const version = useDocVersion(doc, { throttleMs: 1000 }), geo = useGeoVersion(), media = useMediaVersion()
  const all = useMemo(() => {
    const entries = allPlaces(doc).map((p): Entry => {
      const orgs = p.here.filter((e) => kindOf(e.t) === KIND.org), title = placeTitle(p)
      const names = [...new Map(p.here.map((e) => [e.id, displayName(e.t)])).values()].filter((n) => n !== title)
      return {
        key: p.key,
        title,
        sub: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ` +${names.length - 2}` : '') : p.name ? partsText(p.parts).replace(/\s*\n\s*/g, ', ') : '',
        town: p.parts.locality?.trim() || NO_TOWN,
        mark: orgs.map((o) => signMark(doc, o.t)).find(Boolean) ?? '',
        open: p.place ? { kind: 'place', id: p.place.id } : { kind: 'adr', facet: 'streetAddress', parts: p.parts },
        at: placeSpot(p.place ?? p).center,
      }
    })
    entries.sort((a, b) => Number(a.town === NO_TOWN) - Number(b.town === NO_TOWN) || collator.compare(a.town, b.town) || collator.compare(a.title, b.title))
    return entries
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, geo])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const found = useMemo(() => suggestions(all.flatMap((e) => (e.at ? [e.at] : []))), [all, media])
  const rows = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean), out: Row[] = []
    if (!words.length && found.length) out.push({ k: 'head', title: tr('common.suggestions') }, ...found.map((s): Row => ({ k: 'photos', s })))
    let town = ''
    for (const e of all) {
      const text = `${e.title} ${e.sub} ${e.town}`.toLowerCase()
      if (!words.every((w) => text.includes(w))) continue
      if (e.town !== town) out.push({ k: 'head', title: (town = e.town) })
      out.push({ k: 'place', e })
    }
    return out
  }, [all, found, query])
  return { rows, count: all.length }
}

const ROW = 54
/** Where the name of a town stands: where the pictures begin. */
const townPlace = () => 'ml-3.5'

/** All places there are, by town, and spots that could become one. A tap shows it on the map. */
function Places({ query, top, className }: { query: string; top?: ReactNode; className?: string }) {
  const { doc, user, compact, selection } = useApp()
  const { rows } = useRows(query)
  const box = useRef<HTMLDivElement>(null)
  const list = useVirtualizer({ count: rows.length, getScrollElement: () => box.current, estimateSize: (i) => (rows[i].k === 'head' ? LABEL_H : ROW), overscan: 12 })
  const { starts, lanes } = useMemo(() => {
    let y = 0
    const starts = rows.map((r) => (y += r.k === 'head' ? LABEL_H : ROW) - (r.k === 'head' ? LABEL_H : ROW))
    return { starts, lanes: [stopsOf(rows.map((r, i) => ({ start: starts[i], mark: r.k === 'head' ? r.title : undefined }))).marks] }
  }, [rows])
  // what stands above the list scrolls away with it: that much later the first town floats
  const over = useRef<HTMLDivElement>(null), [lead, setLead] = useState(0), [at, setAt] = useState(-1)
  useLayoutEffect(() => {
    const el = over.current!, ro = new ResizeObserver(() => setLead(-el.offsetHeight))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  useAllPicks(box, () => rows.flatMap((r) => (r.k === 'place' && r.e.open.kind === 'place' ? [r.e.open.id] : [])))
  const openKey = selectionKey(selection)
  const show = (at: LngLat | undefined, open?: Selection) => {
    if (at) requestMapCamera({ center: at, zoom: 16 })
    const ui = useUi.getState()
    // phone: the list lies one level above the map
    if (compact) return ui.go({ view: 'map', panel: open ? [open] : [] })
    if (open) ui.open(open)
  }
  return (
    <div ref={box} className={cn('min-h-0 flex-1 overflow-y-auto overscroll-contain', className)}>
      <div className="sticky top-0 z-10 h-0">
        <FloatingLabels box={box} lanes={lanes} starts={starts} lead={lead} onRow={setAt} className={townPlace} />
      </div>
      <div ref={over} className="flow-root">{top}</div>
      {!rows.length && <p className="px-4 py-10 text-center text-sm text-muted-foreground">{query ? tr('common.no-results') : tr('placesList.empty')}</p>}
      <div className="relative" style={{ height: list.getTotalSize() }}>
        {list.getVirtualItems().map((v) => {
          const row = rows[v.index], style = { height: v.size, transform: `translateY(${v.start}px)` }
          if (row.k === 'head')
            return v.index > at && <FloatingLabel key={v.key} plain text={row.title} className={cn('absolute top-0 left-0', townPlace())} style={{ transform: `translateY(${v.start}px)` }} />
          const open = row.k === 'place' && selectionKey(row.e.open) === openKey
          return (
            <div key={v.key} data-pick={row.k === 'place' && row.e.open.kind === 'place' ? row.e.open.id : undefined} className={cn('absolute inset-x-1.5 top-0 flex items-center rounded-lg', open ? 'bg-blue-600 text-white' : 'hover:bg-sidebar-accent')} style={style}>
              <button className="flex h-full min-w-0 flex-1 items-center gap-3 px-2 text-left text-base" onClick={() => (row.k === 'place' ? show(row.e.at, row.e.open) : show(row.s.at))}>
                {row.k === 'place' ? <PlaceSign id={row.e.open.kind === 'place' ? row.e.open.id : undefined} mark={row.e.mark} size={38} /> : <MediaCrop m={row.s.photos[0]} size={38} className="size-[38px] shrink-0 rounded-lg" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{row.k === 'place' ? row.e.title : tr('places.n-photos', { n: number(row.s.photos.length) })}</span>
                  {(row.k === 'photos' || row.e.sub) && <span className={cn('block truncate text-xs', open ? 'text-white/80' : 'text-muted-foreground')}>{row.k === 'place' ? row.e.sub : monthTitle(row.s.photos[0])}</span>}
                </span>
              </button>
              {row.k === 'photos' && (
                <IconButton size="lg" className="mr-1 text-primary" title={tr('placesList.save-as-place')} onClick={() => show(row.s.at, { kind: 'place', id: createPlace(doc, user, { geo: row.s.at }) })}>
                  <MapPinPlus className="size-5" />
                </IconButton>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function Field({ query, onChange, flat, className }: { /** in a page, not above it */ flat?: boolean; query: string; onChange: (q: string) => void; className?: string }) {
  return (
    <GlassGroup as="label" flat={flat} className={cn('h-11 gap-2 pr-1.5 pl-3.5', className)}>
      <Search className="size-4.5 shrink-0 text-muted-foreground" />
      <input className="h-full min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" placeholder={tr('common.search')} aria-label={tr('placesList.search')} enterKeyHint="search" autoComplete="off" value={query} onChange={(e) => onChange(e.target.value)} />
      {query && (
        <button className="flex size-8 shrink-0 items-center justify-center text-muted-foreground" title={tr('common.clear-search')} aria-label={tr('common.clear-search')} onClick={() => onChange('')}>
          <CircleX filled className="size-[18px] text-muted-foreground/40" />
        </button>
      )}
    </GlassGroup>
  )
}

/** Phone: a page above the map. */
export function PlacesList() {
  const [query, setQuery] = useState('')
  return <Places query={query} className="absolute! inset-0 pt-(--head) pb-[calc(var(--safe-b)+5rem)]" top={<Field query={query} onChange={setQuery} flat className="mx-3 mb-1" />} />
}
