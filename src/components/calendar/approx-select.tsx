import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { approxString, parseApprox } from './lib/approx'
import { useI18n } from './lib/i18n'
import { Stepper } from './stepper'

const MOST = 12

/**
 * How exact a time is: how many hours it may be earlier and later. The bar shows it as it will look in
 * the calendar. The value is kept as "+2h/-1h".
 */
export function ApproxSelect({ value, onChange, color = 'var(--foreground)', className }: { value?: string; onChange: (value: string | undefined) => void; color?: string; className?: string }) {
  const { t } = useI18n()
  const a = parseApprox(value), exact = !a.before && !a.after
  const set = (before: number, after: number) => onChange(approxString({ before, after, unit: 'h' }) || undefined)
  const short = a.before === a.after ? `±${a.after}` : [a.before && `−${a.before}`, a.after && `+${a.after}`].filter(Boolean).join('/')
  // the bar covers six hours to each side
  const at = (h: number) => `${50 + (Math.max(-6, Math.min(6, h)) / 6) * 50}%`
  return (
    <Popover>
      <PopoverTrigger data-slot="approx-select" aria-label={`${t.event.approx}: ${exact ? t.event.exact : short}`} className={cn('flex h-8 min-w-8 items-center justify-center rounded-md px-1.5 text-sm tabular-nums transition-colors hover:bg-muted', exact ? 'text-muted-foreground/70' : 'bg-muted/60 font-medium', className)}>
        {exact ? '≈' : short}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-3 rounded-2xl p-4">
        <div className="relative h-7">
          <span aria-hidden className="absolute inset-0 rounded-md transition-opacity duration-300" style={{ background: `linear-gradient(to right, transparent ${at(-a.before)}, ${color} ${at(a.after)})`, opacity: 0.55 }} />
          <span aria-hidden className="absolute -inset-y-1 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-foreground" />
        </div>
        <div className="flex justify-between">
          <Stepper label={t.approx.earlier('')} value={a.unit === 'h' ? a.before : 0} max={MOST} format={(n) => (n ? `−${t.duration.hours(n)}` : '0')} onChange={(n) => set(n, a.after)} />
          <Stepper label={t.approx.later('')} value={a.unit === 'h' ? a.after : 0} max={MOST} format={(n) => (n ? `+${t.duration.hours(n)}` : '0')} onChange={(n) => set(a.before, n)} />
        </div>
      </PopoverContent>
    </Popover>
  )
}
