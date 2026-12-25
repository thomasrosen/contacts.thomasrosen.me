import { BarChart3, Building2, CalendarDays, CalendarPlus, ChartGantt, Check, ChevronDown, ChevronLeft, FilePlus, FileText, FileUp, Globe2, ImagePlus, Images, List, MapPinPlus, Mic, Network, PanelLeftClose, PanelLeftOpen, Plus, TreeDeciduous, UserPlus } from 'lucide-react'
import { useState } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp, type MainView } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { createEvent } from '@/model/events'
import { createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { useUi } from '@/state/ui'
import { useToAlbums } from './photo/albums'
import { newRecording, newText, pickDocuments } from './doc/add'
import { pickPhotos } from './pickPhotos'
import { PlaceAddDialog } from './PlaceAdd'
import { SearchField } from './Search'
import { UserMenu } from './Settings'

export const MAIN_VIEWS: { key: MainView; title: string; hint: string; icon: typeof Network }[] = [
  { key: 'graph', title: 'Graph', hint: 'Wer mit wem verbunden ist', icon: Network },
  { key: 'map', title: 'Karte', hint: 'Wer wo wohnt und arbeitet', icon: Globe2 },
  { key: 'photos', title: 'Fotos', hint: 'Bilder und Alben', icon: Images },
  { key: 'documents', title: 'Dokumente', hint: 'PDFs, Tabellen, Texte, Aufnahmen', icon: FileText },
  { key: 'events', title: 'Termine', hint: 'Was war, was kommt, wer dabei war', icon: CalendarDays },
  { key: 'timeline', title: 'Zeitleiste', hint: 'Verbindungen und Geburten im Lauf der Zeit', icon: ChartGantt },
  { key: 'tree', title: 'Stammbäume', hint: 'Familien über die Generationen', icon: TreeDeciduous },
  { key: 'orgs', title: 'Organigramme', hint: 'Organisationen, Abteilungen, Rollen', icon: Building2 },
  { key: 'stats', title: 'Statistik', hint: 'Zahlen und Diagramme zu allen', icon: BarChart3 },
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

type ViewItem = { key: MainView | 'list'; title: string; hint: string; icon: typeof Network }
const LIST_ITEM: ViewItem = { key: 'list', title: 'Liste', hint: 'Alle Kontakte von A bis Z', icon: List }

/** The name of the view that is open; a tap switches to another. Phone: the list is one of them. */
function ViewSwitch({ className }: { className?: string }) {
  const { compact, mainView, setMainView, listOpen, setListOpen } = useApp()
  const items = compact ? [LIST_ITEM, ...MAIN_VIEWS] : MAIN_VIEWS
  const current = compact && listOpen ? 'list' : mainView
  const active = items.find((v) => v.key === current) ?? items[0]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('flex shrink-0 items-center justify-center gap-2 rounded-full pr-4 pl-5 font-semibold', className)} title="Ansicht wechseln" aria-label={`Ansicht wechseln (gerade: ${active.title})`}>
        <active.icon className="size-5" />
        <span className="@max-md/bar:hidden">{active.title}</span>
        <ChevronDown className="size-4 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="center" className="w-68">
        {items.map((v) => (
          <DropdownMenuItem
            key={v.key}
            className="py-2"
            onClick={() => {
              if (v.key === 'list') return setListOpen(true)
              setMainView(v.key)
              if (compact) setListOpen(false)
            }}
          >
            <span className="flex w-4 justify-center">{current === v.key && <Check />}</span>
            <v.icon />
            <span className="flex-1">
              <span className="block">{v.title}</span>
              <span className="block text-xs text-muted-foreground">{v.hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Something new: what the open view is about comes first. */
function AddMenu({ className, label }: { className?: string; /** says what it does, where there is room */ label?: boolean }) {
  const { doc, user, select, mainView, compact, listOpen } = useApp()
  const [placeOpen, setPlaceOpen] = useState(false)
  const thing = (kind: string) => () => {
    // a filtered list would not show it
    useUi.getState().set({ view: 'all', listView: 'all' })
    const id = createThing(doc, user, kind)
    useUi.getState().set({ editThing: id })
    select({ kind: 'things', ids: [id] })
  }
  const items = [
    { key: '', label: 'Person', icon: UserPlus, add: thing(KIND.person) },
    { key: 'orgs', label: 'Organisation', icon: Building2, add: thing(KIND.org) },
    { key: 'photos', label: 'Fotos', icon: ImagePlus, add: () => pickPhotos(user) },
    { key: 'documents', label: 'Dokument', icon: FileUp, add: () => pickDocuments(user) },
    { key: 'documents', label: 'Text', icon: FilePlus, add: () => void newText(user) },
    { key: 'documents', label: 'Aufnahme', icon: Mic, add: () => void newRecording(user) },
    { key: 'events', label: 'Termin', icon: CalendarPlus, add: () => select({ kind: 'event', id: createEvent(doc, user) }) },
    { key: 'places', label: 'Ort', icon: MapPinPlus, add: () => setPlaceOpen(true) },
  ]
  const here = compact && listOpen ? '' : mainView
  items.sort((a, b) => Number(b.key === here) - Number(a.key === here))
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger className={cn(roundButton, className)} title="Hinzufügen" aria-label="Hinzufügen">
          <Plus className="size-6" />
          {label && <span className="ml-1.5 text-base font-medium @max-4xl/bar:hidden">Hinzufügen</span>}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-52">
          {items.map((i) => (
            <DropdownMenuItem key={i.label} className="py-2" onClick={i.add}>
              <i.icon /> {i.label}
            </DropdownMenuItem>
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
    <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
      <UserMenu presence={presence} onMessage={onMessage} className={cn(roundButton, 'hover:opacity-85', floating && 'shadow-sm ring-2 ring-background/80')} />
      <ViewSwitch className={cn('mx-auto h-11 text-[17px]', surface(floating))} />
      <AddMenu className={surface(floating)} />
    </div>
  )
}

/** Desktop: the top of the list card. */
export function ListHeader({ presence, count, onMessage }: { presence: PresenceState[]; count: number; onMessage: (m: string) => void }) {
  const { setListOpen, view } = useApp()
  return (
    <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
      <UserMenu presence={presence} onMessage={onMessage} className={cn(roundButton, 'hover:opacity-85')} />
      <span className="truncate text-center text-sm text-muted-foreground tabular-nums">
        {count.toLocaleString('de')} {view === 'trash' ? 'im Papierkorb' : count === 1 ? 'Kontakt' : 'Kontakte'}
      </span>
      <button className={cn(roundButton, surface())} title="Seitenleiste ausblenden" onClick={() => setListOpen(false)}>
        <PanelLeftClose className="size-5" />
      </button>
    </div>
  )
}

/** Back to the albums from the photos in one of them, or from all photos. */
export function AlbumsButton({ className }: { className?: string }) {
  const back = useToAlbums()
  if (!back) return null
  return (
    <BackTo className={className} to="Alben" onClick={back} />
  )
}

/** Back, and where that is. */
export function BackTo({ to, title = `Zurück zu ${to}`, className, onClick }: { to: string; title?: string; className?: string; onClick: () => void }) {
  return (
    <button className={cn('flex h-(--ctl) shrink-0 items-center gap-0.5 rounded-full pr-4 pl-2 text-base font-medium transition-colors hover:bg-sidebar-accent', floatSurface, className)} title={title} aria-label={`Zurück zu ${to}`} onClick={onClick}>
      <ChevronLeft className="size-6" />
      <span className="@max-3xl/bar:hidden">{to}</span>
    </button>
  )
}

/** Desktop, on top of every view: the search on the left, the view in the middle, something new on the right. With the list hidden also your picture. */
export function TopBar({ presence, onMessage }: { presence: PresenceState[]; onMessage: (m: string) => void }) {
  const { listOpen, setListOpen, mainView } = useApp()
  return (
    <div
      className="pointer-events-none absolute top-(--edge-t) right-[calc(var(--pane-r,0px)+var(--edge-r))] left-[calc(var(--pane-l,0px)+var(--edge-l))] @container/bar z-15 transition-[right] duration-200"
      onPointerDown={(e) => e.stopPropagation()}
    >
      {/* the view stands in the middle as long as there is room for it */}
      <div className="grid grid-cols-[minmax(0,1fr)_auto_auto] items-start gap-2 @2xl/bar:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
      <div className="flex min-w-0 gap-2 [&>*]:pointer-events-auto">
      {!listOpen && (
        <>
          <UserMenu presence={presence} onMessage={onMessage} className={cn(roundButton, 'size-12 shadow-lg hover:opacity-85')} />
          <button className={cn(roundButton, 'size-12', surface(true))} title="Seitenleiste einblenden" onClick={() => setListOpen(true)}>
            <PanelLeftOpen className="size-5" />
          </button>
        </>
      )}
      {mainView === 'photos' && <AlbumsButton className="@max-3xl/bar:w-12 @max-3xl/bar:justify-center @max-3xl/bar:px-0" />}
      <SearchField />
      </div>
      <ViewSwitch className={cn('pointer-events-auto h-12 text-base', surface(true))} />
      <AddMenu className={cn('pointer-events-auto h-12 w-auto justify-self-end pr-5 pl-3.5 @max-4xl/bar:w-12 @max-4xl/bar:px-0', surface(true))} label />
      </div>
    </div>
  )
}
