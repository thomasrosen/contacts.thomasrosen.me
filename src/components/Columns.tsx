import type { ReactNode } from 'react'
import { useWide } from '@/hooks/useEditing'
import { cn } from '@/lib/utils'

/*
 * What a page is made of, so that the same parts stand below each other in the panel and next to
 * each other where a page has the room (container `page`, see PageView).
 */

/** Two columns on a wide page, one below the other everywhere else. */
export function Columns({ children }: { children: ReactNode }) {
  if (!useWide()) return children
  return <div className="grid grid-cols-1 items-start gap-x-2 @3xl/page:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] [&>*]:min-w-0">{children}</div>
}
export function Column({ children }: { children: ReactNode }) {
  return useWide() ? <div>{children}</div> : children
}

/** The top of a page: picture, name, what is said below it. Beside each other on a wide page, centred everywhere else. */
export function Hero({ picture, children, below }: { picture: ReactNode; children: ReactNode; /** over the whole width */ below?: ReactNode }) {
  const wide = useWide()
  return (
    <div className={cn('flex flex-col items-center px-4 pt-2 pb-4 text-center', wide && 'pb-6 @2xl/page:px-6')}>
      <div className={cn('flex w-full flex-col items-center gap-1', wide && '@2xl/page:flex-row @2xl/page:gap-6 @2xl/page:text-left')}>
        <div className="flex shrink-0 flex-col items-center gap-1">{picture}</div>
        <div className={cn('flex w-full min-w-0 flex-col items-center gap-1', wide && '@2xl/page:w-auto @2xl/page:flex-1 @2xl/page:items-start')}>{children}</div>
      </div>
      {below}
    </div>
  )
}
export const titleClass = 'mt-1 text-2xl font-semibold tracking-tight'
export const wideTitleClass = 'text-3xl font-semibold tracking-tight text-balance @2xl/page:text-4xl'
