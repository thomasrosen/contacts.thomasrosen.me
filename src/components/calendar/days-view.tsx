import { useCallback, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { cn } from '@/lib/utils'
import { weekStart } from './lib/time'
import { TimeGrid, type TimeGridHandle } from './time-grid'
import { WeekStrip } from './week-strip'

export type DaysViewProps = {
  days: number
  /** Where it starts; later `ref.goTo` moves it. */
  day: number
  onDay?: (day: number) => void
  /** With the days of the week above, to choose from. */
  strip?: boolean
  /** Where zooming starts; `onHourHeight` tells what it became. */
  hourHeight?: number
  onHourHeight?: (px: number) => void
  bottom?: number
  ref?: Ref<TimeGridHandle>
}

/** One day, a few or a whole week with their hours. */
export function DaysView({ days, day, onDay, strip, hourHeight, onHourHeight, bottom, ref, className }: DaysViewProps & { className?: string }) {
  const grid = useRef<TimeGridHandle>(null)
  const [first, setFirst] = useState(day)
  const start = days === 7 ? weekStart(day) : day
  const goTo = useCallback((d: number, smooth?: boolean) => {
    setFirst(d)
    grid.current?.goTo(d, smooth)
  }, [])
  useImperativeHandle(ref, () => ({ goTo, zoom: (factor) => grid.current?.zoom(factor) }), [goTo])
  const settle = useCallback(
    (d: number) => {
      setFirst(d)
      onDay?.(d)
    },
    [onDay],
  )
  return (
    <div data-slot="days-view" className={cn('flex h-full min-w-0 flex-col', className)}>
      {strip && <WeekStrip day={first} onDay={(d) => goTo(d)} className="mx-2 shrink-0" />}
      <TimeGrid ref={grid} days={days} day={start} onDay={settle} headings={!strip} hourHeight={hourHeight} onHourHeight={onHourHeight} bottom={bottom} className={cn('min-h-0 flex-1', strip && 'border-t')} />
    </div>
  )
}
