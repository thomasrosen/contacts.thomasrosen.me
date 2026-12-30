import type { ComponentProps, ReactNode } from 'react'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { GlassButton } from './glass/GlassButton'
import { roundButton } from './MainViewSwitch'
import { TopFade } from './TopFade'
import { HelpButton } from './Help'

/**
 * A big dialog in the style of iOS sheets (Mail, Shortcuts): a header with round buttons left and
 * right and a title in the middle, the content scrolling below. Full screen on phones, where what scrolls
 * goes on under the search; `foot`: something stands below what scrolls, so all of it ends above the search.
 */
export function SheetDialog({ open = true, onOpenChange, label, foot, className, children }: { open?: boolean; onOpenChange: (open: boolean) => void; label: string; foot?: boolean; className?: string; children: ReactNode }) {
  const { compact } = useApp()
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        data-full={compact ? '' : undefined}
        data-foot={foot ? '' : undefined}
        className={cn(
          'flex gap-0 overflow-hidden bg-muted p-0 [--ground:var(--muted)]',
          compact
            ? 'top-(--seen-t) bottom-0 left-0 max-h-none w-screen max-w-none translate-x-0 translate-y-0 rounded-none pt-[env(safe-area-inset-top)] ring-0 sm:max-w-none'
            : 'h-[min(860px,var(--free-h))] sm:max-w-lg',
          !compact && className,
        )}
      >
        <DialogTitle className="sr-only">{label}</DialogTitle>
        {children}
        {compact && !foot && <TopFade from="bottom" className="z-9 h-(--bar-room)" />}
      </DialogContent>
    </Dialog>
  )
}

/** X · title and subtitle · action. The title can open something (e.g. the list on phones). */
export function SheetHeader({ left, title, subtitle, help, onTitleClick, right }: { /** the document that explains it: at the right if there is nothing else, or next to the title */ help?: string; left?: ReactNode; title: ReactNode; subtitle?: ReactNode; onTitleClick?: () => void; right?: ReactNode }) {
  return (
    <div className="grid h-17 shrink-0 grid-cols-[2.75rem_1fr_2.75rem] items-center gap-2 px-3">
      {left ?? <span />}
      <div className="flex min-w-0 items-center justify-center gap-1">
        <button className="min-w-0 text-center" onClick={onTitleClick} disabled={!onTitleClick}>
          <span className="block truncate text-lg/6 font-semibold">{title}</span>
          {subtitle && <span className="block truncate text-xs text-muted-foreground">{subtitle}</span>}
        </button>
        {help && right && <HelpButton id={help} />}
      </div>
      {right || (help ? <HelpButton id={help} size="lg" className="justify-self-end" /> : <span />)}
    </div>
  )
}

/** Of glass, like the buttons at the top of a person. `green`: adds or confirms. */
export function RoundButton({ green, title, children, ...props }: ComponentProps<'button'> & { green?: boolean; title: string }) {
  return (
    <GlassButton tint={green ? 'green' : undefined} className={cn(roundButton, 'disabled:opacity-60 [&>svg]:size-5')} title={title} aria-label={title} {...props}>
      {children}
    </GlassButton>
  )
}
