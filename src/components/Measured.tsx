import { useLayoutEffect, useRef, type CSSProperties, type ReactNode } from 'react'
import { flushSync } from 'react-dom'

/** A row of a long list that is as high as what is in it: says so before it is seen, and whenever that changes. `width`: of the list; for another one it is asked for again. */
export function Measured({ width, onHeight, className, style, children }: { width: number; onHeight: (height: number) => void; className?: string; style?: CSSProperties; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), tell = useRef(onHeight)
  useLayoutEffect(() => {
    tell.current = onHeight
  })
  useLayoutEffect(() => {
    const el = ref.current!
    tell.current(el.offsetHeight)
    // at once, else what is below would lie over it for a moment
    const ro = new ResizeObserver(() => flushSync(() => tell.current(el.offsetHeight)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [width])
  return <div ref={ref} className={className} style={style}>{children}</div>
}
