import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { CalendarDot } from './calendar-dot'
import { useI18n } from './lib/i18n'

/** "+2": what doesn't fit into a day, with the colours of what is hidden. */
export function MoreCount({ colors, className, ...props }: { colors: string[] } & ComponentProps<'button'>) {
  const { t } = useI18n()
  return (
    <button type="button" data-slot="more-count" aria-label={t.more(colors.length)} className={cn('flex h-[1.65em] items-center gap-[0.3em] rounded-[0.42em] px-[0.4em] text-[11px] leading-none font-medium text-muted-foreground tabular-nums transition-colors duration-300 hover:bg-muted hover:text-foreground', className)} {...props}>
      +{colors.length}
      <span className="flex -space-x-[0.12em]">
        {[...new Set(colors)].slice(0, 3).map((c) => (
          <CalendarDot key={c} color={c} className="size-[0.5em] border-0" />
        ))}
      </span>
    </button>
  )
}
