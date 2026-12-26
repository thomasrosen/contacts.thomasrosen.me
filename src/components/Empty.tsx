import type { ReactNode } from 'react'
import type { IconType } from '@/components/icons'
import { cn } from '@/lib/utils'

/** In the middle of a view without anything in it. `fill`: over the whole view, next to the list and the panel; else in the flow. */
export function Empty({ icon: Icon, title, text, fill, className, children }: { icon: IconType; title?: string; text?: ReactNode; fill?: boolean; className?: string; /** what to do about it */ children?: ReactNode }) {
  return (
    <div className={cn('flex flex-col items-center justify-center gap-3 px-6 text-center', fill ? 'absolute inset-0' : 'py-16', className)}>
      <Icon className="size-12 text-muted-foreground" />
      {title && <p className="font-medium">{title}</p>}
      {text && <p className="max-w-96 text-sm text-muted-foreground">{text}</p>}
      {children}
    </div>
  )
}
