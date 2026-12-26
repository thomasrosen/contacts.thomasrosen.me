import { useEffect, useRef, useState } from 'react'

/** A page in the page, drawn as big as there is room for it, and only while it is near the screen. */
export function Frame({ src, width, height, title }: { src: string; width: number; height: number; title: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0), [near, setNear] = useState(false), [used, setUsed] = useState(false)
  useEffect(() => {
    const el = ref.current!
    const size = new ResizeObserver(() => setScale(el.clientWidth / width))
    const seen = new IntersectionObserver(([e]) => (setNear(e.isIntersecting), !e.isIntersecting && setUsed(false)), { rootMargin: '400px' })
    size.observe(el)
    seen.observe(el)
    return () => {
      size.disconnect()
      seen.disconnect()
    }
  }, [width])
  return (
    <div ref={ref} className="relative overflow-hidden bg-muted" style={{ aspectRatio: `${width} / ${height}` }}>
      {near && scale > 0 && <iframe src={src} title={title} className="absolute top-0 left-0 origin-top-left border-0" style={{ width, height, transform: `scale(${scale})` }} />}
      {/* a finger that scrolls past stays on the page; a tap gives the frame to it */}
      {!used && <button type="button" aria-label={`${title} ausprobieren`} onClick={() => setUsed(true)} className="absolute inset-0 hidden size-full pointer-coarse:block" />}
    </div>
  )
}
