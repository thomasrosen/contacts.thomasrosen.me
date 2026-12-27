import type { ComponentProps } from 'react'
import { DropdownMenuContent } from '@/components/ui/menu'
import { cn } from '@/lib/utils'
import { Glass } from './Glass'

/**
 * The menu of the app (ui/menu) on dense glass: put MenuItem and the like into it. It springs out of
 * its button. Only the glass and the words fade, never the box around them: glass inside something
 * half transparent shows nothing.
 */
export function GlassMenuContent({ className, children, ...props }: ComponentProps<typeof DropdownMenuContent>) {
  return (
    <DropdownMenuContent className={cn('glass-menu isolate w-auto min-w-56 overflow-visible rounded-(--glass-round) [--glass-round:1.5rem] bg-transparent p-0 text-(--glass-ink) shadow-none ring-0', className)} {...props}>
      <Glass kind="dense" />
      <div className="glass-words max-h-(--available-height) overflow-x-hidden overflow-y-auto rounded-[inherit] p-2">{children}</div>
    </DropdownMenuContent>
  )
}
