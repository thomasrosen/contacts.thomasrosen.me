import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { locale, number, tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { ArrowUpDown, Check, ChevronsUpDown, Images, Loader, Play, ScanFace, TriangleAlert, X } from '@/components/icons'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { inPile, LOOSE, pictureIn, pileIn, type Token } from '@/model/filter'
import { photos } from '@/model/documents'
import { hasPicture, isDocument, isPicture, isVideo, mediaKind, TRASH_DAYS, type Media, type Shape, areasOfFile } from '@/model/media'
import { useManyPhotos, usePhotoCount, usePhotoCounts, type Shown } from '@/model/mediaMany'
import { isLoose, monthTitle } from '@/model/mediaFilter'
import { library, mediaOf, mediaWith, useMediaVersion, useUpload, want } from '@/model/mediaStore'
import { collator, displayName, getThing, idsOf, isDeleted, kindOf, liveThings, resolveWho } from '@/model/ops'
import { profileMedia } from '@/model/profilePhoto'
import { KIND } from '@/model/schema'
import { spotOn } from '@/model/faceOf'
import { bySamePerson } from '@/model/faceMatch'
import { likelyOn } from '@/model/whoOnIt'
import { dropSpot, nameSpot, placedOn, unnamedIn, type Unnamed } from '@/model/unnamed'
import { byRelevance, relevance, useUsageLoaded } from '@/model/usage'
import { wordSearch } from '@/model/events'
import { heap, type Heap } from '@/model/piles'
import { fold, usePile, useStacks } from '@/model/stacked'
import { throttledSave, useUi } from '@/state/ui'
import { SwitchRow } from '../calendar/setting-row'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { ThingAvatar } from '../ThingAvatar'
import { PersonPicker } from '../PersonPicker'
import { addFiles, pickPhotos } from '../pickPhotos'
import { pick } from '../prints'
import { FilterGroup, FilterOptions } from '../Search'
import { useOpenAlbum, usePhotoPage } from './albums'
import { length } from './format'
import { fits, photoRows, type PhotoRow } from './layout'
import { FileIcon, fileType, MediaCrop } from './MediaView'
import { MakersButton } from './MakerQuestions'
import { setReveal, showPhoto } from './open'
import { LikeChoice } from './pictureSearch'
import { StacksButton, StacksBy, usePileNames, useStacked } from './Stacks'
import { StepsButton, UploadRing } from './Steps'
import { askWhere, asksAreas } from '../ScreenDrop'
import { AddToAreaMenu, useFileSigns } from '../AreaPicker'
import { Choosing } from '../Choosing'
import { PersonContextMenu, pointOf } from '../PersonActions'
import { AreaSign } from '../AreaSign'
import { createNamed } from './things'

/** The photos the view shows now, also what the open one is paged through with; of nearly equal ones only the one on top, with all of them in `stacks`. */
export function usePhotos() {
  const { doc, filter, view } = useApp()
  const { list, busy } = useManyPhotos(doc, filter, view === 'trash', useDocVersion(doc, { throttleMs: 500 }))
  // whoever looks into one stack sees all of it
  const on = useStacked()[0] && view !== 'trash' && !filter.tokens.some((t) => t.k === 'stack'), by = useStacks(doc, on)
  const folded = useMemo(() => fold(list, by), [list, by])
  return { ...folded, by, all: list, busy }
}
/** The same with stacks in stacks. */
function useHeaps() {
  const { doc, filter, view } = useApp(), made = useUi((u) => u.photosBy), shown = usePhotos(), { list, stacks, all, by } = shown
  // the most similar ones have an order of their own
  const on = useStacked()[0] && view !== 'trash' && !pictureIn(filter), items = usePile(doc, pileIn(filter), on, { files: false, by: made })
  const heaped = useMemo(() => {
    if (!on || !items) return { list, stacks, heaps: NO_HEAPS }
    const { list: some, heaps } = heap(all, items, by)
    return { ...fold(some, by, heaps), heaps }
  }, [on, items, list, stacks, all, by])
  // before it is known what lies where, everything would lie side by side for a moment
  return { ...shown, ...heaped, busy: shown.busy || (on && !items), wait: on && !items }
}
const NO_HEAPS = new Map<string, Heap<Shown>>()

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
      className="absolute inset-0 bg-(--ground)"
      onDragEnter={onDrag}
      onDragOver={onDrag}
      onDrop={(e) => {
        if (!hasFiles(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        dragEnd()
        // where there are areas to choose from it asks first, else it is uploaded right away
        if (asksAreas(doc)) askWhere([...e.dataTransfer.files], things, { as: 'photos' })
        else void addFiles([...e.dataTransfer.files], user, things)
      }}
    >
      <h1 className="sr-only">{tr('common.photos')}</h1>
      {page === 'albums' ? <Albums /> : page === 'unnamed' ? <UnnamedSpots /> : <Grid key={pileIn(filter)} things={things} />}
      <DropFrame label={over ? tr('common.drop-here') : ''} icon={<Images />} className="z-30" />
    </div>
  )
}

const bar = 'pointer-events-none absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--row-l,var(--edge-l)))] z-10 flex items-center gap-2 [&>*]:pointer-events-auto'

const saveScroll = throttledSave('photoScroll')
const NONE: Shown[] = []
const NO_IDS: string[] = []

function Grid({ things }: { things: string[] }) {
  const { user, compact, view, filter } = useApp()
  const like = pictureIn(filter), signs = useFileSigns()
  const { list, stacks, heaps, busy, wait } = useHeaps(), photos = wait ? NONE : list
  const names = usePileNames(heaps)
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
  // most similar first: the month says nothing
  const first = !like && rows[at] && mediaOf(rows[at].tiles[0].m.id)

  // what was on top stays on top when the rows change (other width, squares, new photos), and when the view comes back
  const before = useRef<PhotoRow<Shown>[]>([]), top = useRef(0)
  useLayoutEffect(() => {
    const el = box.current!, was = before.current
    if (!rows.length) return
    before.current = rows
    if (!was.length) {
      el.scrollTop = useUi.getState().photoScroll
      return
    }
    // fewer rows: the browser has already moved up to the new end
    const y = top.current > el.scrollHeight - el.clientHeight ? top.current : el.scrollTop
    const old = was.find((r) => r.top + r.h > y), id = old?.tiles[0].m.id
    const row = old && y > 4 ? rows.find((r) => r.tiles.some((t) => t.m.id === id)) : undefined
    // only when it really stands somewhere else: setting the position stops a scroll that is going on
    if (row && old && (row.top !== old.top || row.h !== old.h)) el.scrollTop = row.top + Math.min(y - old.top, row.h)
  }, [rows])
  useEffect(() => {
    top.current = size.top
  }, [size.top])

  const state = useRef({ rows, stacks, heaps })
  useEffect(() => {
    state.current = { rows, stacks, heaps }
  })
  useEffect(() => {
    setReveal((id) => {
      const { rows, stacks, heaps } = state.current, on = (top: string) => top === id || stacks.get(top)?.includes(id)
      const el = box.current, row = rows.find((r) => r.tiles.some((t) => on(t.m.id) || heaps.get(t.m.id)?.list.some((m) => on(m.id))))
      if (!el || !row) return
      const room = parseFloat(getComputedStyle(el).paddingTop)
      if (row.top < el.scrollTop || row.top + room + row.h > el.scrollTop + el.clientHeight) el.scrollTop = row.top + room - el.clientHeight / 2 + row.h / 2
    })
    return () => setReveal(null)
  }, [])

  // ---- choosing several: the mouse draws a rectangle over them, ⌘ or Shift with a click adds or takes one
  const [chosen, setChosen] = useState<string[]>(NO_IDS)
  const inner = useRef<HTMLDivElement>(null), markRef = useRef<HTMLDivElement>(null)
  const drag = useRef<{ x: number; y: number; had: string[]; moved: boolean } | null>(null), justDrew = useRef(false)
  /** a photo and what lies under it */
  const withStack = (id: string) => stacks.get(id) ?? [id]
  const toggle = (id: string) => setChosen((now) => (now.includes(id) ? now.filter((x) => !withStack(id).includes(x)) : [...now, ...withStack(id)]))
  const place = (e: { clientX: number; clientY: number }) => {
    const r = inner.current!.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }
  const onPointerDown = (e: React.PointerEvent) => {
    if (e.pointerType !== 'mouse' || e.button !== 0 || view === 'trash') return
    drag.current = { ...place(e), had: e.shiftKey || e.metaKey || e.ctrlKey ? chosen : [], moved: false }
  }
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current
    if (!d) return
    const at = place(e), x0 = Math.min(d.x, at.x), y0 = Math.min(d.y, at.y), x1 = Math.max(d.x, at.x), y1 = Math.max(d.y, at.y)
    if (!d.moved && x1 - x0 + y1 - y0 < 6) return
    if (!d.moved) box.current!.setPointerCapture?.(e.pointerId)
    d.moved = true
    Object.assign(markRef.current!.style, { display: 'block', left: `${x0}px`, top: `${y0}px`, width: `${x1 - x0}px`, height: `${y1 - y0}px` })
    // every photo the rectangle touches; a stack of stacks is opened first
    const hit = rows.filter((r) => r.top < y1 && r.top + r.h > y0).flatMap((r) => r.tiles.filter((t) => t.left < x1 && t.left + t.w > x0 && !heaps.has(t.m.id)).flatMap((t) => withStack(t.m.id)))
    const next = [...new Set([...d.had, ...hit])]
    setChosen((now) => (now.length === next.length && now.every((id, i) => id === next[i]) ? now : next))
  }
  const onPointerUp = (e: React.PointerEvent) => {
    const d = drag.current
    drag.current = null
    if (!d?.moved) return
    markRef.current!.style.display = 'none'
    // the click that ends it opens nothing
    justDrew.current = true
    setTimeout(() => (justDrew.current = false))
    // what is chosen gets its menu where the mouse was let go
    if (chosenNow.current.length) box.current!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY, button: 2 }))
  }
  const chosenNow = useRef(chosen)
  useEffect(() => {
    chosenNow.current = chosen
  })
  // what is gone (deleted, another search) is chosen no longer
  const there = useMemo(() => new Set(photos.flatMap((m) => stacks.get(m.id) ?? [m.id])), [photos, stacks])
  useEffect(() => {
    if (chosen.some((id) => !there.has(id))) setChosen(chosen.filter((id) => there.has(id)))
  }, [chosen, there])
  useEffect(() => {
    if (!chosen.length) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('[data-slot=menu-content],[data-slot=dialog-content]') && setChosen(NO_IDS)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [chosen.length])
  /** Right click: all that are chosen if it is one of them, else the one it is on. */
  const menuFor = (e: Event | undefined) => {
    const id = pointOf(e)?.target?.closest<HTMLElement>('[data-tile]')?.dataset.tile
    const all = chosenNow.current, ids = !e?.isTrusted || (id && all.includes(id)) ? all : id ? withStack(id) : []
    if (!ids.length || view === 'trash') return null
    return {
      ids: [],
      top: (
        <>
          {ids.length > 1 && (
            <MenuGroup>
              <MenuLabel>{tr('common.n-selected', { n: ids.length })}</MenuLabel>
            </MenuGroup>
          )}
          <AddToAreaMenu files={ids} />
          {ids === all && (
            <MenuItem onClick={() => setChosen(NO_IDS)}>
              <X /> {tr('common.clear-selection')}
            </MenuItem>
          )}
        </>
      ),
    }
  }

  return (
    <>
      {/* room around them, so that the first and the last row can be seen whole */}
      <PersonContextMenu resolve={menuFor}>
      <div
        ref={box}
        className={cn('h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+var(--ctl)+0.75rem)] [scrollbar-width:none]', squares ? 'pr-(--pane-r) pl-(--pane-l)' : 'pr-[calc(var(--pane-r)+var(--edge-r))] pl-[calc(var(--pane-l)+var(--edge-l))]')}
        data-photo-grid
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={(e) => {
          if (!justDrew.current) return
          e.preventDefault()
          e.stopPropagation()
        }}
      >
        <div ref={inner} className="relative" style={{ height }}>
          <Choosing ref={markRef} />
          {rows
            .filter((r) => r.top + r.h > size.top - 800 && r.top < size.top + size.h + 600)
            .flatMap((r) =>
              r.tiles.map((t) => {
                const m = mediaOf(t.m.id), style = { left: t.left, top: r.top, width: t.w, height: r.h }, heap = heaps.get(t.m.id)
                if (m && heap) return <PileTile key={heap.pile.id} m={m} heap={heap} name={names.get(heap.pile.id)!} style={style} />
                // its entry comes in a moment
                return m ? <Tile key={t.m.id} m={m} stack={stacks.get(t.m.id)} squares={squares} areas={signs?.(m)} chosen={chosen.includes(m.id)} onPick={view === 'trash' ? undefined : () => toggle(m.id)} style={style} /> : <span key={t.m.id} className={cn('absolute bg-foreground/[0.06]', !squares && 'rounded-md')} style={style} />
              }),
            )}
        </div>
        {/* not padding: some browsers leave it out at the end */}
        <div className="h-[calc(var(--edge-b)+4.25rem)]" />
        {!photos.length && busy && <Loader className="mx-auto mt-16 size-7 animate-spin text-muted-foreground" />}
        {!photos.length && !busy && (
          <Empty fill icon={Images} title={view === 'trash' ? tr('common.trash-empty') : undefined} className="pr-(--pane-r) pl-(--pane-l)">
            {view !== 'trash' && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => pickPhotos(user, things)}>
                {tr('photos.add')}
              </Button>
            )}
          </Empty>
        )}
      </div>
      </PersonContextMenu>
      <div className={bar}>
        <LikeChoice />
        {first && <GlassGroup className="h-(--ctl) px-4 text-sm font-medium">{monthTitle(first)}</GlassGroup>}
        <div className="ml-auto flex gap-2">
          <StacksBy />
          <StacksButton shown={!!heaps.size || !!stacks.size} />
          <MakersButton />
          <StepsButton />
        </div>
      </div>
      <FilterOptions>
        <FilterGroup>
          <StacksRow />
          <SwitchRow label={tr('photos.crop-square')} checked={squares} onChange={(photoSquares) => useUi.getState().set({ photoSquares })} />
        </FilterGroup>
      </FilterOptions>
    </>
  )
}

function StacksRow() {
  const [on, set] = useStacked()
  return <SwitchRow label={tr('photos.stacks')} checked={on} onChange={set} />
}

/** The top one flies to its place in it when a photo is closed; more than these would only fill the page. */
const FLY = 300
/** A stack with others in it: what it is called stands on it, a tap opens it. */
function PileTile({ m, heap: { pile, list }, name: { title, sub }, style }: { m: Media; heap: Heap<Shown>; name: { title: string; sub: string }; style: React.CSSProperties }) {
  const { filter } = useApp()
  const src = useAnySrc(m, 400), n = list.length
  const here = new Set(list.map((x) => x.id))
  const under = [...new Set([...pile.cover.filter((id) => here.has(id)), ...list.map((x) => x.id)])].filter((id) => id !== m.id).slice(0, 2)
  return (
    <button
      className="photo-stack map-photo-lift absolute! bg-transparent outline-offset-[-3px]"
      style={style}
      title={[title, sub, tr('photos.stack-n', { n })].filter(Boolean).join(' · ')}
      data-pile={pile.id}
      onClick={() => useUi.getState().go({ view: 'photos', photoPage: 'all', filter: inPile(filter, pile.id) })}
    >
      {under.map((id, i) => <Under key={id} id={id} i={i} />)}
      <span data-stack={list.slice(0, FLY).map((x) => x.id).join(' ')} className={cn('map-print relative block overflow-hidden', !src && 'bg-foreground/[0.06]')}>
        {src && <img src={src} alt="" draggable={false} className="size-full object-cover" />}
        <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/75 to-transparent px-2 pt-6 pb-1.5 text-left text-white">
          <span className="line-clamp-3 text-sm leading-4.5 font-semibold">{title}</span>
          {sub && <span className="block truncate text-2xs">{sub}</span>}
        </span>
      </span>
      <span className="map-count">{number(n)}</span>
    </button>
  )
}

/** One photo: whole, in a tile of its own shape, or cut to a square. */
function Tile({ m, stack, squares, areas, chosen, onPick, style }: { m: Media; /** itself and what lies under it */ stack?: string[]; squares: boolean; /** the colours of the areas it is in */ areas?: string[]; /** one of several that were chosen */ chosen?: boolean; /** ⌘ or Shift with a click: chosen, or no longer */ onPick?: () => void; style: React.CSSProperties }) {
  const src = useAnySrc(m, 400, hasPicture(m))
  const sent = useUpload(m.id)
  const [broken, setBroken] = useState(false)
  return (
    <button
      // !: .map-photo-lift is relative, and each stack would push the next one down
      className={cn('absolute! bg-transparent outline-offset-[-3px]', stack ? 'photo-stack map-photo-lift' : 'overflow-hidden', !squares && 'rounded-md')}
      style={style}
      title={stack ? tr('photos.stack-n', { n: stack.length }) : m.props.title || m.name}
      data-tile={m.id}
      aria-pressed={chosen || undefined}
      onClick={(e) => (onPick && (e.metaKey || e.ctrlKey || e.shiftKey) ? onPick() : showPhoto(m.id, { from: e.currentTarget.querySelector<HTMLElement>('[data-media]')! }))}
    >
      {stack?.slice(1, 3).map((id, i) => <Under key={id} id={id} i={i} />)}
      <span
        data-media={m.id}
        data-stack={stack?.join(' ')}
        className={cn('flex size-full items-center justify-center overflow-hidden', stack ? 'map-print' : !squares && 'rounded-md', !src && 'bg-foreground/[0.06] text-muted-foreground')}
      >
        {src && !broken ? (
          <img src={src} alt="" draggable={false} className={cn('size-full transition-opacity', squares || fits(m) ? 'object-cover' : 'object-contain', m.deletedAt && 'opacity-60')} onError={() => setBroken(true)} />
        ) : isPicture(m) && !m.ready && sent === undefined ? (
          // its file is still on another device
          <Loader className="size-5 animate-spin opacity-50" />
        ) : isPicture(m) && m.preview === 'wait' ? (
          <Loader className="size-5 animate-spin opacity-50" />
        ) : (
          <span className="flex max-w-full flex-col items-center gap-2 px-2">
            {isPicture(m) ? <TriangleAlert className="size-7" /> : <FileIcon m={m} className="size-9" />}
            <span className="max-w-full truncate text-xs">{m.name}</span>
          </span>
        )}
      </span>
      {mediaKind(m) !== 'image' && <span className="absolute bottom-1.5 left-1.5 rounded-md bg-black/55 px-1.5 py-0.5 text-3xs leading-none font-semibold text-white">{isVideo(m) ? <span className="flex items-center gap-1 tabular-nums"><Play filled className="size-3" />{length(m.props.video?.seconds) || fileType(m)}</span> : fileType(m)}</span>}
      {m.deletedAt && <span className="absolute right-1.5 bottom-1.5 rounded-md bg-black/55 px-1.5 py-1 text-3xs leading-none font-semibold text-white">{tr('photos.n-days', { n: Math.max(1, TRASH_DAYS - Math.floor((Date.now() - m.deletedAt) / 864e5)) })}</span>}
      <UploadRing id={m.id} className="absolute top-1.5 right-1.5" />
      {areas && !stack && <AreaSign colors={areas} className="absolute top-1.5 left-1.5" />}
      {chosen && (
        <>
          <span className={cn('pointer-events-none absolute inset-0 border-3 border-blue-600 bg-blue-600/15', !squares && !stack && 'rounded-md')} />
          <span className="pointer-events-none absolute right-1.5 bottom-1.5 flex size-5 items-center justify-center rounded-full bg-blue-600 text-white">
            <Check className="size-3.5" />
          </span>
        </>
      )}
      {stack && <span className="map-count">{number(stack.length)}</span>}
    </button>
  )
}
/** Looks out from under the one on top, like on the map (prints.ts). */
function Under({ id, i }: { id: string; i: number }) {
  const m = mediaOf(id), src = useAnySrc(m, 400)
  return <span className="map-print is-under overflow-hidden" style={{ '--fan': `${i ? 10 : -9}deg`, '--turn': `${(i ? -1 : 1) * pick([4, 5, 6], id, 7)}deg` } as React.CSSProperties}>{src && <img src={src} alt="" draggable={false} className="size-full object-cover" />}</span>
}

// ---------------------------------------------------------------- albums

type Album = { token: Token; name: string; count: number; cover?: Media; shape?: Shape }

const ALBUM_SORTS = [
  { key: 'name', label: tr('common.alphabet') },
  { key: 'relevant', label: tr('common.relevant-for-you') },
] as const

/** All, those nobody is on, spots without a name, and one album for each person and organisation. */
function Albums() {
  const { doc, user, filter } = useApp()
  const open = useOpenAlbum()
  const sort = useUi((u) => u.albumSort), counted = useUsageLoaded()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion()
  // with many photos the database counts them
  const people = useMemo(() => {
    const kinds: string[] = [KIND.person, KIND.org]
    return liveThings(doc).flatMap(([id, t]) => (kinds.includes(kindOf(t)) ? idsOf(doc, id).map((x) => `on:${x}`) : []))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version])
  const onThem = usePhotoCounts('on:'), faces = usePhotoCount(UNNAMED), every = usePhotoCount({}), others = usePhotoCount({ without: people })
  const { loose, unnamed, groups } = useMemo(() => {
    const by = new Map<string, Album>()
    const loose: Media[] = [], unnamed: Unnamed[] = []
    const me = resolveWho(doc, user)
    // newest first: the first picture of somebody is the cover
    for (const m of photos()) {
      if (isLoose(doc, m)) loose.push(m)
      unnamed.push(...unnamedIn(m))
      for (const id of new Set(m.links.map((l) => resolveWho(doc, l.thing)))) {
        const t = getThing(doc, id)
        if (isDeleted(t) || !([KIND.person, KIND.org] as string[]).includes(kindOf(t))) continue
        const a = by.get(id)
        if (a) a.count++
        else by.set(id, { token: { k: 'thing', id, role: 'on' }, name: displayName(t), count: 1, cover: m, shape: spotOn(doc, m, id) })
      }
    }
    if (onThem) {
      by.clear()
      for (const [who, count, newest] of onThem) {
        const id = resolveWho(doc, who), t = getThing(doc, id), known = by.get(id), cover = mediaOf(newest)
        if (isDeleted(t) || !([KIND.person, KIND.org] as string[]).includes(kindOf(t))) continue
        if (known) known.count += count
        else by.set(id, { token: { k: 'thing', id, role: 'on' }, name: displayName(t), count, cover, shape: cover && spotOn(doc, cover, id) })
      }
    }
    const has = wordSearch(filter.query)
    const of = (kind: string) => {
      const list = [...by.values()].filter((a) => kindOf(getThing(doc, a.token.id)) === kind && has([a.name]))
      return sort === 'relevant' ? byRelevance(list, (a) => relevance(doc, a.token.id, me), (a) => a.name) : list.sort((a, b) => collator.compare(a.name, b.name))
    }
    return { loose, unnamed, groups: [[tr('common.persons'), of(KIND.person)], [tr('common.orgs'), of(KIND.org)]] as [string, Album[]][] }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, media, onThem, filter.query, sort, sort === 'relevant' && counted])
  const all = photos()
  return (
    <>
      <div className="h-full overflow-y-auto overscroll-contain pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]" style={{ paddingTop: 'calc(var(--toolbar-top) + var(--ctl) + 1.25rem)' }}>
        <div className="@container mx-auto max-w-[90rem] px-1">
          <div className={cn(albumGrid, 'grid-cols-3')}>
            <AlbumCard name={tr('common.all')} count={every?.total ?? all.length} cover={all[0]} onOpen={() => open(null)} />
            <AlbumCard name={tr('photos.unassigned')} count={others?.total ?? loose.length} cover={others?.entries[0] ?? loose[0]} onOpen={() => open({ k: 'kind', id: LOOSE })} />
            <AlbumCard name={tr('common.unnamed')} count={faces?.unnamed ?? unnamed.length} cover={unnamed[0]?.m} shape={unnamed[0]?.shape} onOpen={() => useUi.getState().go({ photoPage: 'unnamed' })} />
          </div>
          {groups.map(([title, list]) =>
            list.length ? (
              <section key={title}>
                <h2 className="mt-8 mb-3 text-xl font-semibold tracking-tight">{title}</h2>
                <div className={albumGrid}>
                  {list.map((a) => (
                    <AlbumCard key={a.token.id} id={a.token.id} name={a.name} count={a.count} cover={a.cover} shape={a.shape} onOpen={() => open(a.token)}>
                      {kindOf(getThing(doc, a.token.id)) === KIND.person && <PersonStack id={a.token.id} newest={a.cover} />}
                    </AlbumCard>
                  ))}
                </div>
              </section>
            ) : null,
          )}
        </div>
      </div>
      <div className={bar}>
        <span className="pointer-events-none! flex-1" />
        <StepsButton />
        <DropdownMenu>
          <DropdownMenuTrigger render={<GlassButton />} className="h-(--ctl) gap-2 pr-4 pl-3.5 text-sm font-medium" title={tr('photos.sort')}>
            <ArrowUpDown className="size-4.5" /> {ALBUM_SORTS.find((x) => x.key === sort)!.label}
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52">
            {ALBUM_SORTS.map(({ key, label }) => (
              <MenuItem key={key} onClick={() => useUi.getState().set({ albumSort: key })}>
                <span className="flex w-4 justify-center">{sort === key && <Check />}</span>
                {label}
              </MenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </>
  )
}
const albumGrid = 'grid grid-cols-2 gap-x-3 gap-y-5 @lg:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-7'

function AlbumCard({ id, name, count, cover, shape, onOpen, children }: { id?: string; name: string; count: number; cover?: Media; shape?: Shape; onOpen: () => void; /** instead of the cover */ children?: ReactNode }) {
  return (
    <button className="group min-w-0 text-left" data-person-menu={id} onClick={onOpen}>
      {children || (cover ? <MediaCrop m={cover} shape={shape} size={220} className="aspect-square w-full rounded-2xl transition duration-300 group-hover:brightness-95" /> : <span className="flex aspect-square w-full items-center justify-center rounded-2xl bg-foreground/5"><Images className="size-10 text-muted-foreground/60" /></span>)}
      <span className="mt-2 block truncate text-base leading-5 font-medium">{name}</span>
      <span className="block text-sm text-muted-foreground tabular-nums">{count.toLocaleString(locale)}</span>
    </button>
  )
}

/** Up to three photos somebody is on, on top the one their profile picture is from; before them the round profile picture. */
function PersonStack({ id, newest }: { id: string; newest?: Media }) {
  const { doc } = useApp()
  const t = getThing(doc, id), from = profileMedia(t)
  // only those in memory: older ones are not fetched for every person
  const all = [from ? mediaOf(from) : undefined, newest, ...mediaWith(doc, id, true)].filter((m) => !!m && !m.deletedAt && hasPicture(m) && !isDocument(m)) as Media[]
  const [top, ...under] = [...new Map(all.map((m) => [m.id, m])).values()].slice(0, 3)
  return (
    <span className="photo-stack map-photo-lift aspect-square w-full">
      {under.map((m, i) => <Under key={m.id} id={m.id} i={i} />)}
      {top && <MediaCrop m={top} size={220} className="map-print" />}
      <ThingAvatar thing={t} size={120} mark={false} className="stack-face" />
    </span>
  )
}

// ---------------------------------------------------------------- spots without a name

const MORE = 60
const UNNAMED = { tags: [['unnamed']] }

/** Every marked spot nobody said yet who or what it is: named right below it, a tap shows the whole photo. */
function UnnamedSpots() {
  const { doc, user } = useApp()
  const media = useMediaVersion()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const spots = useMemo(() => bySamePerson(library().live.flatMap(unnamedIn)), [media])
  const [shown, setShown] = useState(MORE), every = usePhotoCount(UNNAMED)
  // of older ones as many as are scrolled to: each photo has at least one
  want({ ...UNNAMED, limit: Math.ceil((shown + MORE) / 1000) * 1000 }, 'unnamed')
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
                  <button className="block w-full" title={isVideo(s.m) ? tr('photos.show-in-video') : tr('photos.show-whole')} onClick={(e) => showPhoto(s.m.id, { at: s.shape.at, list: [...new Set(spots.map((x) => x.m.id))], from: e.currentTarget })}>
                    <MediaCrop m={s.m} shape={s.shape} alone size={220} className="aspect-square w-full rounded-2xl transition duration-300 group-hover:brightness-95" />
                  </button>
                  <button className="absolute top-2 right-2 flex size-8 items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 hover:bg-black/65 focus-visible:opacity-100 pointer-coarse:opacity-100" title={tr('common.remove')} aria-label={tr('common.remove')} onClick={() => dropSpot(s.m, user, s)}>
                    <X className="size-4" />
                  </button>
                  <PersonPicker
                    label={person ? tr('common.who-is-this') : tr('photos.what-is-this')}
                    kinds={person ? [KIND.person] : [KIND.org, KIND.place]}
                    exclude={placedOn(doc, s.m)}
                    first={() => likelyOn(doc, s.m, person ? KIND.person : KIND.org, s.shape)}
                    triggerClass="mt-2 flex h-10 w-full items-center justify-between gap-2 rounded-xl bg-foreground/[0.06] px-3 text-left text-sm text-muted-foreground transition-colors hover:bg-foreground/10"
                    trigger={
                      <>
                        <span className="truncate">{person ? tr('common.who-is-this') : tr('photos.what-is-this')}</span>
                        <ChevronsUpDown className="size-4 shrink-0 opacity-60" />
                      </>
                    }
                    onPick={name}
                    onCreate={(text) => name(createNamed(doc, user, person ? KIND.person : KIND.org, text, areasOfFile(s.m)))}
                  />
                </div>
              )
            })}
          </div>
          <div ref={end} />
        </div>
        {!spots.length && (
          <Empty fill icon={ScanFace} title={tr('photos.all-named')} className="pr-(--pane-r) pl-(--pane-l)" />
        )}
      </div>
      <div className={bar}>
        <GlassGroup className="h-(--ctl) gap-2 px-4 text-sm font-medium">
          {tr('common.unnamed')} <span className="text-muted-foreground tabular-nums">{(every?.unnamed ?? spots.length).toLocaleString(locale)}</span>
        </GlassGroup>
        <div className="ml-auto flex gap-2">
          <MakersButton />
          <StepsButton />
        </div>
      </div>
    </>
  )
}
