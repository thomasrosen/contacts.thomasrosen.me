import { useRef, type ReactNode } from 'react'
import { useWide } from '@/hooks/useEditing'
import { cn } from '@/lib/utils'
import { useAround, type AroundOf } from './Around'
import { useSize } from './calendar/lib/use-size'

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

/**
 * The top of a page: its picture in the middle, the name and what is said below it. `around`: what belongs to it
 * stands around the picture (Around), beside and above it, never below the name.
 */
export function Hero({ picture, children, below, around, face = 96 }: { picture: ReactNode; children: ReactNode; /** over the whole width */ below?: ReactNode; around?: AroundOf; /** how wide the picture is */ face?: number }) {
  const wide = useWide(), ref = useRef<HTMLDivElement>(null), { width } = useSize(ref)
  const { layer, above, below: beside } = useAround(around, { wide, face, width, top: TOP })
  return (
    <div ref={ref} className={cn('relative flex flex-col items-center px-4 pt-2 pb-4 text-center', wide && 'pb-6 @2xl/page:px-6')} style={above ? { paddingTop: TOP + above } : undefined}>
      {layer}
      <div data-hero className="relative flex shrink-0 flex-col items-center gap-1">{picture}</div>
      <div className="relative flex w-full max-w-md min-w-0 flex-col items-center gap-1" style={beside ? { minHeight: beside } : undefined}>{children}</div>
      {below}
    </div>
  )
}
/** Above the picture when nothing stands there (`pt-2`). */
const TOP = 8
export const titleClass = 'mt-1 text-2xl font-semibold tracking-tight'
export const wideTitleClass = 'text-3xl font-semibold tracking-tight text-balance @2xl/page:text-4xl'
