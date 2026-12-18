import { useEffect, useRef, useState } from 'react'
import { CalendarDays, Check } from 'lucide-react'
import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList } from '@/components/ui/autocomplete'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { APPROX_YEARS, approxString, daysInMonth, MONTH_NAMES, parseApprox, parseDateParts, toIsoDate, type DateParts } from '@/model/period'
import { cn } from '@/lib/utils'

/*
 * A date where every part may be left out: day, month and year each get their own small field
 * that can be typed into or picked from a list (with an empty entry to clear it). A calendar
 * button opens the browser's date picker for an exact date. Optionally a "≈" menu says how
 * approximate the date is, in years after (+) or before (−) it.
 *
 * The parts are in the order of a German date for now (TT.MM.JJJJ, see DATE_ORDER); later this
 * can follow the place of the person.
 */

type Part = 'd' | 'm' | 'y'
const DATE_ORDER: Part[] = ['d', 'm', 'y']
const SEPARATOR = '.'

type Option = { value: string; label: string; hint?: string }
const EMPTY: Option = { value: '', label: '–', hint: 'leer lassen' }

const yearsText = (n: number) => `${n} ${n === 1 ? 'Jahr' : 'Jahre'}`

/** One part of the date: a small text field with a list. Commits what it can understand. */
function DatePart({
  value,
  options,
  parse,
  onChange,
  placeholder,
  title,
  className,
  attention,
}: {
  value?: number
  options: Option[]
  /** typed text → the part (undefined = empty), or null while it can't be understood (yet) */
  parse: (text: string) => number | undefined | null
  onChange: (v: number | undefined) => void
  placeholder: string
  title: string
  className?: string
  /** this part is still needed (e.g. the month for a typed day) */
  attention?: boolean
}) {
  // what is typed stays local until it leaves the field; the stored part is shown otherwise
  const [draft, setDraft] = useState<string | null>(null)
  const text = draft ?? (value ? String(value) : '')
  const q = (draft ?? '').trim().toLowerCase()
  const filtered = !q || (value !== undefined && q === String(value)) ? options : [EMPTY, ...options.filter((o) => o.value && (o.value.startsWith(q.replace(/^0/, '')) || o.hint?.toLowerCase().startsWith(q)))]
  return (
    <Autocomplete
      value={text}
      onValueChange={(v) => {
        setDraft(v)
        const n = parse(v.trim())
        if (n !== null && n !== value) onChange(n)
      }}
      items={options}
      filteredItems={filtered}
      itemToStringValue={(o: Option) => o.value}
      openOnInputClick
    >
      <AutocompleteInput
        className={cn(
          'h-8 min-w-0 shrink-0 rounded-md bg-muted/60 px-1 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-ring/40',
          attention && 'ring-2 ring-amber-500/50',
          className,
        )}
        inputMode="text"
        placeholder={placeholder}
        title={title}
        onBlur={() => setDraft(null)}
      />
      <AutocompleteContent className="min-w-28">
        <AutocompleteList>
          {(o: Option) => (
            <AutocompleteItem key={o.value || 'empty'} value={o}>
              <span className={cn('w-8 tabular-nums', !o.value && 'text-muted-foreground')}>{o.label}</span>
              {o.hint && <span className="flex-1 text-xs text-muted-foreground">{o.hint}</span>}
              {o.value && String(value) === o.value && <Check className="size-3.5" />}
            </AutocompleteItem>
          )}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  )
}

const DAY_OPTIONS: Option[] = [EMPTY, ...Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))]
const MONTH_OPTIONS: Option[] = [EMPTY, ...MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: String(i + 1), hint: name }))]
const yearOptions = () => {
  const now = new Date().getFullYear()
  return [EMPTY, ...Array.from({ length: now + 10 - 1900 + 1 }, (_, i) => ({ value: String(now + 10 - i), label: String(now + 10 - i) }))]
}

const parseDay = (t: string) => {
  if (!t) return undefined
  const n = /^\d{1,2}\.?$/.test(t) ? parseInt(t, 10) : NaN
  return n >= 1 && n <= 31 ? n : null
}
const parseMonth = (t: string) => {
  if (!t) return undefined
  if (/^\d{1,2}\.?$/.test(t)) {
    const n = parseInt(t, 10)
    return n >= 1 && n <= 12 ? n : null
  }
  // a month name: "mär", "Dezember" (only when it can only be one)
  const q = t.toLowerCase().replace(/\.$/, '')
  const hits = MONTH_NAMES.map((name, i) => [name.toLowerCase(), i + 1] as const).filter(([name]) => q.length >= 3 && name.startsWith(q.replace('ae', 'ä')))
  return hits.length === 1 ? hits[0][1] : null
}
const parseYear = (t: string) => (!t ? undefined : /^\d{4}$/.test(t) ? Number(t) : null)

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

/**
 * "≈": how approximate a date is, in signed years (0 = exact): first "later" (+), then exact, then
 * "earlier" (−). The real date then lies between the given date and that many years after/before it.
 */
export function ApproxSelect({ value, year, onChange }: { value: number; year?: number; onChange: (years: number) => void }) {
  const exactRef = useRef<HTMLDivElement>(null)
  const sign = (n: number) => (n > 0 ? '+' : '−')
  const span = (n: number) => (year ? (n > 0 ? `${year}…${year + n}` : `${year + n}…${year}`) : '')
  const item = (n: number) => (
    <DropdownMenuItem key={n} onClick={() => onChange(n)}>
      <span className="w-12 tabular-nums">
        {sign(n)}
        {Math.abs(n)} J
      </span>
      <span className="flex-1 text-xs text-muted-foreground">
        bis {yearsText(Math.abs(n))} {n > 0 ? 'später' : 'früher'}
      </span>
      {year && <span className="text-xs text-muted-foreground tabular-nums">{span(n)}</span>}
      {value === n ? <Check /> : <span className="size-4" />}
    </DropdownMenuItem>
  )
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        // the list is long: start at "Genau", in the middle
        if (open) requestAnimationFrame(() => requestAnimationFrame(() => exactRef.current?.scrollIntoView({ block: 'center' })))
      }}
    >
      <DropdownMenuTrigger
        disabled={!year}
        title={!year ? 'Erst das Jahr eintragen' : value ? `Ungefähr: bis zu ${yearsText(Math.abs(value))} ${value > 0 ? 'später' : 'früher'} (${span(value)})` : 'Genau, oder ungefähr?'}
        className={cn(
          'h-8 shrink-0 rounded-md px-2 text-sm tabular-nums whitespace-nowrap outline-none disabled:opacity-40',
          value ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-muted/60 text-muted-foreground',
        )}
      >
        {value ? `≈ ${sign(value)}${Math.abs(value)} J` : '≈'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[min(24rem,var(--available-height))] w-72">
        <p className="px-2 pt-1.5 pb-2 text-xs text-muted-foreground">Wie genau ist {year ?? 'das Jahr'}? Das echte Datum kann später (+) oder früher (−) liegen.</p>
        {[...APPROX_YEARS].reverse().map(item)}
        <DropdownMenuSeparator />
        <DropdownMenuItem ref={exactRef} onClick={() => onChange(0)}>
          <span className="flex-1">Genaue Angabe</span>
          {!value && <Check />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {APPROX_YEARS.map((n) => item(-n))}
      </DropdownMenuContent>
    </DropdownMenu>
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
  /** stored approximation ("+5", "-5"), see ApproxSelect */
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
        options={DAY_OPTIONS}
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
        options={MONTH_OPTIONS}
        parse={parseMonth}
        onChange={(v) => setPart('m', v)}
        placeholder="MM"
        title={parts.m ? `${MONTH_NAMES[parts.m - 1]} (kann leer bleiben)` : 'Monat (kann leer bleiben): Zahl oder Name'}
        className="w-[calc(2ch+1rem)]"
        attention={!!waiting && !waiting.m && !!waiting.d}
      />
    ),
    y: (
      <DatePart
        key="y"
        value={parts.y}
        options={yearOptions()}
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
      {onApprox && <ApproxSelect value={parts.y ? parseApprox(approx, approxUnsigned) : 0} year={parts.y} onChange={(n) => onApprox(approxString(n))} />}
    </div>
  )
}
