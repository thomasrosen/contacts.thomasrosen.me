import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { APPROX_MONTHS, APPROX_YEARS, approxOf, approxString, daysInMonth, EXACT, formatApproxDate, isApprox, MONTH_NAMES, parseApprox, parseDateParts, toIsoDate, type Approx, type DateParts } from '@/model/period'
import { hoursString, parseHours, type EventTime } from '@/model/events'
import { cn } from '@/lib/utils'
import { fieldBox } from './Grouped'

/*
 * A date where every part may be left out: day, month and year each get their own small field for
 * digits (empty = not known); the month's name stands on the top edge of its field. A calendar
 * button opens the browser's date picker for an exact date. Optionally a "≈" menu says how
 * approximate the date is, in months or years before (−) and/or after (+) it.
 *
 * The parts are in the order of a German date for now (TT.MM.JJJJ, see DATE_ORDER); later this
 * can follow the place of the person.
 */

const unitText = (months: number) => {
  const years = months % 12 === 0
  const n = years ? months / 12 : months
  return `${n} ${years ? (n === 1 ? 'Jahr' : 'Jahre') : n === 1 ? 'Monat' : 'Monate'}`
}
const hourText = (n: number) => `${n} ${n === 1 ? 'Stunde' : 'Stunden'}`
/** "−2/+5", "+5 J", "−3/+6 M", "−3 M/+1 J": the unit where it is needed to tell */
const approxShort = (a: Approx) => {
  const sides = [a.earlier && { sign: '−', n: a.earlier }, a.later && { sign: '+', n: a.later }].filter((x) => !!x)
  const unit = (n: number) => (n % 12 ? 'M' : 'J')
  const mixed = sides.length === 2 && unit(sides[0].n) !== unit(sides[1].n)
  const text = sides.map((x) => `${x.sign}${x.n % 12 ? x.n : x.n / 12}${mixed ? ` ${unit(x.n)}` : ''}`).join('/')
  return !sides.length || mixed || (sides.length === 2 && unit(sides[0].n) === 'J') ? text : `${text} ${unit(sides[0].n)}`
}

type Part = 'd' | 'm' | 'y'
/** The steps offered for a time of day, in hours. */
const APPROX_HOURS = [1, 2, 3, 6, 12]
const DATE_ORDER: Part[] = ['d', 'm', 'y']
const SEPARATOR = '.'

/** Three letters of each month, shown above the month field so the number is easy to check. */
const MONTH_SHORT = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez']

/** One part of the date: a small field for digits only. Commits what it can understand; empty = left out. */
function DatePart({
  value,
  digits,
  parse,
  onChange,
  placeholder,
  title,
  caption,
  className,
  attention,
}: {
  value?: number
  /** at most this many digits; a stored value is shown padded with zeros to it ("04") */
  digits: number
  /** typed digits → the part (undefined = empty), or null while it can't be understood (yet) */
  parse: (text: string) => number | undefined | null
  onChange: (v: number | undefined) => void
  placeholder: string
  title: string
  /** tiny text on the top edge of the field (the month's name) */
  caption?: string
  className?: string
  /** this part is still needed (e.g. the month for a typed day) */
  attention?: boolean
}) {
  // what is typed stays as it is until it leaves the field; the stored part is shown otherwise
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (value !== undefined ? String(value).padStart(digits, '0') : '')
  return (
    <span className="relative shrink-0">
      {caption && (
        <span className="pointer-events-none absolute -top-2 left-1/2 -translate-x-1/2 text-[9px] leading-none text-muted-foreground">{caption}</span>
      )}
      <input
        className={cn(
          fieldBox,
          'h-8 min-w-0 px-1 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-ring/40',
          attention && 'ring-2 ring-amber-500/50',
          className,
        )}
        inputMode="numeric"
        maxLength={digits}
        placeholder={placeholder}
        title={title}
        value={text}
        onChange={(e) => {
          const v = e.target.value.replace(/\D/g, '').slice(0, digits)
          setDraft(v)
          const n = parse(v)
          if (n !== null && n !== value) onChange(n)
        }}
        onBlur={() => setDraft(null)}
      />
    </span>
  )
}

const parseDay = (t: string) => {
  if (!t) return undefined
  const n = parseInt(t, 10)
  return n >= 1 && n <= 31 ? n : null
}
const parseMonth = (t: string) => {
  if (!t) return undefined
  const n = parseInt(t, 10)
  return n >= 1 && n <= 12 ? n : null
}
const parseYear = (t: string) => (!t ? undefined : t.length === 4 ? Number(t) : null)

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
        title="Im Kalender auswählen"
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

/** The "≈" button and its menu: how far the real date or time can lie before (−) and, independently, after (+) the given one. */
function ApproxMenu({ value, short, span, hint, steps, unit, disabled, onChange }: { value: Approx; short: string; span?: string; hint: string; steps: number[]; unit: (n: number) => string; disabled?: string; onChange: (a: Approx) => void }) {
  const on = isApprox(value)
  const column = (side: 'earlier' | 'later') => (
    <div className="min-w-0">
      <p className="px-1.5 pb-1 text-xs font-medium text-muted-foreground">{side === 'earlier' ? 'Früher (−)' : 'Später (+)'}</p>
      {[0, ...steps].map((n) => (
        <DropdownMenuItem key={n} closeOnClick={false} className="pointer-coarse:min-h-9" onClick={() => onChange({ ...value, [side]: n })}>
          <span className="flex-1 tabular-nums">{n ? `${side === 'earlier' ? '−' : '+'}${unit(n)}` : 'nicht'}</span>
          {value[side] === n ? <Check /> : <span className="size-4" />}
        </DropdownMenuItem>
      ))}
    </div>
  )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!!disabled}
        title={disabled || (on ? `Ungefähr: ${short}${span ? ` (${span})` : ''}` : 'Genau, oder ungefähr?')}
        className={cn(
          'h-8 shrink-0 rounded-md px-2 text-sm tabular-nums whitespace-nowrap outline-none disabled:opacity-40',
          on ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-muted/60 text-muted-foreground',
        )}
      >
        {on ? `≈ ${short}` : '≈'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-(--available-height) w-80">
        <p className="px-2 pt-1.5 pb-2 text-xs text-muted-foreground">
          {hint}
          {span && <span className="mt-1 block font-medium text-foreground tabular-nums">Irgendwann {span}</span>}
        </p>
        <DropdownMenuItem onClick={() => onChange(EXACT)}>
          <span className="flex-1">Genaue Angabe</span>
          {!on && <Check />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <div className="grid grid-cols-2 gap-1">
          {column('earlier')}
          {column('later')}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** "≈" of a date, in months (only when it has a month) or years. */
export function ApproxSelect({ value: stored, date, onChange }: { value: Approx; date: DateParts; onChange: (a: Approx) => void }) {
  const { y: year, m: month } = date
  const value = approxOf(stored, !!month)
  return (
    <ApproxMenu
      value={value}
      short={approxShort(value)}
      span={year && isApprox(value) ? formatApproxDate({ y: year, m: month, d: month ? date.d : undefined }, value) : ''}
      hint={`Wie genau ist das Datum? Das echte kann früher und/oder später liegen.${month ? '' : ' Monate gehen, sobald der Monat eingetragen ist.'}`}
      steps={[...(month ? APPROX_MONTHS : []), ...APPROX_YEARS.map((n) => n * 12)]}
      unit={unitText}
      disabled={year ? undefined : 'Erst das Jahr eintragen'}
      onChange={onChange}
    />
  )
}

/** "≈" of a time of day, in hours; stored as "+2h/-1h" (see events.ts). */
export function HoursApproxSelect({ value: stored, onChange }: { value: string; onChange: (approx: string) => void }) {
  const value = parseHours(stored)
  const short = `${[value.earlier && `−${value.earlier}`, value.later && `+${value.later}`].filter(Boolean).join('/')} Std.`
  return <ApproxMenu value={value} short={short} hint="Wie genau ist die Uhrzeit? Die echte kann früher und/oder später liegen." steps={APPROX_HOURS} unit={hourText} onChange={(a) => onChange(hoursString(a))} />
}

/** A time of day: hours and minutes as small fields like the parts of a date; without hours there is none. */
export function TimeInput({ value, onChange, disabled }: { value?: EventTime; onChange: (t: EventTime | undefined) => void; disabled?: boolean }) {
  const part = (max: number) => (t: string) => (!t ? undefined : Number(t) <= max ? Number(t) : null)
  const width = 'w-[calc(2ch+1rem)]'
  return (
    <fieldset className="flex min-w-0 items-center gap-x-0.5 disabled:opacity-40" disabled={disabled} title={disabled ? 'Erst den Tag eintragen' : undefined}>
      <DatePart value={value?.h} digits={2} parse={part(23)} onChange={(h) => onChange(h === undefined ? undefined : { h, min: value?.min ?? 0 })} placeholder="hh" title="Stunde (kann leer bleiben)" className={width} />
      <span className="text-muted-foreground/60">:</span>
      <DatePart value={value?.min} digits={2} parse={part(59)} onChange={(min) => value && onChange({ ...value, min: min ?? 0 })} placeholder="mm" title="Minute" className={width} />
    </fieldset>
  )
}

/**
 * A date of which any part may be left out, plus (with onApprox) how approximate it is.
 * Stores "YYYY-MM-DD", "YYYY-MM", "YYYY", "--MM-DD" or "--MM" (see period.ts). Parts that can't be
 * stored like that yet (a day without a month; without a year when `needsYear`) wait in the field
 * until the missing part is there.
 */
export function DateInput({
  value,
  onChange,
  approx,
  onApprox,
  approxUnsigned = 1,
  needsYear,
  yearPlaceholder = 'JJJJ',
  autoFocus,
  className,
}: {
  value: string
  onChange: (iso: string) => void
  /** stored approximation ("+5", "-5", "+2/-5", "+3m"), see ApproxSelect */
  approx?: string
  onApprox?: (approx: string) => void
  /** direction of an approximation stored without a sign (older data: + for a start, − for an end) */
  approxUnsigned?: 1 | -1
  /** a date only counts with a year (the start or end of a period) */
  needsYear?: boolean
  yearPlaceholder?: string
  autoFocus?: boolean
  className?: string
}) {
  const stored = parseDateParts(value)
  // parts that can't be stored yet; dropped as soon as the stored value changes
  const [pending, setPending] = useState<{ base: string; parts: DateParts } | null>(null)
  const parts = pending && pending.base === value ? pending.parts : stored
  const waiting = pending && pending.base === value ? pending.parts : null

  const set = (next: DateParts) => {
    if (next.d && next.m) next = { ...next, d: Math.min(next.d, daysInMonth(next.m, next.y)) }
    const iso = toIsoDate(next, needsYear)
    if (iso === null) return setPending({ base: value, parts: next })
    setPending(null)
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
        placeholder="TT"
        title="Tag (kann leer bleiben)"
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
        placeholder="MM"
        title={parts.m ? `${MONTH_NAMES[parts.m - 1]} (kann leer bleiben)` : 'Monat (kann leer bleiben)'}
        className="w-[calc(2ch+1rem)]"
        attention={!!waiting && !waiting.m && !!waiting.d}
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
        title={needsYear ? 'Jahr' : 'Jahr (kann leer bleiben)'}
        className="w-[calc(4ch+1rem)]"
        attention={!!waiting && needsYear && !waiting.y}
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
          {i > 0 && <span className="text-muted-foreground/60">{SEPARATOR}</span>}
          {fields[k]}
        </span>
      ))}
      <CalendarButton parts={parts} onPick={set} />
      {onApprox && <ApproxSelect value={parts.y ? parseApprox(approx, approxUnsigned) : EXACT} date={parts} onChange={(n) => onApprox(approxString(n))} />}
    </div>
  )
}
