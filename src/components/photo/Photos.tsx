import { Images, Loader2, RectangleHorizontal, Square, TriangleAlert } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useMediaSrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { LOOSE, type Token } from '@/model/filter'
import { isPicture, mediaKind, TRASH_DAYS, type Media, type Shape } from '@/model/media'
import { filteredMedia, isLoose, monthTitle } from '@/model/mediaFilter'
import { library, uploadOf, useMediaVersion } from '@/model/mediaStore'
import { collator, displayName, getThing, isDeleted, kindOf, resolveWho } from '@/model/ops'
import { KIND } from '@/model/schema'
import { wordSearch } from '@/model/events'
import { throttledSave, useUi } from '@/state/ui'
import { SwitchRow } from '../calendar/setting-row'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { floatSurface, roundButton } from '../MainViewSwitch'
import { addFiles, pickPhotos } from '../pickPhotos'
import { FilterGroup, FilterOptions } from '../Search'
import { FileIcon, fileType, MediaCrop } from './MediaView'
import { setReveal, showPhoto } from './open'

/** The photos the view shows now, also what the open one is paged through with. */
export function usePhotos(): Media[] {
  const { doc, filter, view } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => filteredMedia(doc, filter, view === 'trash' ? library().trash : library().live), [doc, filter, view, version, media])
}

/** Who is chosen in the search: new photos show them. */
const chosenOn = (tokens: Token[]) => tokens.filter((t) => t.k === 'thing').map((t) => t.id)

/** All photos and files edge to edge, the newest first, or the albums. Files can be dropped anywhere. */
export function Photos() {
  const { doc, user, filter } = useApp()
  const page = useUi((u) => u.photoPage)
  const zone = useId(), over = useDragOver(zone)
  const things = chosenOn(filter.tokens).filter((id) => ([KIND.person, KIND.org, KIND.place] as string[]).includes(kindOf(getThing(doc, id))))
  const onDrag = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer) || !e.currentTarget.contains(e.target as Node)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, 'other')
  }
  return (
    <div
      className="absolute inset-0 bg-background"
      onDragEnter={onDrag}
      onDragOver={onDrag}
      onDrop={(e) => {
        if (!hasFiles(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        dragEnd()
        void addFiles([...e.dataTransfer.files], user, things)
      }}
    >
      <h1 className="sr-only">Fotos</h1>
      {page === 'albums' ? <Albums /> : <Grid things={things} />}
      <DropFrame label={over ? 'Hier fallen lassen' : ''} icon={<Images />} className="z-30" />
    </div>
  )
}

/** All photos, or the albums. */
function PageSwitch() {
  const page = useUi((u) => u.photoPage), { set } = useUi.getState()
  return (
    <div className={cn('flex h-(--ctl) items-center rounded-full p-1 text-sm font-medium', floatSurface)} role="tablist">
      {([['all', 'Alle'], ['albums', 'Alben']] as const).map(([key, label]) => (
        <button key={key} role="tab" aria-selected={page === key} className={cn('h-full rounded-full px-4 transition-colors', page === key ? 'bg-foreground/10' : 'text-muted-foreground hover:text-foreground')} onClick={() => set({ photoPage: key })}>
          {label}
        </button>
      ))}
    </div>
  )
}

const bar = 'pointer-events-none absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] z-10 flex items-center gap-2 [&>*]:pointer-events-auto'

const saveScroll = throttledSave('photoScroll')

function Grid({ things }: { things: string[] }) {
  const { user, compact, view } = useApp()
  const photos = usePhotos()
  const fit = useUi((u) => u.photoFit)
  const box = useRef<HTMLDivElement>(null)
  const [size, setSize] = useState({ w: 0, h: 0, top: 0 })
  useLayoutEffect(() => {
    const el = box.current!
    let frame = 0
    const read = () => {
      frame = 0
      const css = getComputedStyle(el), w = el.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight)
      setSize((s) => (s.w === w && s.h === el.clientHeight && s.top === el.scrollTop ? s : { w, h: el.clientHeight, top: el.scrollTop }))
    }
    read()
    el.scrollTop = useUi.getState().photoScroll
    const onScroll = () => {
      frame ||= requestAnimationFrame(read)
      saveScroll(el.scrollTop)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    const ro = new ResizeObserver(() => (frame ||= requestAnimationFrame(read)))
    ro.observe(el)
    return () => {
      el.removeEventListener('scroll', onScroll)
      ro.disconnect()
      cancelAnimationFrame(frame)
    }
  }, [])
  const cols = Math.max(3, Math.round(size.w / (compact ? 170 : 200)))
  const gap = fit === 'cover' ? 2 : compact ? 6 : 10
  const cell = (size.w - gap * (cols - 1)) / cols, row = cell + gap
  const rows = Math.ceil(photos.length / cols)
  const from = Math.max(0, Math.floor((size.top - 600) / row)), to = Math.min(rows, Math.ceil((size.top + size.h + 600) / row))
  // under the header, so not the row that is hidden by it
  const first = photos[Math.min(photos.length - 1, Math.max(0, Math.floor((size.top + 100) / row)) * cols)]

  const state = useRef({ photos, cols, row })
  useEffect(() => {
    state.current = { photos, cols, row }
  })
  useEffect(() => {
    setReveal((id) => {
      const el = box.current, { photos, cols, row } = state.current
      const i = photos.findIndex((m) => m.id === id)
      if (!el || i < 0) return
      const top = Math.floor(i / cols) * row
      if (top < el.scrollTop || top + row > el.scrollTop + el.clientHeight) el.scrollTop = top - el.clientHeight / 2 + row / 2
    })
    return () => setReveal(null)
  }, [])

  return (
    <>
      {/* room at the end, so that the search never covers the last row */}
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pr-(--pane-r) pl-(--pane-l) [scrollbar-width:none]" data-photo-grid>
        {size.w > 0 && (
          <div className="relative" style={{ height: rows * row + (compact ? 90 : 0) }}>
            {photos.slice(from * cols, to * cols).map((m, n) => {
              const i = from * cols + n
              return <Tile key={m.id} m={m} fit={fit} style={{ left: (i % cols) * row, top: Math.floor(i / cols) * row, width: cell, height: cell }} />
            })}
          </div>
        )}
        {!photos.length && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 pr-(--pane-r) pl-(--pane-l) text-center">
            <Images className="size-12 text-muted-foreground" strokeWidth={1.25} />
            {view === 'trash' ? (
              <p className="font-medium">Der Papierkorb ist leer</p>
            ) : (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => pickPhotos(user, things)}>
                Fotos hinzufügen
              </Button>
            )}
          </div>
        )}
      </div>
      <div className={bar}>
        <PageSwitch />
        {first && <span className={cn('flex h-(--ctl) items-center rounded-full px-4 text-sm font-medium', floatSurface)}>{monthTitle(first)}</span>}
        <span className="pointer-events-none! flex-1" />
        <button className={cn(roundButton, floatSurface, 'size-(--ctl) hover:bg-sidebar-accent')} title={fit === 'cover' ? 'Ganze Bilder zeigen' : 'Quadrate füllen'} aria-label={fit === 'cover' ? 'Ganze Bilder zeigen' : 'Quadrate füllen'} onClick={() => useUi.getState().set({ photoFit: fit === 'cover' ? 'contain' : 'cover' })}>
          {fit === 'cover' ? <RectangleHorizontal className="size-5" /> : <Square className="size-5" />}
        </button>
      </div>
      <FilterOptions>
        <FilterGroup title="Fotos">
          <SwitchRow label="Ganze Bilder zeigen" checked={fit === 'contain'} onChange={(v) => useUi.getState().set({ photoFit: v ? 'contain' : 'cover' })} />
          <LooseRow />
        </FilterGroup>
      </FilterOptions>
    </>
  )
}

function LooseRow() {
  const { filter, setFilter } = useApp()
  const on = filter.tokens.some((t) => t.k === 'kind' && t.id === LOOSE)
  return <SwitchRow label="Ohne Zuordnung" checked={on} onChange={(v) => setFilter({ ...filter, tokens: [...filter.tokens.filter((t) => t.k !== 'kind' || t.id !== LOOSE), ...(v ? [{ k: 'kind' as const, id: LOOSE }] : [])] })} />
}

/** One square. The picture grows and shrinks between filling it and fitting into it. */
function Tile({ m, fit, style }: { m: Media; fit: 'cover' | 'contain'; style: React.CSSProperties }) {
  const src = useMediaSrc(m, 400, isPicture(m))
  const sent = uploadOf(m.id)
  const wide = (m.w ?? 1) / (m.h ?? 1)
  const whole = fit === 'contain' && src
  const [broken, setBroken] = useState(false)
  return (
    <button
      className="group/tile absolute flex items-center justify-center overflow-hidden bg-transparent outline-offset-[-3px]"
      style={style}
      title={m.props.title || m.name}
      onClick={(e) => showPhoto(m.id, { from: e.currentTarget.firstElementChild as HTMLElement })}
    >
      <span
        data-media={m.id}
        className={cn('relative flex items-center justify-center overflow-hidden transition-[width,height,border-radius] duration-300 ease-out', !src && 'bg-foreground/[0.06] text-muted-foreground')}
        style={{ width: whole && wide < 1 ? `${wide * 100}%` : '100%', height: whole && wide > 1 ? `${100 / wide}%` : '100%', borderRadius: whole ? 6 : 0 }}
      >
        {src && !broken ? (
          <img src={src} alt="" draggable={false} className={cn('size-full object-cover transition-opacity', m.deletedAt && 'opacity-60')} onError={() => setBroken(true)} />
        ) : isPicture(m) && !m.ready && sent === undefined ? (
          // its file is still on another device
          <Loader2 className="size-5 animate-spin opacity-50" />
        ) : isPicture(m) && m.preview === 'wait' ? (
          <Loader2 className="size-5 animate-spin opacity-50" />
        ) : (
          <span className="flex max-w-full flex-col items-center gap-2 px-2">
            {isPicture(m) ? <TriangleAlert className="size-7" strokeWidth={1.5} /> : <FileIcon m={m} className="size-9" />}
            <span className="max-w-full truncate text-xs">{m.name}</span>
          </span>
        )}
      </span>
      {mediaKind(m) !== 'image' && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">{fileType(m)}</span>}
      {m.deletedAt && <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/55 px-1.5 py-1 text-[10px] leading-none font-semibold text-white">{Math.max(1, TRASH_DAYS - Math.floor((Date.now() - m.deletedAt) / 864e5))} Tage</span>}
      {sent !== undefined && <Ring part={sent} className="absolute top-1.5 right-1.5" />}
    </button>
  )
}

/** How far an upload is. */
export function Ring({ part, className }: { part: number; className?: string }) {
  return (
    <span className={cn('flex size-6 items-center justify-center rounded-full bg-black/55', className)} title={`${Math.round(part * 100)} % hochgeladen`}>
      <svg viewBox="0 0 20 20" className="size-4 -rotate-90">
        <circle cx="10" cy="10" r="8" fill="none" stroke="rgb(255 255 255 / 0.35)" strokeWidth="3" />
        <circle cx="10" cy="10" r="8" fill="none" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${Math.max(0.04, part) * 50.3} 50.3`} className="transition-[stroke-dasharray]" />
      </svg>
    </span>
  )
}

// ---------------------------------------------------------------- albums

type Album = { token: Token; name: string; count: number; cover?: Media; shape?: Shape }

/** Everything nobody is on, and one album for each person and organisation. */
function Albums() {
  const { doc, filter } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  const { loose, groups } = useMemo(() => {
    const by = new Map<string, Album>()
    const loose: Media[] = []
    // newest first: the first picture of somebody is the cover
    for (const m of library().live) {
      if (isLoose(doc, m)) loose.push(m)
      for (const l of new Map(m.links.map((l) => [resolveWho(doc, l.thing), l])).entries()) {
        const [id, link] = l, t = getThing(doc, id)
        if (isDeleted(t) || !([KIND.person, KIND.org] as string[]).includes(kindOf(t))) continue
        const a = by.get(id)
        if (a) a.count++
        else by.set(id, { token: { k: 'thing', id }, name: displayName(t), count: 1, cover: m, shape: link.shape })
      }
    }
    const has = wordSearch(filter.query)
    const of = (kind: string) => [...by.values()].filter((a) => kindOf(getThing(doc, a.token.id)) === kind && has([a.name])).sort((a, b) => collator.compare(a.name, b.name))
    return { loose, groups: [['Personen', of(KIND.person)], ['Organisationen', of(KIND.org)]] as [string, Album[]][] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, media, filter.query])
  return (
    <>
      <div className="h-full overflow-y-auto overscroll-contain pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--ctl) + 1.25rem)' }}>
        <div className="@container mx-auto max-w-[90rem] px-1">
          <div className={albumGrid}>
            <AlbumCard album={{ token: { k: 'kind', id: LOOSE }, name: 'Ohne Zuordnung', count: loose.length, cover: loose[0] }} />
          </div>
          {groups.map(([title, list]) =>
            list.length ? (
              <section key={title}>
                <h2 className="mt-8 mb-3 text-xl font-semibold tracking-tight">{title}</h2>
                <div className={albumGrid}>
                  {list.map((a) => (
                    <AlbumCard key={a.token.id} album={a} />
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </div>
      </div>
      <div className={bar}>
        <PageSwitch />
      </div>
    </>
  )
}
const albumGrid = 'grid grid-cols-2 gap-x-3 gap-y-5 @lg:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-7'

function AlbumCard({ album: { token, name, count, cover, shape } }: { album: Album }) {
  const { filter, setFilter, setView } = useApp()
  return (
    <button
      className="group min-w-0 text-left"
      data-person-menu={token.k === 'thing' ? token.id : undefined}
      onClick={() => {
        setView('all')
        setFilter({ ...filter, query: '', tokens: [token] })
        useUi.getState().set({ photoPage: 'all', photoScroll: 0 })
      }}
    >
      {cover ? <MediaCrop m={cover} shape={shape} size={220} className="aspect-square w-full rounded-2xl transition duration-300 group-hover:brightness-95" /> : <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-foreground/5"><Images className="size-10 text-muted-foreground/60" strokeWidth={1.25} /></span>}
      <span className="mt-2 block truncate text-[15px] leading-5 font-medium">{name}</span>
      <span className="block text-sm text-muted-foreground tabular-nums">{count.toLocaleString('de')}</span>
    </button>
  )
}
