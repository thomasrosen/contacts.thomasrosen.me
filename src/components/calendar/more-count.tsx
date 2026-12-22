import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'

/** "+2": how many more there are than fit into a day. */
export function MoreCount({ count, className, ...props }: { count: number } & ComponentProps<'button'>) {
  const { t } = useI18n()
  return (
    <button type="button" data-slot="more-count" aria-label={t.more(count)} className={cn('cal-pop rounded-[3px] px-1 text-[11px] leading-[1.65em] font-medium text-muted-foreground tabular-nums transition-colors duration-300 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', className)} {...props}>
      +{count}
    </button>
  )
}
