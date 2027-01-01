import { ChevronDown } from '@/components/icons'
import { useLayoutEffect, useRef, useState } from 'react'
import { DAY_PICKER } from '@/i18n/dayPicker'
import { cn } from '@/lib/utils'
import { MONTH_NAMES } from '@/model/period'
import type { CalendarSpan } from '@/state/ui'
import { dayFrom, isoDay, weekStart } from './calendar/lib/time'
import { MiniMonth } from './calendar/mini-month'
import { todayIso, turned } from './calendarPlace'

const FIRST = 1800, AHEAD = 100
const cell = 'flex h-10 items-center justify-center rounded-full text-sm tabular-nums transition-colors hover:bg-foreground/6'
const chosen = 'bg-foreground font-semibold text-background hover:bg-foreground'

/**
 * Choosing a year, a month in it, or a day in that: as far as `span` asks for. Any year is two taps away.
 * `known`: years of which there is something; the others are pale. `choosing`: it is for the field of a date,
 * beginning at `day`; `chosen` if that field holds just this day.
 */
export function TimePicker({ span, day, known, choosing, chosen: whole, onPick }: { span: CalendarSpan; day: string; known?: ReadonlySet<number>; choosing?: boolean; chosen?: boolean; onPick: (day: string) => void }) {
  const [at, setAt] = useState(day)
  const [step, setStep] = useState<'year' | 'month' | 'day'>(span === 'year' || span === 'month' ? span : 'day')
  // typed meanwhile, in the fields above it
  const [seen, setSeen] = useState(day)
  if (seen !== day) {
    setSeen(day)
    setAt(day)
  }
  const year = Number(at.slice(0, 4)), first = Math.min(FIRST, year), today = todayIso(), now = Number(today.slice(0, 4))
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const el = box.current, on = el?.querySelector('[aria-pressed=true]')?.getBoundingClientRect(), all = el?.getBoundingClientRect()
    // only the years move, not the page around them
    if (step === 'year' && el && on && all) el.scrollTop += on.top + on.height / 2 - all.top - all.height / 2
  }, [step])
  const pick = (next: string, from: 'year' | 'month') => {
    if (span === from) return onPick(next)
    setAt(next)
    setStep(from === 'year' ? 'month' : 'day')
  }
  if (step === 'year')
    return (
      <div ref={box} className="grid h-72 grid-cols-4 gap-1 overflow-y-auto overscroll-contain p-1">
        {Array.from({ length: now + AHEAD - first + 1 }, (_, i) => first + i).map((y) => (
          <button key={y} type="button" aria-pressed={y === year} className={cn(cell, known && !known.has(y) && 'text-muted-foreground/60', y === now && 'font-semibold text-red-500', y === year && chosen)} onClick={() => pick(turned('year', at, y - year), 'year')}>
            {y}
          </button>
        ))}
      </div>
    )
  if (step === 'month')
    return (
      <div className="p-1">
        <button type="button" className="flex h-9 items-center gap-1 rounded-full px-3 text-base font-semibold tabular-nums hover:bg-foreground/6" onClick={() => setStep('year')}>
          {year} <ChevronDown className="size-4 text-muted-foreground" />
        </button>
        <div className="mt-1 grid grid-cols-3 gap-1">
          {MONTH_NAMES.map((name, m) => {
            const iso = turned('month', at, m + 1 - Number(at.slice(5, 7)))
            return (
              <button key={name} type="button" aria-pressed={iso.slice(0, 7) === day.slice(0, 7)} className={cn(cell, iso.slice(0, 7) === today.slice(0, 7) && 'font-semibold text-red-500', iso.slice(0, 7) === day.slice(0, 7) && chosen)} onClick={() => pick(iso, 'month')}>
                {name}
              </button>
            )
          })}
        </div>
      </div>
    )
  const d = dayFrom(at)
  return (
    <MiniMonth
      locale={DAY_PICKER}
      day={span === 'week' ? weekStart(d) : d}
      range={span === 'week' ? 7 : 1}
      choosing={choosing}
      chosen={whole ? dayFrom(day) : undefined}
      onDay={(x) => onPick(isoDay(x))}
      onTitle={(x) => {
        setAt(isoDay(x))
        setStep('year')
      }}
    />
  )
}
