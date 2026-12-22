import { CalendarDays, MonitorSmartphone } from 'lucide-react'
import { useRef, useState } from 'react'
import { DatePart, parseDay, parseMonth, parseYear } from '@/components/DatePart'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { dayFrom, isoDay, today, wholeDate } from './lib/time'
import { MiniMonth } from './mini-month'

type Parts = { d?: number; m?: number; y?: number }
const partsOf = (iso: string): Parts => {
  const [y, m, d] = iso.split('-').map((x) => Number(x) || undefined)
  return { y, m, d }
}
const two = (n: number) => String(n).padStart(2, '0')
/** "2026-12-24", "2026-12", "2026"; nothing while a part in front of another is missing. */
const isoOf = ({ y, m, d }: Parts) => (!y || (d && !m) ? undefined : [String(y).padStart(4, '0'), m && two(m), d && two(d)].filter(Boolean).join('-'))

/**
 * A date in single fields for day, month and year, in the order of the language. Day and month may stay
 * empty. The button opens a small month, and from there the picker of the device.
 */
export function DateFields({ value, onChange, label, wrong, className }: { /** "2026-12-24", or only as much as is known. */ value: string; onChange: (iso: string) => void; label: string; wrong?: boolean; className?: string }) {
  const { t, dateOrder, month } = useI18n()
  const [open, setOpen] = useState(false)
  // what can't be kept yet, like a day without a month, waits in the fields
  const [waiting, setWaiting] = useState<{ of: string; parts: Parts } | null>(null)
  const native = useRef<HTMLInputElement>(null)
  const parts = waiting?.of === value ? waiting.parts : partsOf(value)
  const set = (change: Parts) => {
    const next = { ...parts, ...change }
    if (next.d && next.m) next.d = Math.min(next.d, new Date(next.y ?? 2000, next.m, 0).getDate())
    const iso = isoOf(next)
    setWaiting(iso ? null : { of: value, parts: next })
    if (iso && iso !== value) onChange(iso)
  }
  const pick = (iso: string) => {
    setWaiting(null)
    onChange(iso)
    setOpen(false)
  }
  const small = 'w-[calc(2ch+1rem)]'
  const day = value ? dayFrom(wholeDate(value)) : today()
  return (
    <fieldset data-slot="date-fields" aria-label={label} className={cn('flex min-w-0 items-center gap-x-0.5', wrong && '[&_input]:text-destructive', className)}>
      {dateOrder.map((k, i) => (
        <span key={k} className="contents">
          {i > 0 && <span className="w-0.5" />}
          {k === 'd' && <DatePart value={parts.d} digits={2} parse={parseDay} onChange={(d) => set({ d })} placeholder={t.date.d} title={t.date.day} className={small} />}
          {k === 'm' && <DatePart value={parts.m} digits={2} parse={parseMonth} onChange={(m) => set({ m })} placeholder={t.date.m} title={t.date.month} caption={parts.m ? month(dayFrom(`2000-${two(parts.m)}-01`), 'short') : undefined} className={small} attention={!!parts.d && !parts.m} />}
          {k === 'y' && <DatePart value={parts.y} digits={4} parse={parseYear} onChange={(y) => set({ y })} placeholder={t.date.y} title={t.date.year} className="w-[calc(4ch+1rem)]" attention={!parts.y} />}
        </span>
      ))}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger aria-label={t.date.pick} title={t.date.pick} className={cn('flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', open && 'bg-muted text-foreground')}>
          <CalendarDays className="size-4" />
        </PopoverTrigger>
        <PopoverContent align="end" className="w-80 gap-1 rounded-2xl p-2">
          <MiniMonth day={day} onDay={(d) => pick(isoDay(d))} />
          <span className="relative border-t pt-1">
            <button
              type="button"
              className="flex min-h-9 w-full items-center gap-2 rounded-lg px-2 text-left text-sm transition-colors outline-none hover:bg-muted focus-visible:bg-muted"
              onClick={() => {
                try {
                  native.current?.showPicker()
                } catch {
                  native.current?.focus()
                }
              }}
            >
              <MonitorSmartphone className="size-4 text-muted-foreground" /> {t.date.device}
            </button>
            <input ref={native} type="date" tabIndex={-1} aria-hidden value={value.length === 10 ? value : ''} onChange={(e) => e.target.value && pick(e.target.value)} className="pointer-events-none absolute inset-0 size-full opacity-0" />
          </span>
        </PopoverContent>
      </Popover>
    </fieldset>
  )
}
