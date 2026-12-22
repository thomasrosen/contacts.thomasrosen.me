import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { clock } from './lib/time'

/** Where the day is right now: a red line with a dot (`dot`) or the time (`label`) at its start. */
export function NowLine({ now, dot, label, className, style }: { now: number; dot?: boolean; label?: boolean; className?: string; style?: React.CSSProperties }) {
  const { t } = useI18n()
  return (
    <div data-slot="now-line" role="separator" aria-label={`${t.now}, ${clock(now)}`} style={style} className={cn('pointer-events-none flex h-0 items-center transition-[top] duration-1000 ease-linear', className)}>
      {label && <span className="rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] leading-none font-semibold text-white tabular-nums">{clock(now)}</span>}
      {dot && <span className="cal-breathe -mx-1 size-2 shrink-0 rounded-full bg-red-500" />}
      <span className={cn('h-0.5 flex-1 rounded-full', dot || label ? 'bg-red-500' : 'bg-red-500/25')} />
    </div>
  )
}
