import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { dateFrom, dayFrom } from './lib/time'

/**
 * A day as a small calendar leaf: weekday, day, month. Of a date that is only partly known ("2019",
 * "2019-04") it shows what there is.
 */
export function DayTile({ date, size = 44, className }: { date: string; size?: number; className?: string }) {
  const { weekday, month } = useI18n()
  const [year, m, d] = date.slice(0, 10).split('-')
  const day = dayFrom(`${year}-${m ?? '01'}-${d ?? '01'}`)
  return (
    <span data-slot="day-tile" aria-hidden className={cn('flex shrink-0 flex-col items-center justify-center rounded-xl bg-muted leading-none text-foreground', className)} style={{ width: size, height: size, fontSize: size / 44 }}>
      {m && <span className="text-[9em] font-semibold text-red-500 uppercase">{d ? weekday(day, 'short') : month(day, 'short')}</span>}
      <span className={cn('font-semibold tabular-nums', d ? 'text-[17em]' : 'text-[13em]')}>{d ? dateFrom(day).day : year}</span>
      {d && <span className="text-[9em] text-muted-foreground">{month(day, 'short')}</span>}
    </span>
  )
}
