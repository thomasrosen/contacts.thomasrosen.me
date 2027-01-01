import type { ReactNode } from 'react'
import { joinWhen, splitWhen, type EventTime } from '@/model/events'
import { CalendarBelow, DateInput, HoursApproxSelect, TimeInput } from './DateInput'

/** A date of which only a part may be known, a time of day, and how exact it is. Neither needs the other. dayFor: the day a time typed on its own belongs to. `end`: something ends then. */
export function WhenInput({ value, approx, onValue, onApprox, dayFor, end }: { value: string; approx: string; onValue: (v: string) => void; onApprox: (v: string) => void; dayFor?: (t: EventTime) => string; end?: boolean }) {
  const { date, time } = splitWhen(value), timed = time?.h !== undefined
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
      <DateInput value={date} onChange={(d) => onValue(joinWhen(d, time))} approx={approx} onApprox={timed ? undefined : onApprox} approxUnsigned={end ? -1 : 1} />
      <span className="flex items-center gap-1">
        <TimeInput value={time} onChange={(t) => onValue(joinWhen(t && dayFor && !date ? dayFor(t) : date, t))} />
        {timed && <HoursApproxSelect value={approx} end={end} onChange={onApprox} />}
      </span>
    </div>
  )
}

/** One date with its name: always there, even while nothing is entered. */
export const FixedDate = ({ label, children }: { label: string; children: ReactNode }) => (
  <div><CalendarBelow className="flex items-start gap-2 px-3 py-2">
    <span className="mt-1.5 min-w-14 shrink-0 text-sm text-muted-foreground">{label}</span>
    {children}
  </CalendarBelow></div>
)
