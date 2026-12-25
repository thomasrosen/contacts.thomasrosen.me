import { ArrowUpDown, Check, ChevronsUpDown, Images, Loader2, Play, ScanFace, TriangleAlert, X } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { useMediaSrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { LOOSE, type Token } from '@/model/filter'
import { photos } from '@/model/documents'
import { hasPicture, isPicture, isVideo, mediaKind, TRASH_DAYS, type Media, type Shape } from '@/model/media'
import { filteredMedia, isLoose, monthTitle } from '@/model/mediaFilter'
import { library, uploadOf, useMediaVersion } from '@/model/mediaStore'
import { collator, displayName, getThing, isDeleted, kindOf, resolveWho } from '@/model/ops'
import { KIND } from '@/model/schema'
import { spotOn } from '@/model/faceOf'
import { bySamePerson } from '@/model/faceMatch'
import { likelyOn } from '@/model/whoOnIt'
import { dropSpot, nameSpot, unnamedIn, type Unnamed } from '@/model/unnamed'
import { byRelevance, relevance, useUsageLoaded } from '@/model/usage'
import { wordSearch } from '@/model/events'
import { throttledSave, useUi } from '@/state/ui'
import { SwitchRow } from '../calendar/setting-row'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { AlbumsButton, floatSurface } from '../MainViewSwitch'
import { PersonPicker } from '../PersonPicker'
import { addFiles, pickPhotos } from '../pickPhotos'
import { FilterGroup, FilterOptions } from '../Search'
import { useOpenAlbum, usePhotoPage } from './albums'
import { length } from './format'
import { fits, photoRows } from './layout'
import { FileIcon, fileType, MediaCrop } from './MediaView'
import { setReveal, showPhoto } from './open'
import { createNamed } from './things'

/** The photos the view shows now, also what the open one is paged through with. */
export function usePhotos(): Media[] {
  const { doc, filter, view } = useApp()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => filteredMedia(doc, filter, photos(view === 'trash')), [doc, filter, view, version, media])
}

/** Who is chosen in the search: new photos show them. */
const chosenOn = (tokens: Token[]) => tokens.filter((t) => t.k === 'thing').map((t) => t.id)

/** All photos and files edge to edge, the newest first, or the albums. Files can be dropped anywhere. */
export function Photos() {
  const { doc, user, filter } = useApp()
  const page = usePhotoPage()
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
      {page === 'albums' ? <Albums /> : page === 'unnamed' ? <UnnamedSpots /> : <Grid things={things} />}
      <DropFrame label={over ? 'Hier fallen lassen' : ''} icon={<Images />} className="z-30" />
    </div>
  )
}

const bar = 'pointer-events-none absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] z-10 flex items-center gap-2 [&>*]:pointer-events-auto'

const saveScroll = throttledSave('photoScroll')

function Grid({ things }: { things: string[] }) {
  const { user, compact, view } = useApp()
  const photos = usePhotos()
  const squares = useUi((u) => u.photoSquares)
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
  const { rows, height } = useMemo(() => photoRows(photos, size.w, squares, compact), [photos, size.w, squares, compact])
  // the first row stands below the header when nothing is scrolled: `top` of a row is what is hidden above it then
  const at = Math.max(0, rows.findIndex((r) => r.top + r.h > size.top))
  const first = rows[at]?.tiles[0].m

  // what was on top stays on top when the rows change (other width, squares, new photos), and when the view comes back
  const top = useRef<{ id: string; off: number } | null>(null)
  const ready = useRef(false)
  useLayoutEffect(() => {
    const el = box.current!
    if (!rows.length) return
    if (!ready.current) {
      ready.current = true
      el.scrollTop = useUi.getState().photoScroll
      return
    }
    const was = top.current, row = was && rows.find((r) => r.tiles.some((t) => t.m.id === was.id))
    if (row && el.scrollTop > 4) el.scrollTop = row.top + Math.min(was.off, row.h)
  }, [rows])
  useEffect(() => {
    if (rows[at]) top.current = { id: rows[at].tiles[0].m.id, off: size.top - rows[at].top }
  }, [rows, at, size.top])

  const state = useRef(rows)
  useEffect(() => {
    state.current = rows
  })
  useEffect(() => {
    setReveal((id) => {
      const el = box.current, row = state.current.find((r) => r.tiles.some((t) => t.m.id === id))
      if (!el || !row) return
      const room = parseFloat(getComputedStyle(el).paddingTop)
      if (row.top < el.scrollTop || row.top + room + row.h > el.scrollTop + el.clientHeight) el.scrollTop = row.top + room - el.clientHeight / 2 + row.h / 2
    })
    return () => setReveal(null)
  }, [])

  return (
    <>
      {/* room around them, so that the first and the last row can be seen whole */}
      <div
        ref={box}
        className={cn('h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+var(--ctl)+0.75rem)] [scrollbar-width:none]', squares ? 'pr-(--pane-r) pl-(--pane-l)' : 'pr-[calc(var(--pane-r)+var(--edge-r))] pl-[calc(var(--pane-l)+var(--edge-l))]')}
        data-photo-grid
      >
        <div className="relative" style={{ height }}>
          {rows
            .filter((r) => r.top + r.h > size.top - 800 && r.top < size.top + size.h + 600)
            .flatMap((r) => r.tiles.map((t) => <Tile key={t.m.id} m={t.m} squares={squares} style={{ left: t.left, top: r.top, width: t.w, height: r.h }} />))}
        </div>
        {/* not padding: some browsers leave it out at the end */}
        <div className={compact ? 'h-[calc(var(--edge-b)+4.25rem)]' : 'h-(--edge-b)'} />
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
        {compact && <AlbumsButton />}
        {first && <span className={cn('flex h-(--ctl) items-center rounded-full px-4 text-sm font-medium', floatSurface)}>{monthTitle(first)}</span>}
      </div>
      <FilterOptions>
        <FilterGroup title="Fotos">
          <LooseRow />
          <SwitchRow label="Quadratisch zuschneiden" checked={squares} onChange={(photoSquares) => useUi.getState().set({ photoSquares })} />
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

/** One photo: whole, in a tile of its own shape, or cut to a square. */
function Tile({ m, squares, style }: { m: Media; squares: boolean; style: React.CSSProperties }) {
  const src = useMediaSrc(m, 400, hasPicture(m))
  const sent = uploadOf(m.id)
  const [broken, setBroken] = useState(false)
  return (
    <button
      className={cn('absolute overflow-hidden bg-transparent outline-offset-[-3px]', !squares && 'rounded-md')}
      style={style}
      title={m.props.title || m.name}
      onClick={(e) => showPhoto(m.id, { from: e.currentTarget.firstElementChild as HTMLElement })}
    >
      <span
        data-media={m.id}
        className={cn('flex size-full items-center justify-center overflow-hidden', !squares && 'rounded-md', !src && 'bg-foreground/[0.06] text-muted-foreground')}
      >
        {src && !broken ? (
          <img src={src} alt="" draggable={false} className={cn('size-full transition-opacity', squares || fits(m) ? 'object-cover' : 'object-contain', m.deletedAt && 'opacity-60')} onError={() => setBroken(true)} />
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
      {mediaKind(m) !== 'image' && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white">{isVideo(m) ? <span className="flex items-center gap-1 tabular-nums"><Play className="size-2.5 fill-current" />{length(m.props.video?.seconds) || fileType(m)}</span> : fileType(m)}</span>}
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

const ALBUM_SORTS = [
  { key: 'name', label: 'Alphabet' },
  { key: 'relevant', label: 'Relevant für dich' },
] as const

/** All, those nobody is on, spots without a name, and one album for each person and organisation. */
function Albums() {
  const { doc, user, filter } = useApp()
  const open = useOpenAlbum()
  const sort = useUi((u) => u.albumSort), counted = useUsageLoaded()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  const { loose, unnamed, groups } = useMemo(() => {
    const by = new Map<string, Album>()
    const loose: Media[] = [], unnamed: Unnamed[] = []
    const me = resolveWho(doc, user)
    // newest first: the first picture of somebody is the cover
    for (const m of photos()) {
      if (isLoose(doc, m)) loose.push(m)
      unnamed.push(...unnamedIn(m))
      for (const l of new Map(m.links.map((l) => [resolveWho(doc, l.thing), l])).entries()) {
        const [id] = l, t = getThing(doc, id)
        if (isDeleted(t) || !([KIND.person, KIND.org] as string[]).includes(kindOf(t))) continue
        const a = by.get(id)
        if (a) a.count++
        else by.set(id, { token: { k: 'thing', id }, name: displayName(t), count: 1, cover: m, shape: spotOn(doc, m, id) })
      }
    }
    const has = wordSearch(filter.query)
    const of = (kind: string) => {
      const list = [...by.values()].filter((a) => kindOf(getThing(doc, a.token.id)) === kind && has([a.name]))
      return sort === 'relevant' ? byRelevance(list, (a) => relevance(doc, a.token.id, me), (a) => a.name) : list.sort((a, b) => collator.compare(a.name, b.name))
    }
    return { loose, unnamed, groups: [['Personen', of(KIND.person)], ['Organisationen', of(KIND.org)]] as [string, Album[]][] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, media, filter.query, sort, sort === 'relevant' && counted])
  const all = photos()
  return (
    <>
      <div className="h-full overflow-y-auto overscroll-contain pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--ctl) + 1.25rem)' }}>
        <div className="@container mx-auto max-w-[90rem] px-1">
          <div className={cn(albumGrid, 'grid-cols-3')}>
            <AlbumCard name="Alle" count={all.length} cover={all[0]} onOpen={() => open(null)} />
            <AlbumCard name="Ohne Zuordnung" count={loose.length} cover={loose[0]} onOpen={() => open({ k: 'kind', id: LOOSE })} />
            <AlbumCard name="Unbenannt" count={unnamed.length} cover={unnamed[0]?.m} shape={unnamed[0]?.shape} onOpen={() => useUi.getState().set({ photoPage: 'unnamed' })} />
          </div>
          {groups.map(([title, list]) =>
            list.length ? (
              <section key={title}>
                <h2 className="mt-8 mb-3 text-xl font-semibold tracking-tight">{title}</h2>
                <div className={albumGrid}>
                  {list.map((a) => (
                    <AlbumCard key={a.token.id} id={a.token.id} name={a.name} count={a.count} cover={a.cover} shape={a.shape} onOpen={() => open(a.token)} />
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </div>
      </div>
      <div className={bar}>
        <span className="pointer-events-none! flex-1" />
        <DropdownMenu>
          <DropdownMenuTrigger className={cn('flex h-(--ctl) items-center gap-2 rounded-full pr-4 pl-3.5 text-sm font-medium hover:bg-sidebar-accent', floatSurface)} title="Sortieren">
            <ArrowUpDown className="size-4.5" /> {ALBUM_SORTS.find((x) => x.key === sort)!.label}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {ALBUM_SORTS.map(({ key, label }) => (
              <DropdownMenuItem key={key} className="py-2" onClick={() => useUi.getState().set({ albumSort: key })}>
                <span className="flex w-4 justify-center">{sort === key && <Check />}</span>
                {label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}
const albumGrid = 'grid grid-cols-2 gap-x-3 gap-y-5 @lg:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-7'

function AlbumCard({ id, name, count, cover, shape, onOpen }: { id?: string; name: string; count: number; cover?: Media; shape?: Shape; onOpen: () => void }) {
  return (
    <button className="group min-w-0 text-left" data-person-menu={id} onClick={onOpen}>
      {cover ? <MediaCrop m={cover} shape={shape} size={220} className="aspect-square w-full rounded-2xl transition duration-300 group-hover:brightness-95" /> : <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-foreground/5"><Images className="size-10 text-muted-foreground/60" strokeWidth={1.25} /></span>}
      <span className="mt-2 block truncate text-[15px] leading-5 font-medium">{name}</span>
      <span className="block text-sm text-muted-foreground tabular-nums">{count.toLocaleString('de')}</span>
    </button>
  )
}

// ---------------------------------------------------------------- spots without a name

const MORE = 60

/** Every marked spot nobody said yet who or what it is: named right below it, a tap shows the whole photo. */
function UnnamedSpots() {
  const { doc, user, compact } = useApp()
  const media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const spots = useMemo(() => bySamePerson(library().live.flatMap(unnamedIn)), [media])
  const [shown, setShown] = useState(MORE)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setShown((n) => n + MORE), { rootMargin: '600px' })
    io.observe(end.current!)
    return () => io.disconnect()
  }, [])
  return (
    <>
      <div className="h-full overflow-y-auto overscroll-contain pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--ctl) + 1.25rem)' }}>
        <div className="@container mx-auto max-w-[90rem] px-1">
          <div className={albumGrid}>
            {spots.slice(0, shown).map((s) => {
              const person = s.shape.t === 'circle'
              const name = (id: string) => void nameSpot(doc, s.m, user, s, id)
              return (
                <div key={s.key} className="group relative min-w-0">
                  <button className="block w-full" title="Ganzes Foto zeigen" onClick={(e) => showPhoto(s.m.id, { list: [...new Set(spots.map((x) => x.m.id))], from: e.currentTarget })}>
                    <MediaCrop m={s.m} shape={s.shape} alone size={220} className="aspect-square w-full rounded-2xl transition duration-300 group-hover:brightness-95" />
                  </button>
                  <button className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-black/65 focus-visible:opacity-100 pointer-coarse:opacity-100" title="Entfernen" aria-label="Entfernen" onClick={() => dropSpot(s.m, user, s)}>
                    <X className="size-4" />
                  </button>
                  <PersonPicker
                    label={person ? 'Wer ist das?' : 'Was ist das?'}
                    kinds={person ? [KIND.person] : [KIND.org, KIND.place]}
                    exclude={s.m.links.filter((l) => l.shape && l.thing).map((l) => resolveWho(doc, l.thing))}
                    first={() => likelyOn(doc, s.m, person ? KIND.person : KIND.org, s.shape)}
                    triggerClass="mt-2 flex h-10 w-full items-center justify-between gap-2 rounded-xl bg-foreground/[0.06] px-3 text-left text-sm text-muted-foreground transition-colors hover:bg-foreground/10"
                    trigger={
                      <>
                        <span className="truncate">{person ? 'Wer ist das?' : 'Was ist das?'}</span>
                        <ChevronsUpDown className="size-4 shrink-0 opacity-60" />
                      </>
                    }
                    onPick={name}
                    onCreate={(text) => name(createNamed(doc, user, person ? KIND.person : KIND.org, text))}
                  />
                </div>
              )
            })}
          </div>
          <div ref={end} />
        </div>
        {!spots.length && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 pr-(--pane-r) pl-(--pane-l) text-center">
            <ScanFace className="size-12 text-muted-foreground" strokeWidth={1.25} />
            <p className="font-medium">Alles benannt</p>
          </div>
        )}
      </div>
      <div className={bar}>
        {compact && <AlbumsButton />}
        <span className={cn('flex h-(--ctl) items-center gap-2 rounded-full px-4 text-sm font-medium', floatSurface)}>
          Unbenannt <span className="text-muted-foreground tabular-nums">{spots.length.toLocaleString('de')}</span>
        </span>
      </div>
    </>
  )
}
