import { tr } from '@/i18n'
import { BarChart, BookUser, Building, CalendarDays, CalendarPlus, Check, ChevronDown, ChevronLeft, FilePlus, Files, FileUp, Globe, ImagePlus, Images, Lightbulb, MapPinned, MapPinPlus, MessageSquareText, Mic, Network, PanelLeftClose, PanelLeftOpen, Plus, Tree, UserPlus } from '@/components/icons'
import { Fragment, useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuGroup, MenuItem, MenuLabel, MenuSeparator } from '@/components/ui/menu'
import { useApp, type MainView, type Selection } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { createEvent } from '@/model/events'
import { createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { pastBelow, useUi } from '@/state/ui'
import { useToAlbums } from './photo/albums'
import { StepsButton } from './photo/Steps'
import { newRecording, newText, pickDocuments } from './doc/add'
import { pickPhotos } from './pickPhotos'
import { PlaceAddDialog } from './PlaceAdd'
import { SearchField } from './Search'
import { UserMenu } from './Settings'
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
]

/** Round, slightly see-through button of the header (like the buttons in iOS). */
export const roundButton = 'flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors'
/** Everything that floats above graph or map (buttons, switch, zoom): one look for all of them. */
export const floatSurface = 'bg-sidebar text-sidebar-foreground shadow-lg'
/** A pill above graph or map, fully rounded. */
export const floatPill = cn('h-12 gap-2 rounded-full px-5 text-base hover:bg-sidebar-accent [&_svg]:size-5!', floatSurface)
/**
 * Zoom and the other round buttons of graph and map: a column on the right, below the header.
 * Desktop: left of the editor card.
 */
export const controlColumn = cn(
  // as wide as the round buttons next to it: the header's on the phone (2.75rem), those on desktop (3rem), see --ctl
  'absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] z-10 flex w-(--ctl) flex-col overflow-hidden rounded-full transition-[right] duration-200 [&>button]:size-(--ctl)! [&>button]:rounded-full [&>button]:hover:bg-sidebar-accent [&_svg]:size-5!',
  floatSurface,
)
/** The toolbar row at the top of graph and map leaves room for that column on the right. */
export const toolbarRight = 'right-[calc(var(--pane-r,0px)+var(--edge-r)+var(--ctl)+0.5rem)]'
/** On the list's background, and floating above graph or map. */
const surface = (floating?: boolean) => (floating ? cn(floatSurface, 'hover:bg-sidebar-accent') : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15')

/** The name of the view that is open; a tap switches to another. */
function ViewSwitch({ className }: { className?: string }) {
  const { mainView, setMainView } = useApp()
  const active = MAIN_VIEWS.find((v) => v.key === mainView) ?? MAIN_VIEWS[0]
  // those that draw connections stand together
  const groups: (typeof MAIN_VIEWS)[] = []
  for (const v of MAIN_VIEWS) {
    const last = groups[groups.length - 1]
    if (last && last[0].group === v.group) last.push(v)
    else groups.push([v])
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('flex min-w-0 items-center justify-center gap-2 rounded-full pr-4 pl-5 font-semibold', className)} title={tr('views.switch')} aria-label={tr('views.switch-now', { title: active.title })}>
        <active.icon className="size-5 shrink-0 @max-[14rem]/switch:hidden" />
        <span className="truncate @max-md/bar:hidden">{active.title}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-60">
        {groups.map((g, i) => (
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
        ))}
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
    { key: 'documents', label: tr('common.recording'), icon: Mic, add: () => void newRecording(user) },
    { key: 'events', label: tr('common.event'), icon: CalendarPlus, add: () => select({ kind: 'event', id: createEvent(doc, user) }) },
    { key: 'places', label: tr('common.place'), icon: MapPinPlus, add: () => setPlaceOpen(true) },
  ]
  const here = mainView === 'map' ? 'places' : mainView
  items.sort((a, b) => Number(b.key === here) - Number(a.key === here))
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(roundButton, className)} title={tr('views.add')} aria-label={tr('views.add')}>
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
 * Phone, on top of every view: your picture (settings, sync) on the left, the view in the middle,
 * something new on the right. floating: above a view, without a background of its own.
 */
export function AppHeader({ presence, floating, onMessage }: { presence: PresenceState[]; floating?: boolean; onMessage: (m: string) => void }) {
  return (
    // the view stands in the middle as long as there is room for it
    <div className="grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2">
      <span className="flex gap-2">
        <UserMenu presence={presence} onMessage={onMessage} className={cn(roundButton, 'hover:opacity-85', floating && 'shadow-sm ring-2 ring-background/80')} />
        <MainNav className={cn('h-11', surface(floating))} />
      </span>
      <ViewSwitch className={cn('h-11 text-lg', surface(floating))} />
      <AddMenu className={cn('justify-self-end', surface(floating))} />
    </div>
  )
}

/** Desktop: the top of the list card. */
export function ListHeader({ presence, title, onMessage }: { presence: PresenceState[]; title: string; onMessage: (m: string) => void }) {
  const { setListOpen } = useApp()
  return (
    <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
      <UserMenu presence={presence} onMessage={onMessage} className={cn(roundButton, 'hover:opacity-85')} />
      <span className="truncate text-center text-sm text-muted-foreground tabular-nums">
        {title}
      </span>
      <button className={cn(roundButton, surface())} title={tr('views.hide-sidebar')} onClick={() => setListOpen(false)}>
        <PanelLeftClose className="size-5" />
      </button>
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
    <button className={cn('flex h-(--ctl) shrink-0 items-center gap-0.5 rounded-full pr-4 pl-2 text-base font-medium transition-colors hover:bg-sidebar-accent', floatSurface, className)} title={title} aria-label={tr('views.back-to', { to })} onClick={onClick}>
      <ChevronLeft className="size-6" />
      <span className="@max-3xl/bar:hidden">{to}</span>
    </button>
  )
}

/** Desktop, on top of every view: the search on the left, the view in the middle, something new on the right. With the list hidden also your picture. */
export function TopBar({ presence, onMessage, page }: { presence: PresenceState[]; onMessage: (m: string) => void; /** what is open over the view */ page: Selection | null }) {
  const { listOpen, setListOpen, mainView, filter } = useApp()
  return (
    <div
      className="pointer-events-none absolute top-(--edge-t) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] @container/bar z-15 transition-[right] duration-200"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* the view stands in the middle as long as there is room for it; what is searched for needs some */}
      <div className={cn('grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-2', filter.tokens.length ? '@7xl/bar:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]' : '@2xl/bar:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]')}>
      <div className="flex min-w-0 gap-2 [&>*]:pointer-events-auto">
      {!listOpen && (
        <>
          <UserMenu presence={presence} onMessage={onMessage} className={cn(roundButton, 'size-12 shadow-lg hover:opacity-85')} />
          {mainView === 'map' ? (
            <button className={cn('flex h-12 shrink-0 items-center gap-2 rounded-full px-4 text-base font-medium', surface(true))} title={tr('views.all-places')} onClick={() => setListOpen(true)}>
              <MapPinned className="size-5" />
              <span className="@max-3xl/bar:hidden">{tr('common.places')}</span>
            </button>
          ) : (
            <button className={cn(roundButton, 'size-12', surface(true))} title={tr('views.show-contacts')} onClick={() => setListOpen(true)}>
              <PanelLeftOpen className="size-5" />
            </button>
          )}
        </>
      )}
      <MainNav forward className={cn('h-12', floatSurface)} />
      {mainView === 'photos' && !page && <AlbumsButton className="@max-3xl/bar:w-12 @max-3xl/bar:justify-center @max-3xl/bar:px-0" />}
      <SearchField />
      </div>
      <ViewSwitch className={cn('pointer-events-auto h-12 text-base', surface(true))} />
      <div className="flex justify-end gap-2 [&>*]:pointer-events-auto">
      <StepsButton />
      <EditPageButton page={page} className={cn('h-12 text-base', surface(true))} />
      <AddMenu className={cn('h-12 w-auto pr-5 pl-3.5 @max-4xl/bar:w-12 @max-4xl/bar:px-0', surface(true))} label />
      </div>
      </div>
    </div>
  )
}
