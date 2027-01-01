import { GlassButton, GlassGroup } from '@/components/glass/GlassButton'
import { tr } from '@/i18n'
import { BarChart, BookUser, Building, CalendarDays, Check, ChefHat, ChevronDown, Ellipsis, Files, Globe, Graph, Images, Lightbulb, MessageSquareText, Plus, Search, StickyNote, Tree, Checklist } from '@/components/icons'
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator, MenuSub, MenuSubContent, MenuSubTrigger } from '@/components/ui/menu'
import { useApp, type MainView, type Selection } from '@/context'
import { FONT_FAMILY, textWidth } from '@/lib/textWidth'
import { cn } from '@/lib/utils'
import { Segmented } from './calendar/segmented'
import { StepsButton } from './photo/Steps'
import { AddItems } from './AddItems'
import { EditPageButton, StepsPlace, STEPS_WIDTH } from './SheetNav'
import { MenuHelp } from './Help'
import { panesOf, useUi } from '@/state/ui'

/**
 * In the order of the menu; neighbours of the same `part` stand together, under `group` if they have a name.
 * Address book, files, notes and recipes are the same with something else in it at first (model/gridViews.ts).
 */
export const MAIN_VIEWS: { key: MainView; title: string; icon: typeof Graph; part: string; group?: string }[] = [
  { key: 'contacts', title: tr('views.address-book'), icon: BookUser, part: 'all' },
  { key: 'graph', title: tr('common.graph'), icon: Graph, part: 'all' },
  { key: 'search', title: tr('views.search'), icon: Search, part: 'find' },
  { key: 'map', title: tr('common.map'), icon: Globe, part: 'find' },
  { key: 'events', title: tr('common.calendar'), icon: CalendarDays, part: 'find' },
  { key: 'tasks', title: tr('common.tasks'), icon: Checklist, part: 'find' },
  { key: 'tree', title: tr('common.family-trees'), icon: Tree, part: 'links', group: tr('common.connections') },
  { key: 'orgs', title: tr('common.org-charts'), icon: Building, part: 'links', group: tr('common.connections') },
  { key: 'files', title: tr('common.files'), icon: Files, part: 'files' },
  { key: 'photos', title: tr('common.photos'), icon: Images, part: 'files' },
  { key: 'recipes', title: tr('views.recipes'), icon: ChefHat, part: 'files' },
  { key: 'notes', title: tr('common.notes'), icon: StickyNote, part: 'files' },
  { key: 'facts', title: tr('common.facts'), icon: MessageSquareText, part: 'more' },
  { key: 'topics', title: tr('common.things'), icon: Lightbulb, part: 'more' },
  { key: 'stats', title: tr('common.statistics'), icon: BarChart, part: 'more' },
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
/** That column with the view's options above it (ViewOptions), as buttons of their own. */
export function Controls({ options, children }: { options: ReactNode; /** the buttons on the glass; none while there is nothing to see */ children?: ReactNode }) {
  return (
    <div data-tree-ui className="pointer-events-none absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] z-10 grid justify-items-end gap-2 transition-[right] duration-200 [&>*]:pointer-events-auto" onPointerDown={(e) => e.stopPropagation()}>
      {options}
      {children && <GlassGroup className={cn(controlColumn, 'relative top-auto right-auto')}>{children}</GlassGroup>}
    </div>
  )
}
/** The toolbar row at the top of graph and map leaves room for that column on the right. */
export const toolbarRight = 'right-[calc(var(--pane-r,0px)+var(--edge-r)+var(--ctl)+0.5rem)]'

/** Views to choose from in a menu: all of them, with the help below. */
function ViewItems({ views = MAIN_VIEWS }: { views?: typeof MAIN_VIEWS }) {
  const { mainView, setMainView } = useApp()
  const groups: (typeof MAIN_VIEWS)[] = []
  for (const v of views) {
    const last = groups[groups.length - 1]
    if (last && last[0].part === v.part) last.push(v)
    else groups.push([v])
  }
  return [...groups.map((g, i) => (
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
  )), <MenuHelp key="help" id="views" />]
}

/** Phone: the views that stand in the menu right away. */
const FIRST: MainView[] = ['contacts', 'graph', 'map', 'events']
/** Phone: those few, and the others in a menu of their own. */
export function FirstViewItems() {
  const { mainView, setMainView } = useApp()
  return (
    <MenuGroup>
      {FIRST.map((key) => MAIN_VIEWS.find((v) => v.key === key)!).map((v) => (
        <MenuItem key={v.key} onClick={() => setMainView(v.key)}>
          <v.icon />
          <span className="flex-1">{v.title}</span>
          {mainView === v.key && <Check />}
        </MenuItem>
      ))}
      <MenuSub>
        <MenuSubTrigger>
          <Ellipsis />
          <span className="flex-1">{tr('common.more')}</span>
          {!FIRST.includes(mainView) && <Check />}
        </MenuSubTrigger>
        <MenuSubContent className="w-60">
          <ViewItems views={MAIN_VIEWS.filter((v) => !FIRST.includes(v.key))} />
        </MenuSubContent>
      </MenuSub>
    </MenuGroup>
  )
}

/** Desktop, without room for the favourites: the name of the view that is open; a click switches to another. */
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<GlassButton />} className={cn('size-11', className)} title={tr('views.add')} aria-label={tr('views.add')}>
        <Plus className="size-6" />
        {label && <span className="ml-1.5 text-base font-medium @max-4xl/bar:hidden">{tr('views.add')}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <AddItems />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Phone, on top of every view: back and the menu with the views on the left, the name of the view in the middle,
 * as that of a page (PageHeader), something new on the right. Your picture (settings, sync) stands at the bottom, next to the search (BottomBar).
 */
export function AppHeader() {
  const { mainView } = useApp(), { title } = MAIN_VIEWS.find((v) => v.key === mainView) ?? MAIN_VIEWS[0]
  return (
    // the name stands in the middle as long as there is room for it
    <div className="grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2">
      <StepsPlace level={0} />
      {/* on glass over the map, which can be dark or light behind it */}
      {mainView === 'map' ? <GlassGroup className="h-11 min-w-0 px-5 text-lg font-semibold">{title}</GlassGroup> : <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{title}</span>}
      <AddMenu className="justify-self-end" />
    </div>
  )
}

/** The views that always stand side by side, in this order: first the two that show everything. */
const FAVOURITES: MainView[] = ['contacts', 'graph', 'map', 'photos', 'search']
/** Without room for all of them, these go one after the other. */
const LEAVE: MainView[] = ['photos', 'map', 'search', 'graph']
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
  const { mainView } = useApp(), photos = useUi((u) => [panesOf(u).big, panesOf(u).small].some((x) => x && 'view' in x && x.view === 'photos'))
  const bar = useRef<HTMLDivElement>(null), right = useRef<HTMLDivElement>(null), row = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState(0)
  const needs = mainView === 'stats' && !page ? STATS_ROOM : PAGE_ROOM
  useLayoutEffect(() => {
    const el = bar.current!, main = el.parentElement!
    const measure = () => {
      const width = el.clientWidth, beside = row.current!.offsetWidth
      setRoom(width - 2 * (Math.max(STEPS_WIDTH, right.current!.offsetWidth) + 8))
      main.style.setProperty('--row-l', beside ? `calc(var(--edge-l) + ${beside}px + 0.5rem)` : 'var(--edge-l)')
      main.style.setProperty('--row-h', beside && width < needs ? '3.5rem' : '0px')
    }
    const watch = new ResizeObserver(measure)
    for (const x of [bar, right, row]) watch.observe(x.current!)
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
      className="pointer-events-none absolute top-(--edge-t) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] @container/bar z-15 transition-[left,right] duration-450 ease-[cubic-bezier(0.3,0.75,0.1,1)] in-data-[panes=moving]:z-25"
      data-top-bar
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* the views stand in the middle as long as there is room for it; where back leads is only said in what they leave free */}
      <div className="grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-start gap-2">
        <StepsPlace level={0} />
        <ViewTabs room={room} />
        <div ref={right} className="pointer-events-auto w-fit justify-self-end">
          <AddMenu className="h-12 w-auto pr-5 pl-3.5 @max-4xl/bar:w-12 @max-4xl/bar:px-0" label />
        </div>
      </div>
      <div className="absolute inset-x-0 top-15 flex items-start justify-between gap-2">
        <div ref={row} className="flex gap-2 [&>*]:pointer-events-auto">
          {/* the photos have it in their own row */}
          {!photos && <StepsButton />}
        </div>
        <EditPageButton page={page} className="pointer-events-auto h-12 text-base" />
      </div>
    </div>
  )
}
