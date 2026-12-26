import { Minus, Plus } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** A small number to count up and down. */
export function Stepper({ value, min = 0, max = 99, onChange, label, format = String, className }: { value: number; min?: number; max?: number; onChange: (n: number) => void; label: string; format?: (n: number) => string; className?: string }) {
  const step = (by: number) => onChange(Math.min(max, Math.max(min, value + by)))
  return (
    <span data-slot="stepper" role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={value} aria-valuemin={min} aria-valuemax={max} aria-valuetext={format(value)} onKeyDown={(e) => (e.key === 'ArrowUp' || e.key === 'ArrowDown') && (e.preventDefault(), step(e.key === 'ArrowUp' ? 1 : -1))} className={cn('flex items-center rounded-full bg-muted/60 outline-none focus-visible:ring-2 focus-visible:ring-ring', className)}>
      <Button tabIndex={-1} variant="ghost" size="icon" className="rounded-full" aria-hidden disabled={value <= min} onClick={() => step(-1)}>
        <Minus />
      </Button>
      <span key={value} className="cal-pop min-w-8 px-1 text-center text-sm tabular-nums">
        {format(value)}
      </span>
      <Button tabIndex={-1} variant="ghost" size="icon" className="rounded-full" aria-hidden disabled={value >= max} onClick={() => step(1)}>
        <Plus />
      </Button>
    </span>
  )
}
