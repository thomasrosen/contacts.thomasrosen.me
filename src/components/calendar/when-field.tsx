import { fieldBox } from '@/components/Grouped'
import { cn } from '@/lib/utils'
import { ApproxSelect } from './approx-select'
import { DateFields } from './date-fields'
import { useI18n } from './lib/i18n'
import { clock, DAY, dayFrom, isoDay, isoMinutes, minuteOfDay, minutesFrom, wholeDate } from './lib/time'
import type { CalendarEvent } from './lib/types'
import { SwitchRow } from './setting-row'

/** One end of an event: its date in parts, the time once the day is known, and how exact both are. */
function Moment({ label, value, timeless, wrong, end, approx, color, onChange, onApprox }: { label: string; value: string; timeless: boolean; wrong?: boolean; end?: boolean; approx?: string; color?: string; onChange: (value: string) => void; onApprox: (approx: string | undefined) => void }) {
  const time = value.slice(11, 16)
  return (
    <div className="@container/when flex items-start gap-x-1 px-3 pt-3 pb-2">
      <span className="w-12 shrink-0 text-sm leading-8">{label}</span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-end gap-x-1 gap-y-2">
        <DateFields label={label} value={value.slice(0, 10)} wrong={wrong} onChange={(date) => onChange(date.length === 10 && time ? `${date}T${time}` : date)} />
        {!timeless && <input type="time" aria-label={label} value={time} onChange={(e) => e.target.value && onChange(`${value.slice(0, 10)}T${e.target.value}`)} className={cn('cal-pop h-8 appearance-none px-2 text-sm tabular-nums outline-none focus:ring-2 focus:ring-ring/40 [&::-webkit-calendar-picker-indicator]:hidden', fieldBox, wrong && 'text-destructive')} />}
        {/* in a line of its own at both ends, or beside the date at both */}
        <span className="flex w-full justify-end @min-[27rem]/when:w-auto">
          <ApproxSelect value={approx} onChange={onApprox} timeless={timeless} end={end} color={color} />
        </span>
      </span>
    </div>
  )
}

/** Beginning and end, each as exact as it is known. If the beginning moves, the end moves along. */
export function WhenField({ event, color, onChange }: { event: CalendarEvent; color?: string; onChange: (change: Partial<CalendarEvent>) => void }) {
  const { t } = useI18n()
  const timeless = event.start.length <= 10
  const end = event.end ?? event.start
  const known = (iso: string) => iso.length >= 10
  const setStart = (start: string) => {
    if (start.length <= 10 && !timeless) return onChange({ start, end: end.slice(0, start.length) })
    // from one whole date to another the event keeps its length
    if (!known(start) || !known(event.start) || !known(end)) return onChange({ start })
    if (timeless) return onChange({ start, end: isoDay(dayFrom(end) + dayFrom(start) - dayFrom(event.start)) })
    onChange({ start, end: isoMinutes(minutesFrom(end) + minutesFrom(start) - minutesFrom(event.start)) })
  }
  const setEnd = (next: string) => {
    if (next.length <= 10 && !timeless) return onChange({ start: event.start.slice(0, 10), end: next })
    // an end earlier in the day than the beginning is meant for the night after
    const wrap = !timeless && next.slice(0, 10) === event.start.slice(0, 10) && minutesFrom(next) < minutesFrom(event.start)
    onChange({ end: wrap ? isoMinutes(minutesFrom(next) + DAY) : next })
  }
  const setAllDay = (on: boolean) => {
    const from = dayFrom(wholeDate(event.start)), to = Math.max(from, dayFrom(wholeDate(end)))
    if (on) return onChange({ start: isoDay(from), end: isoDay(!event.end || minuteOfDay(minutesFrom(end)) > 360 ? to : Math.max(from, to - 1)), startApprox: undefined, endApprox: undefined })
    onChange({ start: `${isoDay(from)}T12:00`, end: `${isoDay(to)}T${clock(13 * 60)}` })
  }
  const wrong = timeless ? wholeDate(end) < wholeDate(event.start) : minutesFrom(end) < minutesFrom(event.start)
  return (
    <>
      <SwitchRow label={t.allDay[0].toUpperCase() + t.allDay.slice(1)} checked={timeless} onChange={setAllDay} />
      <Moment label={t.event.starts} value={event.start} timeless={timeless} color={color} approx={event.startApprox} onChange={setStart} onApprox={(startApprox) => onChange({ startApprox })} />
      <Moment end label={t.event.ends} value={end} timeless={timeless} wrong={wrong} color={color} approx={event.endApprox} onChange={setEnd} onApprox={(endApprox) => onChange({ endApprox })} />
    </>
  )
}
