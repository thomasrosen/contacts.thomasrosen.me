import type { CSSProperties } from 'react'
import { cn } from '@/lib/utils'
import type { CategoryInfo } from '@/model/ops'
import { markOf, readMark } from '@/model/mark'
import { symbolPath } from './symbols'

/**
 * What a category is shown with: its symbol, in its colour if it has one, or only the colour as a dot (model/mark.ts).
 * As large as the text around it.
 */
export function Mark({ mark, className, style }: { mark: string | undefined; className?: string; style?: CSSProperties }) {
  const { icon, color, emoji } = readMark(mark), path = icon && symbolPath(icon)
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center justify-center leading-none', className)} style={style}>
      {path ? (
        <svg viewBox="0 -960 960 960" className="size-[1.2em]! shrink-0" fill={color || 'currentColor'}>
          <path d={path} />
        </svg>
      ) : color ? (
        <span className="size-[0.66em] shrink-0 rounded-full ring-1 ring-black/10 ring-inset dark:ring-white/20" style={{ background: color }} />
      ) : (
        emoji
      )}
    </span>
  )
}

/** That of a kind of connection: most only have a colour, so a small dot. */
export const LinkMark = ({ c, className }: { c: Pick<CategoryInfo, 'color' | 'icon'>; className?: string }) =>
  c.icon ? <Mark mark={markOf(c.icon, c.color)} className={cn('-mx-0.5 text-sm', className)} /> : <span className={cn('inline-block size-2.5 shrink-0 rounded-full', className)} style={{ background: c.color }} />
