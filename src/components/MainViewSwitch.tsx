import { BarChart3, Building2, CalendarDays, ChartGantt, Check, ChevronDown, Globe2, List, Network, PanelLeftClose, PanelLeftOpen, TreeDeciduous } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp, type MainView } from '@/context'
import type { PresenceState } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { SyncDetails, SyncLabel, UserMenu } from './Settings'

export const MAIN_VIEWS: { key: MainView; title: string; hint: string; icon: typeof Network }[] = [
  { key: 'graph', title: 'Graph', hint: 'Wer mit wem verbunden ist', icon: Network },
  { key: 'map', title: 'Karte', hint: 'Wer wo wohnt und arbeitet', icon: Globe2 },
  { key: 'stats', title: 'Statistik', hint: 'Zahlen und Diagramme zu allen', icon: BarChart3 },
  { key: 'tree', title: 'Stammbäume', hint: 'Familien über die Generationen', icon: TreeDeciduous },
  { key: 'orgs', title: 'Organigramme', hint: 'Organisationen, Abteilungen, Rollen', icon: Building2 },
  { key: 'events', title: 'Termine', hint: 'Was war, was kommt, wer dabei war', icon: CalendarDays },
  { key: 'timeline', title: 'Zeitleiste', hint: 'Verbindungen und Geburten im Lauf der Zeit', icon: ChartGantt },
]

/** Round, slightly see-through button of the header (like the buttons in iOS). */
export const roundButton = 'flex size-11 shrink-0 items-center justify-center rounded-full text-foreground transition-colors'
/** Everything that floats above graph or map (buttons, switch, zoom): one look for all of them. */
export const floatSurface = 'bg-sidebar text-sidebar-foreground shadow-lg'
/** A pill above graph or map, as tall as „Neue Person“ (h-12, fully rounded). */
export const floatPill = cn('h-12 gap-2 rounded-full px-5 text-base hover:bg-sidebar-accent [&_svg]:size-5!', floatSurface)
/**
 * Zoom and the other round buttons of graph and map: a column top right, below the toolbar row
 * (the bottom belongs to „Neue Person“ and, on the phone, the sheet). Desktop: left of the editor card.
 */
export const controlColumn = cn(
  // as wide as the round buttons next to it: the header's on the phone (2.75rem), the view switch on desktop (3rem), see --ctl
  'absolute top-(--toolbar-top) right-[calc(var(--pane-r,0px)+var(--edge-r))] z-10 flex w-(--ctl) flex-col overflow-hidden rounded-full transition-[right] duration-200 [&>button]:size-(--ctl)! [&>button]:rounded-full [&>button]:hover:bg-sidebar-accent [&_svg]:size-5!',
  floatSurface,
)
/** The toolbar row at the top of graph and map leaves room for that column on the right. */
export const toolbarRight = 'right-[calc(var(--pane-r,0px)+var(--edge-r)+var(--ctl)+0.5rem)]'
/** On the list's background, and floating above graph or map. */
const surface = (floating?: boolean) =>
  floating ? cn(floatSurface, 'hover:bg-sidebar-accent') : 'bg-black/5 dark:bg-white/10 hover:bg-black/10 dark:hover:bg-white/15'

/**
 * The header: your picture (settings) on the left, the title in the middle (tap: sync details),
 * on the right the menu for list, graph and map (phone) or the button that hides the list (desktop).
 * floating: on the phone above graph or map, without a background of its own.
 */
export function AppHeader({ presence, count, floating, onMessage }: { presence: PresenceState[]; count?: number; floating?: boolean; onMessage: (m: string) => void }) {
  const { view, compact, setListOpen } = useApp()
  return (
    <div className="grid grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2">
      <UserMenu onMessage={onMessage} className={cn(roundButton, 'hover:opacity-85', floating && 'shadow-sm ring-2 ring-background/80')} />
      <Popover>
        <PopoverTrigger
          className={cn(
            'mx-auto flex min-w-0 max-w-full flex-col items-center rounded-full px-5 py-1 leading-tight',
            floating ? floatSurface : 'hover:bg-black/5 dark:hover:bg-white/10',
          )}
        >
          <span className="max-w-full truncate text-[17px] font-semibold">{view === 'trash' ? 'Papierkorb' : 'Kontakte'}</span>
          <span className="flex max-w-full items-center gap-1 truncate text-[11px] text-muted-foreground">
            {count !== undefined && (
              <>
                <span className="tabular-nums">{count}</span>
                <span aria-hidden>·</span>
              </>
            )}
            <SyncLabel />
          </span>
        </PopoverTrigger>
        <PopoverContent align="center" className="w-72 text-sm">
          <SyncDetails presence={presence} />
        </PopoverContent>
      </Popover>
      {compact ? (
        <ViewMenu className={cn(roundButton, surface(floating))} />
      ) : (
        <button className={cn(roundButton, surface(floating))} title="Seitenleiste ausblenden" onClick={() => setListOpen(false)}>
          <PanelLeftClose className="size-5" />
        </button>
      )}
    </div>
  )
}

type ViewItem = { key: MainView | 'list'; title: string; hint: string; icon: typeof Network }
const LIST_ITEM: ViewItem = { key: 'list', title: 'Liste', hint: 'Alle Kontakte von A bis Z', icon: List }

/** The views to choose from, the open one checked. */
function ViewItems({ items, current, onPick, align }: { items: ViewItem[]; current: ViewItem['key']; onPick: (key: ViewItem['key']) => void; align: 'start' | 'end' }) {
  return (
    <DropdownMenuContent align={align} className="w-60">
      {items.map((v) => (
        <DropdownMenuItem key={v.key} className="py-2" onClick={() => onPick(v.key)}>
          <span className="flex w-4 justify-center">{current === v.key && <Check />}</span>
          <v.icon />
          <span className="flex-1">
            <span className="block">{v.title}</span>
            <span className="block text-xs text-muted-foreground">{v.hint}</span>
          </span>
        </DropdownMenuItem>
      ))}
    </DropdownMenuContent>
  )
}

/** Phone: the menu chooses what fills the screen – list, graph or map. */
function ViewMenu({ className }: { className?: string }) {
  const { mainView, setMainView, listOpen, setListOpen } = useApp()
  const current = listOpen ? 'list' : mainView
  const items = [LIST_ITEM, ...MAIN_VIEWS]
  // The button shows the icon of the view that is open, so it reads as „switch the view“.
  const active = items.find((v) => v.key === current) ?? LIST_ITEM
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={className} title={`Ansicht: ${active.title} – wechseln`} aria-label={`Ansicht wechseln (gerade: ${active.title})`}>
        <active.icon className="size-5" />
      </DropdownMenuTrigger>
      <ViewItems
        items={items}
        current={current}
        align="end"
        onPick={(key) => {
          if (key === 'list') return setListOpen(true)
          setMainView(key)
          setListOpen(false)
        }}
      />
    </DropdownMenu>
  )
}

/**
 * Desktop, top left of graph and map: shows the list again when it is hidden, and a button with the
 * open view whose menu switches to another (side by side they don't fit next to an open editor).
 * On the phone the header's view menu does this, so nothing is shown here.
 */
export function MainViewNav() {
  const { compact, listOpen, setListOpen, mainView, setMainView } = useApp()
  if (compact) return null
  const active = MAIN_VIEWS.find((v) => v.key === mainView) ?? MAIN_VIEWS[0]
  return (
    <>
      {!listOpen && (
        <button className={cn(roundButton, 'size-12', surface(true))} title="Seitenleiste einblenden" onClick={() => setListOpen(true)}>
          <PanelLeftOpen className="size-5" />
        </button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger className={cn('flex h-12 shrink-0 items-center gap-2 rounded-full pr-4 pl-5 text-base font-medium', surface(true))} title="Ansicht wechseln" aria-label={`Ansicht wechseln (gerade: ${active.title})`}>
          <active.icon className="size-5" /> {active.title}
          <ChevronDown className="size-4 text-muted-foreground" />
        </DropdownMenuTrigger>
        <ViewItems items={MAIN_VIEWS} current={mainView} align="start" onPick={(key) => key !== 'list' && setMainView(key)} />
      </DropdownMenu>
    </>
  )
}
