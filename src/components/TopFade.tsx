import type { CSSProperties } from 'react'
import { useApp, type MainView } from '@/context'
import { cn } from '@/lib/utils'
import type { UiState } from '@/state/ui'

/**
 * Under every bar at the top: what scrolls below it gets softly blurred towards the edge and runs out
 * into the colour behind it (`--ground`, set where that colour is painted; see .top-fade in index.css).
 * Its height is that of the bar; it runs out a little below it. `from="bottom"`: the same for a bar at the
 * bottom. `round`: it runs out to the left and right too, for a bar that does not reach from edge to edge.
 */
export const TopFade = ({ from = 'top', round, className, style }: { from?: 'top' | 'bottom'; round?: boolean; className?: string; style?: CSSProperties }) => (
  <div aria-hidden style={style} data-from={from} data-round={round || undefined} className={cn('top-fade pointer-events-none absolute inset-x-0', from === 'top' ? 'top-0' : 'bottom-0', className)}>
    <i />
    <i />
    <i />
  </div>
)

/** Under the search at the bottom of every view (BottomBar): on the phone from edge to edge, on desktop only around the field. */
export function SearchFade() {
  const { compact, selection } = useApp()
  if (!compact) return <TopFade from="bottom" round className="right-(--pane-r) left-(--pane-l) z-9 mx-auto h-[calc(var(--edge-b)+3rem)] max-w-152 transition-[right] duration-200" />
  // with a sheet pulled down the search stands above it; the fade goes on behind its round corners
  return <TopFade from="bottom" className={cn('z-9', selection.kind === 'none' ? 'h-[calc(var(--edge-b)+3rem)]' : 'bottom-[calc(var(--sheet-peek)-2rem)] h-23')} />
}

const PAPER = 'light-dark(#fafafa, var(--background))'

/** The colour a view stands on. The map has none: there it is only blurred. */
export function viewGround(view: MainView, calendar: UiState['calendar']): string {
  switch (view) {
    case 'map':
      return 'transparent'
    case 'contacts':
      return 'var(--sidebar)'
    case 'facts':
    case 'topics':
    case 'search':
      return 'var(--muted)'
    case 'documents':
    case 'notes':
      return 'light-dark(var(--muted), var(--background))'
    case 'recipes':
      return 'var(--guide-page)'
    case 'stats':
      return PAPER
    case 'events':
      return calendar.mode === 'list' || calendar.mode === 'past' ? PAPER : 'var(--background)'
    case 'graph':
    case 'tree':
      return 'color-mix(in oklab, var(--muted) 30%, var(--background))'
    case 'orgs':
      return 'var(--chart-ground)'
    case 'photos':
      return 'var(--background)'
  }
}
