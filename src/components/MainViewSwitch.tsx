import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { BarChart, BookUser, Building, CalendarDays, CalendarPlus, Check, ChefHat, ChevronDown, ChevronLeft, Ellipsis, FilePlus, Handyman, Files, FileUp, Globe, ImagePlus, Images, Lightbulb, MapPinned, MapPinPlus, MessageSquareText, Mic, Network, PanelLeftClose, PanelLeftOpen, Plus, Search, StickyNote, Tree, UserPlus } from '@/components/icons'
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp, type MainView, type Selection } from '@/context'
import { FONT_FAMILY, textWidth } from '@/lib/textWidth'
import { cn } from '@/lib/utils'
import { createEvent } from '@/model/events'
import { createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { pastBelow, useUi } from '@/state/ui'
import { Segmented } from './calendar/segmented'
import { useToAlbums } from './photo/albums'
import { StepsButton } from './photo/Steps'
import { newComment } from './comments/commenting'
import { newGuide, newRecording, newText, pickDocuments } from './doc/add'
import { pickPhotos } from './pickPhotos'
import { PlaceAddDialog } from './PlaceAdd'
import { EditPageButton, MainNav } from './SheetNav'

export const MAIN_VIEWS: { key: MainView; title: string; icon: typeof Network; group?: string }[] = [
  { key: 'contacts', title: tr('views.address-book'), icon: BookUser },
  { key: 'map', title: tr('common.map'), icon: Globe },
  { key: 'photos', title: tr('common.photos'), icon: Images },
  { key: 'documents', title: tr('common.files'), icon: Files },
  { key: 'events', title: tr('common.calendar'), icon: CalendarDays },
  { key: 'facts', title: tr('common.facts'), icon: MessageSquareText },
  { key: 'topics', title: tr('common.things'), icon: Lightbulb },
  { key: 'graph', title: tr('common.graph'), icon: Network, group: tr('common.connections') },
  { key: 'tree', title: tr('common.family-trees'), icon: Tree, group: tr('common.connections') },
  { key: 'orgs', title: tr('common.org-charts'), icon: Building, group: tr('common.connections') },
  { key: 'stats', title: tr('common.statistics'), icon: BarChart },
  { key: 'search', title: tr('views.search'), icon: Search },
]

/** Round, slightly see-through button of the header (like the buttons in iOS). */
export const roundButton = 'flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors'
/** A pill of glass above graph or map: for GlassButton and GlassGroup. */
export const floatPill = 'h-12 gap-2 px-5 text-base font-medium whitespace-nowrap [&_svg]:size-5!'
/**
 * Zoom and the other round buttons of graph and map: a column on the right, below the header.
 * Desktop: left of the editor card. For GlassGroup.
 */
export const controlColumn =
  // as wide as the round buttons next to it: the header's on the phone (2.75rem), those on desktop (3rem), see --ctl
  'absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] z-10 flex w-(--ctl) flex-col transition-[right] duration-200 [&>button]:size-(--ctl)! [&>button]:rounded-full [&>button]:hover:bg-sidebar-accent [&_svg]:size-5!'
/** The toolbar row at the top of graph and map leaves room for that column on the right. */
export const toolbarRight = 'right-[calc(var(--pane-r,0px)+var(--edge-r)+var(--ctl)+0.5rem)]'

/** All views to choose from in a menu; those that draw connections stand together. */
function ViewItems() {
  const { mainView, setMainView } = useApp()
  const groups: (typeof MAIN_VIEWS)[] = []
  for (const v of MAIN_VIEWS) {
    const last = groups[groups.length - 1]
    if (last && last[0].group === v.group) last.push(v)
    else groups.push([v])
  }
  return groups.map((g, i) => (
    <Fragment key={g[0].key}>
      {i > 0 && <MenuSeparator />}
      <MenuGroup>
        {g[0].group && <MenuLabel>{g[0].group}</MenuLabel>}
        {g.map((v) => (
          <MenuItem key={v.key} onClick={() => setMainView(v.key)}>
            <v.icon />
            <span className="flex-1">{v.title}</span>
            {mainView === v.key && <Check />}
          </MenuItem>
        ))}
      </MenuGroup>
    </Fragment>
  ))
}

/** The name of the view that is open; a tap switches to another. */
function ViewSwitch({ className }: { className?: string }) {
  const { mainView } = useApp()
  const active = MAIN_VIEWS.find((v) => v.key === mainView) ?? MAIN_VIEWS[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<GlassButton />} className={cn('min-w-0 shrink gap-2 pr-4 pl-5 font-semibold', className)} title={tr('views.switch')} aria-label={tr('views.switch-now', { title: active.title })}>
        <active.icon className="size-5 shrink-0 @max-[14rem]/switch:hidden" />
        <span className="truncate @max-md/bar:hidden">{active.title}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-60">
        <ViewItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Something new: what the open view is about comes first. */
function AddMenu({ className, label }: { className?: string; /** says what it does, where there is room */ label?: boolean }) {
  const { doc, user, select, mainView } = useApp()
  const [placeOpen, setPlaceOpen] = useState(false)
  const thing = (kind: string) => () => {
    // a filtered list would not show it
    useUi.getState().set({ view: 'all', listView: 'all' })
    const id = createThing(doc, user, kind)
    useUi.getState().set({ editThing: id })
    select({ kind: 'things', ids: [id] })
  }
  const items = [
    { key: '', label: tr('common.person'), icon: UserPlus, add: thing(KIND.person) },
    { key: 'orgs', label: tr('common.org'), icon: Building, add: thing(KIND.org) },
    { key: 'photos', label: tr('common.photos'), icon: ImagePlus, add: () => pickPhotos(user) },
    { key: 'documents', label: tr('common.file'), icon: FileUp, add: () => pickDocuments(user) },
    { key: 'documents', label: tr('common.text'), icon: FilePlus, add: () => void newText(user) },
    { key: 'documents', label: tr('guide.recipe'), icon: ChefHat, add: () => void newGuide('recipe', user) },
    { key: 'documents', label: tr('guide.howto'), icon: Handyman, add: () => void newGuide('howto', user) },
    { key: 'documents', label: tr('common.note'), icon: StickyNote, add: (e: React.MouseEvent) => newComment({ on: '' }, e.currentTarget.getBoundingClientRect()) },
    { key: 'documents', label: tr('common.recording'), icon: Mic, add: () => void newRecording(user) },
    { key: 'events', label: tr('common.event'), icon: CalendarPlus, add: () => select({ kind: 'event', id: createEvent(doc, user) }) },
    { key: 'places', label: tr('common.place'), icon: MapPinPlus, add: () => setPlaceOpen(true) },
  ]
  const here = mainView === 'map' ? 'places' : mainView
  items.sort((a, b) => Number(b.key === here) - Number(a.key === here))
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger render={<GlassButton />} className={cn('size-11', className)} title={tr('views.add')} aria-label={tr('views.add')}>
          <Plus className="size-6" />
          {label && <span className="ml-1.5 text-base font-medium @max-4xl/bar:hidden">{tr('views.add')}</span>}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {items.map((i) => (
            <MenuItem key={i.label} onClick={i.add}>
              <i.icon /> {i.label}
            </MenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      {placeOpen && <PlaceAddDialog onClose={() => setPlaceOpen(false)} />}
    </>
  )
}

/**
 * Phone, on top of every view: back and forward on the left, the view in the middle, something new
 * on the right. Your picture (settings, sync) stands at the bottom, next to the search (BottomBar).
 */
export function AppHeader() {
  return (
    // the view stands in the middle as long as there is room for it
    <div className="grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2">
      <span className="flex">
        <MainNav className="h-11" />
      </span>
      <ViewSwitch className="h-11 text-lg" />
      <AddMenu className="justify-self-end" />
    </div>
  )
}

/** Desktop: the top of the list card, with how much is in it as its heading. */
export function ListHeader({ title, action }: { title: string; /** small, at the right of it */ action?: ReactNode }) {
  const { setListOpen } = useApp()
  return (
    <div className="flex items-center justify-between gap-2 pl-1.5">
      <h2 className="min-w-0 truncate text-2xl font-bold tracking-tight tabular-nums">{title}</h2>
      <span className="mr-2 ml-auto shrink-0">{action}</span>
      <GlassButton className={roundButton} title={tr('views.hide-sidebar')} onClick={() => setListOpen(false)}>
        <PanelLeftClose className="size-5" />
      </GlassButton>
    </div>
  )
}

/** Back to the albums from the photos in one of them, or from all photos. */
export function AlbumsButton({ className }: { className?: string }) {
  const back = useToAlbums()
  const before = useUi((u) => pastBelow(u).at(-1))
  // the way back leads there already
  if (!back || (before?.view === 'photos' && !before.page && before.photoPage === 'albums')) return null
  return (
    <BackTo className={className} to={tr('common.albums')} onClick={back} />
  )
}

/** Back, and where that is. */
export function BackTo({ to, title = tr('views.back-to', { to }), className, onClick }: { to: string; title?: string; className?: string; onClick: () => void }) {
  return (
    <GlassButton className={cn('h-(--ctl) gap-0.5 pr-4 pl-2 text-base font-medium', className)} title={title} aria-label={tr('views.back-to', { to })} onClick={onClick}>
      <ChevronLeft className="size-6" />
      <span>{to}</span>
    </GlassButton>
  )
}

/** The views that always stand side by side, in this order. */
const FAVOURITES: MainView[] = ['contacts', 'map', 'photos', 'graph', 'facts', 'search']
/** Without room for all of them, these go one after the other. */
const LEAVE: MainView[] = ['facts', 'graph', 'photos', 'map', 'search']
/** Fewer than this many are no choice: then the button of the phone. */
const LEAST_TABS = 3
/** Room around the words of a tab, and what is there besides the tabs: the menu and the edges, in px. */
const TAB_PAD = 28, TABS_REST = 48

/**
 * Desktop: the favourite views side by side, as in the tab bar of an iPad, as many as fit in `room` px, and a
 * menu with all of them. Another view that is open stands between them and the menu.
 */
function ViewTabs({ room }: { room: number }) {
  const { mainView, setMainView } = useApp()
  const active = MAIN_VIEWS.find((v) => v.key === mainView) ?? MAIN_VIEWS[0]
  const width = (v: (typeof MAIN_VIEWS)[number]) => textWidth(v.title, `500 16px ${FONT_FAMILY}`) + TAB_PAD
  let tabs = FAVOURITES.map((key) => MAIN_VIEWS.find((v) => v.key === key)!)
  if (!tabs.includes(active)) tabs.push(active)
  for (const key of LEAVE) {
    if (tabs.reduce((sum, v) => sum + width(v), TABS_REST) <= room) break
    if (key !== active.key) tabs = tabs.filter((v) => v.key !== key)
  }
  if (tabs.length < LEAST_TABS) return <ViewSwitch className="pointer-events-auto h-12 text-base" />
  return (
    <GlassGroup still className="pointer-events-auto h-12 max-w-full p-1 text-base font-medium">
      {/* tapping the open one leads back to it from a page */}
      <Segmented fit clearable label={tr('views.switch')} value={active.key} options={tabs.map((v) => ({ value: v.key, label: v.title }))} onChange={(v) => setMainView(v || active.key)} thumb="bg-white/20" className="h-full bg-transparent p-0 text-base" />
      <DropdownMenu>
        <DropdownMenuTrigger className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/5 hover:text-foreground" title={tr('views.all')} aria-label={tr('views.all')}>
          <Ellipsis className="size-5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-60">
          <ViewItems />
        </DropdownMenuContent>
      </DropdownMenu>
    </GlassGroup>
  )
}

/** A page is this wide with a button beside it on both sides, the statistics are wider, in px. */
const PAGE_ROOM = 1180, STATS_ROOM = 1500

/**
 * Desktop, on top of every view, like on the phone: back and forward on the left, the views in the middle,
 * something new on the right. What else leads somewhere stands in the row below it, where a view has its
 * own buttons too: those begin at --row-l, and what has none leaves --row-h free if it would lie under it.
 */
export function TopBar({ page }: { /** what is open over the view */ page: Selection | null }) {
  const { listOpen, setListOpen, mainView } = useApp()
  const bar = useRef<HTMLDivElement>(null), left = useRef<HTMLDivElement>(null), right = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const needs = mainView === 'stats' && !page ? STATS_ROOM : PAGE_ROOM
  useLayoutEffect(() => {
    const el = bar.current!, main = el.parentElement!
    const measure = () => {
      const width = el.clientWidth, beside = row.current!.offsetWidth
      setRoom(width - 2 * (Math.max(left.current!.offsetWidth, right.current!.offsetWidth) + 8))
      main.style.setProperty('--row-l', beside ? `calc(var(--edge-l) + ${beside}px + 0.5rem)` : 'var(--edge-l)')
      main.style.setProperty('--row-h', beside && width < needs ? '3.5rem' : '0px')
    }
    const watch = new ResizeObserver(measure)
    for (const x of [bar, left, right, row]) watch.observe(x.current!)
    measure()
    return () => {
      watch.disconnect()
      main.style.removeProperty('--row-l')
      main.style.removeProperty('--row-h')
    }
  }, [needs])
  return (
    <div
      ref={bar}
      className="pointer-events-none absolute top-(--edge-t) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] @container/bar z-15 transition-[right] duration-200"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* the views stand in the middle as long as there is room for it */}
      <div className="grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-start gap-2">
        <div ref={left} className="pointer-events-auto w-fit">
          <MainNav forward className="h-12" />
        </div>
        <ViewTabs room={room} />
        <div ref={right} className="pointer-events-auto w-fit justify-self-end">
          <AddMenu className="h-12 w-auto pr-5 pl-3.5 @max-4xl/bar:w-12 @max-4xl/bar:px-0" label />
        </div>
      </div>
      <div className="absolute inset-x-0 top-15 flex items-start justify-between gap-2">
        <div ref={row} className="flex gap-2 [&>*]:pointer-events-auto">
          {!listOpen && (
            <GlassButton className="size-12" title={mainView === 'map' ? tr('views.all-places') : tr('views.show-contacts')} onClick={() => setListOpen(true)}>
              {mainView === 'map' ? <MapPinned className="size-5" /> : <PanelLeftOpen className="size-5" />}
            </GlassButton>
          )}
          {/* the photos have it in their own row */}
          {(mainView !== 'photos' || page) && <StepsButton />}
        </div>
        <EditPageButton page={page} className="pointer-events-auto h-12 text-base" />
      </div>
    </div>
  )
}
