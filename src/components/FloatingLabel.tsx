import { useEffect, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react'
import { flushSync } from 'react-dom'
import { rowAt, stopAt, type Stop } from '@/lib/floating'
import { cn } from '@/lib/utils'
import { Glass } from './glass/Glass'

/**
 * What says where one is in a long list: a letter in a circle, or a month, a kind, a label, a town. On glass it
 * floats over what scrolls below it; `plain` it stands in the list itself, as large, so that one becomes the other.
 * `size`: it shrinks (1 to 0) as the next one comes; `still`: its glass is there at once.
 */
export function FloatingLabel({ text, plain, size = 1, still, className, style }: { text: string; plain?: boolean; size?: number; still?: boolean; className?: string; style?: CSSProperties }) {
  const box = cn('flex h-7 max-w-full min-w-0 items-center text-xs font-semibold', [...text].length === 1 ? 'w-7 shrink-0 justify-center' : 'w-fit px-2.5 tracking-wide uppercase', className)
  const words = <span className="truncate">{text}</span>
  if (plain) return <div className={cn(box, 'text-muted-foreground')} style={style}>{words}</div>
  return (
    <div data-floating-label className={cn(box, 'glass-float pointer-events-none! relative isolate origin-top rounded-full', !still && '[&>.glass]:transition-opacity starting:[&>.glass]:opacity-0')} style={{ scale: size, ...style }}>
      <Glass />
      {words}
    </div>
  )
}

/**
 * The labels that float at the top of a list (`box` scrolls it), one of each of the `lanes` side by side. `starts`: where
 * each row begins; `className`: for the first that is seen; `lead`: how far below the top of the list they float while nothing is scrolled.
 * They follow every frame on their own; the list only hears of it when another row is the one behind them (`onRow`).
 */
export function FloatingLabels({ box, lanes, starts, lead, still, onRow, className }: { box: RefObject<HTMLElement | null>; lanes: Stop[][]; starts: number[]; lead: number; still?: boolean; onRow: (row: number) => void; className?: (text: string) => string }) {
  const [top, setTop] = useState(0), at = top + lead, row = rowAt(starts, at)
  // not before it is painted: the list around it has its element only after this
  useEffect(() => {
    const el = box.current!
    // at once, as the rows are: else a label would still be there for a moment when what it says is gone
    const read = () => flushSync(() => setTop(el.scrollTop))
    setTop(el.scrollTop)
    el.addEventListener('scroll', read, { passive: true })
    return () => el.removeEventListener('scroll', read)
  }, [box])
  // before it is painted, so that a label in the list is never seen below the one on glass
  useLayoutEffect(() => onRow(row), [row]) // eslint-disable-line react-hooks/exhaustive-deps
  const seen = lanes.flatMap((stops, lane) => {
    const here = stopAt(stops, at)
    return here ? [{ ...here, key: `${lane}:${here.stop.swaps ? '' : here.stop.key}` }] : []
  })
  return seen.map(({ stop: { text }, size, key }, i) => <FloatingLabel key={key} text={text} size={size} still={still} className={i ? undefined : className?.(text)} />)
}
