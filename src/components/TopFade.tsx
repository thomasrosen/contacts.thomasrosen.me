import type { CSSProperties } from 'react'
import type { MainView } from '@/context'
import { cn } from '@/lib/utils'
import type { UiState } from '@/state/ui'

/**
 * Under every bar at the top: what scrolls below it gets softly blurred towards the edge and runs out
 * into the colour behind it (`--ground`, set where that colour is painted; see .top-fade in index.css).
 * Its height is that of the bar; it runs out a little below it.
 */
export const TopFade = ({ className, style }: { className?: string; style?: CSSProperties }) => (
  <div aria-hidden style={style} className={cn('top-fade pointer-events-none absolute inset-x-0 top-0', className)}>
    <i />
    <i />
    <i />
  </div>
)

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
      return 'light-dark(var(--muted), var(--background))'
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
