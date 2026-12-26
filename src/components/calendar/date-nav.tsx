import { ChevronDown, ChevronLeft, ChevronRight } from '@/components/icons'
import { AnimatePresence, motion } from 'motion/react'
import { useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { spring } from './lib/motion'
import { MiniMonth } from './mini-month'

/** Back, today, forward. */
export function DateNav({ onStep, onToday, here, className }: { onStep: (by: -1 | 1) => void; onToday: () => void; here?: boolean; className?: string }) {
  const { t } = useI18n()
  const button = 'size-10 rounded-full hover:bg-sidebar-accent [&_svg]:size-5!'
  return (
    <div data-slot="date-nav" role="group" className={cn('flex h-12 w-fit shrink-0 items-center rounded-full bg-(--float,var(--sidebar)) p-1 text-sidebar-foreground shadow-lg dark:ring-1 dark:ring-white/10 dark:ring-inset', className)}>
      <Button variant="ghost" className={button} aria-label={t.previous} onClick={() => onStep(-1)}>
        <ChevronLeft />
      </Button>
      <Button variant="ghost" className={cn('h-10 rounded-full px-3 text-base transition-colors duration-300 hover:bg-sidebar-accent', here ? 'text-muted-foreground' : 'text-red-500 hover:text-red-500')} onClick={onToday}>
        {t.today}
      </Button>
      <Button variant="ghost" className={button} aria-label={t.next} onClick={() => onStep(1)}>
        <ChevronRight />
      </Button>
    </div>
  )
}

/** The month that is shown; it rolls on with the days. A tap opens a small month to jump from, or what `picker` makes of it. */
export function DateTitle({ day, range = 1, onDay, picker, className }: { day: number; range?: number; onDay: (day: number) => void; picker?: (pick: (day: number) => void) => ReactNode; className?: string }) {
  const { month, day: format } = useI18n()
  const [open, setOpen] = useState(false)
  const name = month(day), year = format(day, { year: 'numeric' })
  const [shown, setShown] = useState({ day, name, way: 1 })
  const pick = (d: number) => {
    setOpen(false)
    onDay(d)
  }
  if (shown.name !== name) setShown({ day, name, way: day > shown.day ? 1 : -1 })
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-slot="date-title" className={cn('flex h-12 min-w-0 items-center gap-1.5 rounded-full bg-(--float,var(--sidebar)) pr-3.5 pl-5 text-lg font-semibold text-sidebar-foreground shadow-lg dark:ring-1 dark:ring-white/10 dark:ring-inset transition-colors hover:bg-sidebar-accent', className)}>
        <span className="relative flex overflow-hidden">
          <AnimatePresence initial={false} mode="popLayout" custom={shown.way}>
            <motion.span
              key={name}
              custom={shown.way}
              variants={{ enter: (w: number) => ({ y: `${w * 100}%`, opacity: 0 }), here: { y: 0, opacity: 1 }, leave: (w: number) => ({ y: `${-w * 100}%`, opacity: 0 }) }}
              initial="enter"
              animate="here"
              exit="leave"
              transition={spring}
              className="block"
            >
              {name}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="font-normal text-muted-foreground tabular-nums">{year}</span>
        <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform duration-300 ease-(--cal-ease)', open && 'rotate-180')} />
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2">
        {picker ? picker(pick) : <MiniMonth day={day} range={range} onDay={pick} />}
      </PopoverContent>
    </Popover>
  )
}
