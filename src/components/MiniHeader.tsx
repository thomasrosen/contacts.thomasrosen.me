import { useApp, type MainView } from '@/context'
import { cn } from '@/lib/utils'
import type { Side } from '@/state/panes'
import { useUi } from '@/state/ui'
import { MAIN_VIEWS } from './MainViewSwitch'
import { WindowDots } from './WindowDots'

/** Desktop, on top of a view on the small card: the dots of a window and its name. */
export function MiniHeader({ view, side }: { view: MainView; side: Side }) {
  const { compact } = useApp(), { swap, closeSmall } = useUi.getState()
  if (compact) return null
  return (
    <div data-side={side} className={cn('pointer-events-none absolute inset-x-0 top-0 z-10 grid grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center gap-2 px-3 pt-3 pb-2')}>
      <span className="pointer-events-auto flex justify-self-start">
        <WindowDots onClose={closeSmall} onExpand={swap} />
      </span>
      <span className="min-w-0 truncate px-1 text-center text-lg font-semibold">{MAIN_VIEWS.find((v) => v.key === view)?.title}</span>
      <span />
    </div>
  )
}
