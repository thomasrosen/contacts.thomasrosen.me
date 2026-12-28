import type { ReactNode } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { appleGreen } from './Grouped'

/**
 * A big dialog in the style of iOS sheets (Mail, Shortcuts): a header with round buttons left and
 * right and a title in the middle, the content scrolling below. Full screen on phones.
 */
export function SheetDialog({ open = true, onOpenChange, label, className, children }: { open?: boolean; onOpenChange: (open: boolean) => void; label: string; className?: string; children: ReactNode }) {
  const { compact } = useApp()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        data-full={compact ? '' : undefined}
        className={cn(
          'flex gap-0 overflow-hidden bg-muted p-0 dark:bg-background',
          compact
            ? 'top-(--seen-t) left-0 h-dvh max-h-none w-screen max-w-none translate-x-0 translate-y-0 rounded-none pt-[env(safe-area-inset-top)] pb-(--safe-b) ring-0 sm:max-w-none'
            : 'h-[min(860px,var(--free-h))] sm:max-w-lg',
          !compact && className,
        )}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {children}
      </DialogContent>
    </Dialog>
  )
}

/** X · title and subtitle · action. The title can open something (e.g. the list on phones). */
export function SheetHeader({ left, title, subtitle, onTitleClick, right }: { left?: ReactNode; title: ReactNode; subtitle?: ReactNode; onTitleClick?: () => void; right?: ReactNode }) {
  return (
    <div className="grid h-16 shrink-0 grid-cols-[2.5rem_1fr_2.5rem] items-center gap-2 px-3">
      {left ?? <span />}
      <button className="min-w-0 text-center" onClick={onTitleClick} disabled={!onTitleClick}>
        <span className="block truncate text-sm font-semibold">{title}</span>
        {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
      </button>
      {right ?? <span />}
    </div>
  )
}

export function RoundButton({ green, title, onClick, disabled, children }: { green?: boolean; title: string; onClick: () => void; disabled?: boolean; children: ReactNode }) {
  return (
    <button
      className={cn(
        'flex size-10 shrink-0 items-center justify-center rounded-full transition active:scale-95 disabled:opacity-60',
        green ? appleGreen : 'bg-background shadow-xs hover:bg-background/70 dark:bg-muted',
      )}
      title={title}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  )
}
