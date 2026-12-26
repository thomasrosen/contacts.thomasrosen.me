import { tr } from '@/i18n'
import { Check, X } from '@/components/icons'
import type { ComponentType } from 'react'
import { cn } from '@/lib/utils'
import { Segmented } from './calendar/segmented'

export type Decision = 'no' | 'open' | 'yes'

export const DECISIONS: { value: Decision; label: string; Icon: ComponentType<{ className?: string; bold?: boolean }>; thumb: string; text: string }[] = [
  { value: 'no', label: tr('common.no'), Icon: X, thumb: 'bg-[#FF3B30] dark:bg-[#FF453A]', text: 'text-[#FF3B30] dark:text-[#FF453A]' },
  { value: 'open', label: tr('decision.open'), Icon: Question, thumb: 'bg-background dark:bg-zinc-600', text: 'text-muted-foreground' },
  { value: 'yes', label: tr('common.yes'), Icon: Check, thumb: 'bg-[#34C759] dark:bg-[#30D158]', text: 'text-[#34C759] dark:text-[#30D158]' },
]

/** a plain „?“ the same size as the icons next to it */
function Question({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center justify-center text-[0.8em] leading-none font-bold', className)} aria-hidden>
      ?
    </span>
  )
}

/** Nein · Offen · Ja side by side, the chosen one in its colour. */
export function DecisionToggle({ value, onChange, className }: { value: Decision; onChange: (d: Decision) => void; className?: string }) {
  return (
    <Segmented
      label={tr('decision.question')}
      value={value}
      onChange={onChange}
      className={cn('h-10 bg-black/[0.07] p-[3px] font-semibold dark:bg-white/10', className)}
      options={DECISIONS.map((d) => ({
        value: d.value,
        thumb: cn(d.thumb, 'shadow-sm'),
        on: d.value === 'open' ? 'text-foreground' : 'text-white',
        label: (
          <>
            <d.Icon className="size-3.5 shrink-0" bold />
            {d.label}
          </>
        ),
      }))}
    />
  )
}

/** The small round state symbol of a contact in the list (✓ green, ✕ red, ? grey outline). */
export function DecisionMark({ value, className }: { value: Decision; className?: string }) {
  const d = DECISIONS.find((x) => x.value === value)!
  return (
    <span
      className={cn(
        'inline-flex size-[22px] shrink-0 items-center justify-center rounded-full',
        value === 'open' ? 'border-[1.5px] border-muted-foreground/40 text-muted-foreground' : cn(d.thumb, 'text-white'),
        className,
      )}
    >
      <d.Icon className="size-3" bold />
    </span>
  )
}

/** Phone: Nein · Offen · Ja as three big round buttons (only choose, never move on). */
export function DecisionButtons({ value, onChange }: { value: Decision; onChange: (d: Decision) => void }) {
  return (
    <div role="radiogroup" aria-label={tr('decision.question')} className="flex items-end justify-center gap-7">
      {DECISIONS.map((d) => {
        const on = value === d.value
        return (
          <button
            key={d.value}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={d.label}
            onClick={() => onChange(d.value)}
            className="flex flex-col items-center gap-1 text-2xs font-medium text-muted-foreground"
          >
            <span
              className={cn(
                'flex size-16 items-center justify-center rounded-full shadow-lg ring-1 ring-foreground/5 transition active:scale-90',
                on ? cn(d.value === 'open' ? 'bg-zinc-500 text-white dark:bg-zinc-400' : cn(d.thumb, 'text-white')) : cn('bg-background dark:bg-muted', d.value === 'open' ? 'text-muted-foreground' : d.text),
              )}
            >
              <d.Icon className="size-7 text-3xl" bold />
            </span>
            {d.label}
          </button>
        )
      })}
    </div>
  )
}
