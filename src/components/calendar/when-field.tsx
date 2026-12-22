import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { fieldBox } from '@/components/Grouped'
import { cn } from '@/lib/utils'
import { ApproxSelect } from './approx-select'
import { useI18n } from './lib/i18n'
import { clock, DAY, dayFrom, isoDay, isoMinutes, minuteOfDay, minutesFrom } from './lib/time'
import type { CalendarEvent } from './lib/types'
import { MiniMonth } from './mini-month'
import { SettingRow, SwitchRow } from './setting-row'

/** A date and, unless `timeless`, a time; both look like fields to fill in. */
function DateTime({ value, timeless, wrong, label, onChange }: { value: string; timeless: boolean; wrong?: boolean; label: string; onChange: (value: string) => void }) {
  const { mediumDay } = useI18n()
  const [open, setOpen] = useState(false)
  const day = dayFrom(value)
  const field = cn('h-8 px-2.5 text-sm tabular-nums transition-colors duration-300 outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring', fieldBox, wrong && 'text-destructive line-through')
  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger aria-label={label} className={cn(field, open && 'bg-foreground text-background hover:bg-foreground')}>
          {mediumDay(day)}
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 rounded-2xl p-2">
          <MiniMonth
            day={day}
            onDay={(d) => {
              onChange(isoDay(d) + value.slice(10))
              setOpen(false)
            }}
          />
        </PopoverContent>
      </Popover>
      {!timeless && <input type="time" aria-label={label} value={value.slice(11, 16)} onChange={(e) => e.target.value && onChange(`${value.slice(0, 10)}T${e.target.value}`)} className={cn('cal-pop appearance-none [&::-webkit-calendar-picker-indicator]:hidden', field)} />}
    </>
  )
}

/** Beginning and end, with how exact they are. If the beginning moves, the end moves along. */
export function WhenField({ event, color, onChange }: { event: CalendarEvent; color?: string; onChange: (change: Partial<CalendarEvent>) => void }) {
  const { t } = useI18n()
  const allDay = event.start.length === 10
  const end = event.end ?? event.start
  const setStart = (start: string) => {
    if (allDay) return onChange({ start, end: isoDay(dayFrom(end) + dayFrom(start) - dayFrom(event.start)) })
    onChange({ start, end: isoMinutes(minutesFrom(end) + minutesFrom(start) - minutesFrom(event.start)) })
  }
  const setEnd = (next: string) => {
    // an end earlier in the day than the beginning is meant for the night after
    const wrap = !allDay && next.slice(0, 10) === event.start.slice(0, 10) && minutesFrom(next) < minutesFrom(event.start)
    onChange({ end: wrap ? isoMinutes(minutesFrom(next) + DAY) : next })
  }
  const setAllDay = (on: boolean) => {
    const from = dayFrom(event.start), to = dayFrom(end)
    if (on) return onChange({ start: isoDay(from), end: isoDay(!event.end || minuteOfDay(minutesFrom(end)) > 360 ? to : Math.max(from, to - 1)), startApprox: undefined, endApprox: undefined })
    onChange({ start: `${isoDay(from)}T12:00`, end: `${isoDay(to)}T${clock(13 * 60)}` })
  }
  const wrong = allDay ? dayFrom(end) < dayFrom(event.start) : minutesFrom(end) < minutesFrom(event.start)
  return (
    <>
      <SwitchRow label={t.allDay[0].toUpperCase() + t.allDay.slice(1)} checked={allDay} onChange={setAllDay} />
      <SettingRow label={t.event.starts}>
        <DateTime label={t.event.starts} value={event.start} timeless={allDay} onChange={setStart} />
        {!allDay && <ApproxSelect color={color} value={event.startApprox} onChange={(startApprox) => onChange({ startApprox })} />}
      </SettingRow>
      <SettingRow label={t.event.ends}>
        <DateTime label={t.event.ends} value={end} timeless={allDay} wrong={wrong} onChange={setEnd} />
        {!allDay && <ApproxSelect color={color} value={event.endApprox} onChange={(endApprox) => onChange({ endApprox })} />}
      </SettingRow>
    </>
  )
}
