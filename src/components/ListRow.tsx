import type { ComponentProps, ReactNode } from 'react'
import { ChevronDown, ChevronRight } from '@/components/icons'
import { cn } from '@/lib/utils'

/**
 * One line of a list in a `Group`: a picture, `RowText`, and what belongs at its end. With `onClick`
 * (or as a link's inside) it is a button, else it only stands there. `top`: next to several lines of text the
 * picture stays with the first one.
 */
export function ListRow({ top, current, className, ...props }: { top?: boolean; /** what it leads to is open */ current?: boolean } & ComponentProps<'button'>) {
  return <button type="button" className={cn('flex w-full gap-3 px-3 py-2 text-left hover:bg-muted/50', top ? 'items-start' : 'items-center', current && 'bg-primary/5', className)} aria-current={current || undefined} {...props} />
}

/** What stands in a line: a name, below it smaller what tells it apart, then anything else. `wrap`: a long name takes several lines. */
export function RowText({ title, sub, wrap, children }: { title: ReactNode; sub?: ReactNode; wrap?: boolean; children?: ReactNode }) {
  return (
    <span className="min-w-0 flex-1">
      <span className={cn('block text-sm font-medium', wrap ? 'wrap-anywhere' : 'truncate')}>{title}</span>
      {sub && <RowLine>{sub}</RowLine>}
      {children}
    </span>
  )
}
/** One small line below the name. */
export const RowLine = ({ wrap, children }: { wrap?: boolean; children: ReactNode }) => <span className={cn('block text-xs text-muted-foreground', wrap ? 'wrap-anywhere' : 'truncate')}>{children}</span>

/** What somebody is in this list, small below the name: the kind of a connection, a role. */
export const RowTag = ({ children }: { children: ReactNode }) => <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">{children}</span>

/** The last line of a list that names only its beginning: leads to all of it. `sub`: what is left, in a few words. `down`: it opens right here. */
export function MoreRow({ icon, title, sub, down, onClick }: { icon: ReactNode; title: ReactNode; sub?: ReactNode; down?: boolean; onClick: () => void }) {
  const Arrow = down ? ChevronDown : ChevronRight
  return (
    <ListRow onClick={onClick}>
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&>svg]:size-4.5">{icon}</span>
      <RowText title={title} sub={sub} />
      <Arrow className="size-4 shrink-0 text-muted-foreground" />
    </ListRow>
  )
}

/** One line to choose in a small window (a search for people, organisations …). */
export function PickRow({ className, ...props }: ComponentProps<'button'>) {
  return <button type="button" className={cn('flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-sm hover:bg-muted', className)} {...props} />
}
