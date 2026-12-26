import { tr } from '@/i18n'
import { Check, X } from '@/components/icons'
import { useRef, useState, type ComponentType, type PointerEvent } from 'react'
import { cn } from '@/lib/utils'

export type Decision = 'no' | 'open' | 'yes'

export const DECISIONS: { value: Decision; label: string; Icon: ComponentType<{ className?: string; bold?: boolean }>; thumb: string; text: string }[] = [
  { value: 'no', label: tr('common.no'), Icon: X, thumb: 'bg-[#FF3B30] dark:bg-[#FF453A]', text: 'text-[#FF3B30] dark:text-[#FF453A]' },
  { value: 'open', label: tr('decision.open'), Icon: Question, thumb: 'bg-background dark:bg-zinc-600', text: 'text-muted-foreground' },
  { value: 'yes', label: tr('common.yes'), Icon: Check, thumb: 'bg-[#34C759] dark:bg-[#30D158]', text: 'text-[#34C759] dark:text-[#30D158]' },
]

const PAD = 3

/** a plain „?“ the same size as the icons next to it */
function Question({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center justify-center text-[0.8em] leading-none font-bold', className)} aria-hidden>
      ?
    </span>
  )
}

/**
 * Nein · Offen · Ja as a round segmented control like on iOS: tap a segment, or drag the knob and
 * let go where it should snap.
 */
export function DecisionToggle({ value, onChange, className }: { value: Decision; onChange: (d: Decision) => void; className?: string }) {
  const box = useRef<HTMLDivElement>(null)
  const start = useRef<{ x: number; moved: boolean } | null>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const index = DECISIONS.findIndex((d) => d.value === value)
  const pos = drag ?? index
  const hot = Math.round(pos)

  /** pointer x → knob position 0…2 (centre of the knob under the finger) */
  const at = (clientX: number) => {
    const r = box.current!.getBoundingClientRect()
    const w = (r.width - 2 * PAD) / 3
    return Math.min(2, Math.max(0, (clientX - r.left - PAD - w / 2) / w))
  }
  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    start.current = { x: e.clientX, moved: false }
  }
  const move = (e: PointerEvent) => {
    const s = start.current
    if (!s) return
    if (!s.moved && Math.abs(e.clientX - s.x) > 4) s.moved = true
    if (s.moved) setDrag(at(e.clientX))
  }
  const up = (e: PointerEvent) => {
    if (!start.current) return
    start.current = null
    setDrag(null)
    const next = DECISIONS[Math.round(at(e.clientX))].value
    if (next !== value) onChange(next)
  }

  return (
    <div
      ref={box}
      role="radiogroup"
      aria-label={tr('decision.question')}
      className={cn('relative flex h-10 touch-none rounded-full bg-black/[0.07] select-none dark:bg-white/10', className)}
      style={{ padding: PAD }}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={() => {
        start.current = null
        setDrag(null)
      }}
    >
      <span
        aria-hidden
        className={cn('absolute rounded-full shadow-sm', DECISIONS[hot].thumb, drag === null && 'transition-[transform,background-color] duration-200 ease-out')}
        style={{ top: PAD, bottom: PAD, left: PAD, width: `calc((100% - ${2 * PAD}px) / 3)`, transform: `translateX(${pos * 100}%)` }}
      />
      {DECISIONS.map((d, i) => (
        <button
          key={d.value}
          type="button"
          role="radio"
          aria-checked={value === d.value}
          // the pointer handlers above decide; this is for the keyboard only
          onClick={(e) => e.detail === 0 && onChange(d.value)}
          className={cn(
            'relative z-[1] flex min-w-0 flex-1 items-center justify-center gap-1 rounded-full px-2 text-sm font-semibold whitespace-nowrap transition-colors',
            i === hot ? (d.value === 'open' ? 'text-foreground' : 'text-white') : 'text-foreground/70',
          )}
        >
          <d.Icon className="size-3.5 shrink-0" bold />
          {d.label}
        </button>
      ))}
    </div>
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
