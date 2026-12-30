import { Check } from '@/components/icons'
import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { cn } from '@/lib/utils'
import { MenuHelp } from '../Help'

export type ApproxStep = { value: number; label: string; /** A little gap above: another unit begins. */ apart?: boolean }

/**
 * How exact a date or time is: a picture of it on top, below it how much earlier and later it may be. The
 * colour runs from where it can begin to where it surely has begun; of an end (`end`) it runs out.
 */
export function ApproxMenu({ before, after, steps, onChange, end, color = 'var(--foreground)', short, texts, hint, label, disabled, className }: {
  /** The chosen steps by their value; 0 is exact. */
  before: number
  after: number
  steps: ApproxStep[]
  onChange: (before: number, after: number) => void
  end?: boolean
  color?: string
  /** What the button says while it isn't exact: "±1". */
  short: string
  texts: { exact: string; earlier: string; later: string }
  hint?: ReactNode
  label: string
  disabled?: boolean
  className?: string
}) {
  const exact = !before && !after
  // each step a little further out, so hours and years can both be seen
  const out = (value: number) => (value ? 0.12 + (0.34 * (steps.findIndex((s) => s.value >= value) + 1 || steps.length)) / steps.length : 0)
  const from = 50 - out(before) * 100, to = 50 + out(after) * 100
  const [first, second] = end ? [color, 'transparent'] : ['transparent', color]
  const column = (side: 'before' | 'after') => {
    const value = side === 'before' ? before : after, sign = side === 'before' ? '−' : '+'
    const set = (v: number) => (side === 'before' ? onChange(v, after) : onChange(before, v))
    return (
      <div className="min-w-0">
        <p className="px-1.5 pb-1 text-xs font-medium text-muted-foreground">{side === 'before' ? texts.earlier : texts.later}</p>
        {[{ value: 0, label: '0' } as ApproxStep, ...steps].map((s) => (
          <MenuItem key={s.value} closeOnClick={false} className={cn('pointer-coarse:min-h-9', s.apart && 'mt-1.5')} onClick={() => set(value === s.value ? 0 : s.value)}>
            <span className={cn('flex-1 tabular-nums', !s.value && 'text-muted-foreground')}>{s.value ? `${sign}${s.label}` : s.label}</span>
            {value === s.value ? <Check /> : <span className="size-4" />}
          </MenuItem>
        ))}
      </div>
    )
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-slot="approx-menu" disabled={disabled} title={label} aria-label={`${label}: ${exact ? texts.exact : short}`} className={cn('h-8 min-w-8 shrink-0 rounded-md px-2 text-sm whitespace-nowrap tabular-nums transition-colors outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40', exact ? 'bg-muted/60 text-muted-foreground' : 'bg-muted font-medium', className)}>
        {exact ? '≈' : `≈ ${short}`}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="flex max-h-[min(var(--available-height),30rem)] w-80 flex-col overflow-hidden p-0">
        <div className="shrink-0 px-3 pt-3 pb-1">
          <div aria-hidden className="relative h-8 overflow-hidden rounded-md bg-muted/60">
            <span className="absolute inset-0 transition-[--approx-from,--approx-to] duration-300 ease-out" style={{ '--approx-from': `${from}%`, '--approx-to': `${to}%`, backgroundImage: `linear-gradient(to right, ${first} var(--approx-from), ${second} var(--approx-to))`, opacity: 0.6 } as React.CSSProperties} />
            <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-foreground" />
          </div>
          {hint && <div className="mt-2 text-xs text-muted-foreground">{hint}</div>}
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain p-1.5">
          <MenuItem onClick={() => onChange(0, 0)}>
            <span className="flex-1">{texts.exact}</span>
            {exact && <Check />}
          </MenuItem>
          <MenuSeparator />
          <div className="grid grid-cols-2 gap-1">
            {column('before')}
            {column('after')}
          </div>
          <MenuHelp id="dates" />
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
