import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One component in the gallery. `nr` stays the same, so it can be talked about; `base`: what of shadcn is in it. */
export type Specimen = { nr: number; name: string; file: string; base?: string[]; wide?: boolean; Demo: () => ReactNode }

/** An example with its name below. */
export const Case = ({ name, children, className }: { name?: string; children: ReactNode; className?: string }) => (
  <figure className={cn('min-w-0', className)}>
    {children}
    {name && <figcaption className="mt-1.5 text-xs text-muted-foreground">{name}</figcaption>}
  </figure>
)
export const Row = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('flex flex-wrap items-start gap-x-6 gap-y-4', className)}>{children}</div>
/** A white area with round corners, for what fills a page otherwise. */
export const Frame = ({ children, className }: { children: ReactNode; className?: string }) => <div className={cn('overflow-hidden rounded-2xl bg-background ring-1 ring-black/5 dark:ring-white/10', className)}>{children}</div>
