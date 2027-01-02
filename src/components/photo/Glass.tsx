import { cn } from '@/lib/utils'
import type { XY } from '@/model/sheetFit'

const SIZE = 132

/** A magnifying glass: what the finger covers in a picture, in the corner at the top it is not in. `at`: in percent, `w` × `h`: how big the whole picture would be in it. */
export function Glass({ src, at: [x, y], w, h }: { src: string; at: XY; w: number; h: number }) {
  return (
    <div className={cn('pointer-events-none absolute top-2 z-10 overflow-hidden rounded-full shadow-lg ring-3 ring-white', x < 50 ? 'right-2' : 'left-2')} style={{ width: SIZE, height: SIZE, background: `#000 url("${src}") no-repeat ${SIZE / 2 - (x / 100) * w}px ${SIZE / 2 - (y / 100) * h}px / ${w}px ${h}px` }}>
      <span className="absolute top-1/2 left-1/2 h-6 w-px -translate-1/2 bg-[#0a84ff]" />
      <span className="absolute top-1/2 left-1/2 h-px w-6 -translate-1/2 bg-[#0a84ff]" />
    </div>
  )
}
