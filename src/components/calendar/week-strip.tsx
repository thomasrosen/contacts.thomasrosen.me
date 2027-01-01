import { animate, AnimatePresence, motion, useMotionValue } from 'motion/react'
import { useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { CalendarDot } from './calendar-dot'
import { DayNumber } from './day-number'
import { useI18n } from './lib/i18n'
import { spring } from './lib/motion'
import { dayOf, weekStart } from './lib/time'
import { HELD, useHold } from './lib/use-hold'
import { useStill } from './lib/use-drag'
import { turns, useSwipe } from './lib/use-swipe'

/** The seven days of a week to choose from; a swipe turns to the next week and
 * keeps the day of the week, also with a second finger while an event is carried. The dots show what the day holds. */
export function WeekStrip({ day, onDay, className }: { day: number; onDay: (day: number) => void; className?: string }) {
  const { index, now, createDay } = useCalendar(), { held, press } = useHold(createDay)
  const { t, weekday, longDay } = useI18n()
  const start = weekStart(day)
  // which way the week turns: compared with the one shown before
  const [shown, setShown] = useState({ start, way: 1 })
  if (shown.start !== start) setShown({ start, way: start > shown.start ? 1 : -1 })
  const events = index.days(start, start + 6)
  const frame = useRef<HTMLDivElement>(null), pull = useMotionValue(0)
  useStill(frame)
  const swipe = useSwipe({
    move: (by) => pull.set(by),
    end: (by, speed) => {
      const way = turns(by, speed)
      if (way) onDay(day + way * 7)
      animate(pull, 0, spring)
    },
  })
  return (
    <div ref={frame} {...swipe} data-slot="week-strip" role="group" aria-label={t.week(0)} className={cn('relative h-14 touch-pan-y overflow-hidden', className)}>
      <motion.div style={{ x: pull }} className="absolute inset-0">
        <AnimatePresence initial={false} custom={shown.way}>
          <motion.div
            key={start}
            custom={shown.way}
            variants={{ enter: (way: number) => ({ x: `${way * 100}%` }), here: { x: 0 }, leave: (way: number) => ({ x: `${-way * 100}%` }) }}
            initial="enter"
            animate="here"
            exit="leave"
            transition={spring}
            className="absolute inset-0 grid grid-cols-7"
          >
            {Array.from({ length: 7 }, (_, i) => start + i).map((d) => {
              const colors = [...new Set(events.filter((o) => o.start < (d + 1) * 1440 && o.end > d * 1440).map((o) => o.color))].slice(0, 3)
              return (
                <button key={d} type="button" aria-label={longDay(d)} aria-pressed={d === day} onClick={() => onDay(d)} {...press?.(d)} className={cn('group flex flex-col items-center justify-start rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset', held === d && HELD)}>
                  <span className="text-2xs leading-tight text-muted-foreground">{weekday(d, 'narrow')}</span>
                  <DayNumber day={d} today={d === dayOf(now)} selected={d === day} group="strip" className="text-lg transition-transform duration-200 group-active:scale-90" />
                  <span className="flex h-1.5 items-center gap-0.5">
                    {colors.map((c) => (
                      <CalendarDot key={c} color={c} className="size-1 border-0" />
                    ))}
                  </span>
                </button>
              )
            })}
          </motion.div>
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
