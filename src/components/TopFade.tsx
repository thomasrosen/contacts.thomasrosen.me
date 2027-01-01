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

/** At the bottom of every view, under the search that stands over it (BottomBar): on the phone from edge to edge, on desktop only around the field. */
export function SearchFade() {
  const { compact, small } = useApp()
  return compact || small ? <TopFade from="bottom" className="z-9 h-[calc(var(--edge-b)+3rem)]" /> : <TopFade from="bottom" round className="z-9 mx-auto h-[calc(var(--edge-b)+3rem)] max-w-152" />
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
    case 'tasks':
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
