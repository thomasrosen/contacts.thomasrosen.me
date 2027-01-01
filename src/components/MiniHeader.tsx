import { useApp, type MainView } from '@/context'
import { cn } from '@/lib/utils'
import type { Side } from '@/state/panes'
import { useUi } from '@/state/ui'
import { MAIN_VIEWS } from './MainViewSwitch'
import { StepsPlace } from './SheetNav'
import { WindowDots } from './WindowDots'

/** Desktop, on top of a view on the small card: the dots of a window and its name; at the left the way back stands there too. */
export function MiniHeader({ view, side }: { view: MainView; side: Side }) {
  const { compact } = useApp(), { swap, closeSmall } = useUi.getState()
  if (compact) return null
  return (
    <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center gap-2 px-3 pt-3 pb-2 [&>*]:pointer-events-auto">
      {side === 'left' && <StepsPlace level={1} card className="[--ctl:2.75rem]" />}
      <WindowDots onClose={closeSmall} onExpand={swap} />
      {/* a map says itself what it is, and is as often dark as light */}
      <span className={cn('min-w-0 truncate text-lg font-semibold', view === 'map' && 'sr-only')}>{MAIN_VIEWS.find((v) => v.key === view)?.title}</span>
    </div>
  )
}
