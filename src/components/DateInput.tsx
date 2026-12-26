import { DATE_ORDER, DATE_SEPARATOR, MONTHS_TINY } from '@/i18n/when'
import { tr } from '@/i18n'
import { useEffect, useRef } from 'react'
import { CalendarDays } from '@/components/icons'
import { APPROX_DAYS, APPROX_MONTHS, APPROX_YEARS, approxDays, approxOf, approxString, daysAsApprox, daysInMonth, EXACT, formatApproxDate, isApprox, MONTH_NAMES, parseApprox, parseDateParts, toIsoDate, type Approx, type DateParts } from '@/model/period'
import { hoursString, parseHours, type EventTime } from '@/model/events'
import { cn } from '@/lib/utils'
import { ApproxMenu } from './calendar/approx-menu'
import { DatePart, parseDay, parseMonth, parseYear } from './DatePart'

/*
 * A date where every part may be left out: day, month and year each get their own small field for
 * digits (empty = not known); the month's name stands on the top edge of its field. A calendar
 * button opens the browser's date picker for an exact date. Optionally a "≈" menu says how
 * approximate the date is, in days, months or years before (−) and/or after (+) it.
 *
 * The parts are in the order chosen in the settings (TT.MM.JJJJ, DD/MM/YYYY, YYYY-MM-DD, see
 * i18n/when.ts).
 */

/** An approximation in its unit: days, weeks, months or years. */
const inUnit = (value: number): [number, 'day' | 'week' | 'month' | 'year'] => {
  const days = approxDays(value)
  if (days) return days % 7 ? [days, 'day'] : [days / 7, 'week']
  return value % 12 ? [value, 'month'] : [value / 12, 'year']
}
const UNITS = { day: [tr('dateInput.day'), tr('dateInput.days'), tr('dateInput.unit-day')], week: [tr('dateInput.week'), tr('dateInput.weeks'), tr('dateInput.unit-week')], month: [tr('dateInput.month'), tr('dateInput.months'), tr('dateInput.unit-month')], year: [tr('dateInput.year'), tr('dateInput.years'), tr('dateInput.unit-year')] }
const unitText = (value: number) => {
  const [n, unit] = inUnit(value)
  return `${n} ${UNITS[unit][n === 1 ? 0 : 1]}`
}
/** "±5 J", "−2/+5 J", "−3 M/+1 J": the unit once where it is the same */
const approxShort = ({ earlier, later }: Approx) => {
  const text = (value: number, sign: string, unit = true) => {
    const [n, u] = inUnit(value)
    return `${sign}${n}${unit ? ` ${UNITS[u][2]}` : ''}`
  }
  if (earlier === later) return text(later, '±')
  const same = !!earlier && !!later && inUnit(earlier)[1] === inUnit(later)[1]
  return [earlier && text(earlier, '−', !same), later && text(later, '+')].filter(Boolean).join('/')
}

type Part = 'd' | 'm' | 'y'
/** The steps offered for a time of day, in hours. */
const APPROX_HOURS = [1, 2, 3, 6, 12]

/** Three letters of each month, shown above the month field so the number is easy to check. */
const MONTH_SHORT = MONTHS_TINY.map((m) => m.slice(0, 3))

/** Opens the browser's own date picker (a hidden date field) for an exact date. */
function CalendarButton({ parts, onPick }: { parts: DateParts; onPick: (p: DateParts) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const pad = (n: number) => String(n).padStart(2, '0')
  const exact = parts.y && parts.m && parts.d ? `${String(parts.y).padStart(4, '0')}-${pad(parts.m)}-${pad(parts.d)}` : ''
  return (
    <span className="relative shrink-0">
      <button
        type="button"
        className="flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        title={tr('dateInput.pick')}
        onClick={() => {
          const el = ref.current
          if (!el) return
          try {
            el.showPicker()
          } catch {
            el.focus()
          }
        }}
      >
        <CalendarDays className="size-4" />
      </button>
      <input
        ref={ref}
        type="date"
        tabIndex={-1}
        aria-hidden
        className="pointer-events-none absolute inset-0 size-full opacity-0"
        value={exact}
        onChange={(e) => {
          const p = parseDateParts(e.target.value)
          if (p.y && p.m && p.d) onPick(p)
        }}
      />
    </span>
  )
}

const APPROX_TEXTS = { exact: tr('dateInput.exact'), earlier: tr('dateInput.earlier'), later: tr('dateInput.later') }

/** "≈" of a date, in days (only when it has a day), months (a month) or years. `end`: something ends then. */
export function ApproxSelect({ value: stored, date, end, onChange }: { value: Approx; date: DateParts; end?: boolean; onChange: (a: Approx) => void }) {
  const { y: year, m: month, d: day } = date
  const value = approxOf(stored, date), on = isApprox(value)
  const groups = [month && day ? APPROX_DAYS.map(daysAsApprox) : [], month ? APPROX_MONTHS : [], APPROX_YEARS.map((n) => n * 12)]
  const steps = groups.filter((g) => g.length).flatMap((g, i) => g.map((n, k) => ({ value: n, label: unitText(n), apart: i > 0 && k === 0 })))
  return (
    <ApproxMenu
      before={value.earlier}
      after={value.later}
      steps={steps}
      end={end}
      short={approxShort(value)}
      texts={APPROX_TEXTS}
      hint={year && on ? <span className="font-medium text-foreground tabular-nums">{formatApproxDate({ y: year, m: month, d: month ? day : undefined }, value)}</span> : tr('dateInput.date-hint')}
      label={year ? tr('dateInput.exact-or-approx') : tr('dateInput.year-first')}
      disabled={!year}
      onChange={(earlier, later) => onChange({ earlier, later })}
    />
  )
}

const HOUR_STEPS = APPROX_HOURS.map((n) => ({ value: n, label: tr('dateInput.n-hours', { n }) }))

/** "≈" of a time of day, in hours; stored as "+2h/-1h" (see events.ts). */
export function HoursApproxSelect({ value: stored, end, onChange }: { value: string; end?: boolean; onChange: (approx: string) => void }) {
  const { earlier, later } = parseHours(stored)
  const short = tr('dateInput.hours-short', { x: earlier === later ? `±${later}` : [earlier && `−${earlier}`, later && `+${later}`].filter(Boolean).join('/') })
  return <ApproxMenu before={earlier} after={later} steps={HOUR_STEPS} end={end} short={short} texts={APPROX_TEXTS} hint={tr('dateInput.time-hint')} label={tr('dateInput.exact-or-approx')} onChange={(earlier, later) => onChange(hoursString({ earlier, later }))} />
}

/** A time of day: hour and minute as small fields like the parts of a date, each may stay empty. */
export function TimeInput({ value, onChange }: { value?: EventTime; onChange: (t: EventTime | undefined) => void }) {
  const part = (max: number) => (t: string) => (!t ? undefined : Number(t) <= max ? Number(t) : null)
  const width = 'w-[calc(2ch+1rem)]'
  const set = (t: EventTime) => onChange(t.h === undefined && t.min === undefined ? undefined : t)
  return (
    <fieldset className="flex min-w-0 items-center gap-x-0.5">
      <DatePart value={value?.h} digits={2} parse={part(23)} onChange={(h) => set({ ...value, h })} placeholder={tr('dateInput.hh')} title={tr('dateInput.hour-empty')} className={width} />
      <span className="text-muted-foreground/60">:</span>
      <DatePart value={value?.min} digits={2} parse={part(59)} onChange={(min) => set({ ...value, min })} placeholder={tr('dateInput.mm')} title={tr('dateInput.minute-empty')} className={width} />
    </fieldset>
  )
}

/**
 * A date of which any part may be left out, plus (with onApprox) how approximate it is.
 * Whatever is known is stored right away, no part needs another one (see toIsoDate in period.ts).
 */
export function DateInput({
  value,
  onChange,
  approx,
  onApprox,
  approxUnsigned = 1,
  yearPlaceholder = tr('common.year-placeholder'),
  autoFocus,
  className,
}: {
  value: string
  onChange: (iso: string) => void
  /** stored approximation ("+5", "-5", "+2/-5", "+3m", "+3d"), see ApproxSelect */
  approx?: string
  onApprox?: (approx: string) => void
  /** direction of an approximation stored without a sign (older data: + for a start, − for an end) */
  approxUnsigned?: 1 | -1
  yearPlaceholder?: string
  autoFocus?: boolean
  className?: string
}) {
  const parts = parseDateParts(value)

  const set = (next: DateParts) => {
    if (next.d && next.m) next = { ...next, d: Math.min(next.d, daysInMonth(next.m, next.y)) }
    const iso = toIsoDate(next)
    if (iso !== value) onChange(iso)
  }
  const setPart = (k: Part, v: number | undefined) => set({ ...parts, [k]: v })

  const fields: Record<Part, React.ReactNode> = {
    d: (
      <DatePart
        key="d"
        value={parts.d}
        digits={2}
        parse={parseDay}
        onChange={(v) => setPart('d', v)}
        placeholder={tr('dateInput.dd')}
        title={tr('dateInput.day-empty')}
        className="w-[calc(2ch+1rem)]"
      />
    ),
    m: (
      <DatePart
        key="m"
        value={parts.m}
        digits={2}
        caption={parts.m ? MONTH_SHORT[parts.m - 1] : undefined}
        parse={parseMonth}
        onChange={(v) => setPart('m', v)}
        placeholder={tr('dateInput.month-mm')}
        title={parts.m ? tr('dateInput.named-month-empty', { x: MONTH_NAMES[parts.m - 1] }) : tr('dateInput.month-empty')}
        className="w-[calc(2ch+1rem)]"
      />
    ),
    y: (
      <DatePart
        key="y"
        value={parts.y}
        digits={4}
        parse={parseYear}
        onChange={(v) => setPart('y', v)}
        placeholder={yearPlaceholder}
        title={tr('dateInput.year-empty')}
        className="w-[calc(4ch+1rem)]"
      />
    ),
  }

  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (autoFocus) box.current?.querySelector('input')?.focus()
  }, [autoFocus])

  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-0.5 gap-y-1', className)} ref={box}>
      {DATE_ORDER.map((k, i) => (
        <span key={k} className="contents">
          {i > 0 && <span className="text-muted-foreground/60">{DATE_SEPARATOR}</span>}
          {fields[k]}
        </span>
      ))}
      <CalendarButton parts={parts} onPick={set} />
      {onApprox && <ApproxSelect value={parts.y ? parseApprox(approx, approxUnsigned) : EXACT} date={parts} end={approxUnsigned === -1} onChange={(n) => onApprox(approxString(n))} />}
    </div>
  )
}
