import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/*
 * The parts of the "verwalten" dialogs (categories, roles, templates): a white card per entry on
 * the grey sheet, in it labelled lines with filled fields.
 */

export const cardClass = 'overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10'

export const inputClass = 'h-9 w-full min-w-0 rounded-lg bg-muted px-3 text-sm outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring/40'

/** A dropdown that looks like the fields. */
export const selectClass = 'flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40'

/** One labelled line. `top`: the label stays beside the first field when there is more below it. */
export function FormRow({ label, top, children }: { label: string; top?: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex gap-3 px-3 py-2', top ? 'items-start' : 'items-center')}>
      <span className={cn('w-20 shrink-0 text-sm text-muted-foreground sm:w-24', top && 'pt-2')}>{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}
