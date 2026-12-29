import { FileIcon } from './MediaView'
import type { Sizes } from './photoMove'
import { useMediaSrc } from '@/hooks/useMedia'
import { hasPicture, isPicture } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { cn } from '@/lib/utils'
import { useRef } from 'react'

/** The ones before and after, small; the row moves under the middle. A finger can pull it along. */
export function ViewerStrip({ list, idx, go, thumb, high, gap, air }: { list: string[]; idx: number; go: (id: string | undefined) => void } & Sizes) {
  const pull = useRef<{ x: number; idx: number; moved: boolean } | null>(null)
  const now = mediaOf(list[idx])
  const wide = Math.min(high * 1.8, Math.max(thumb, high * (now?.w && now.h ? now.w / now.h : 1))), extra = (wide - thumb) / 2 + air
  return (
    <div
      className="absolute inset-0 touch-none overflow-hidden"
      style={{ maskImage: 'linear-gradient(to right, transparent, #000 12%, #000 88%, transparent)' }}
      onPointerDown={(e) => (pull.current = { x: e.clientX, idx, moved: false })}
      onPointerMove={(e) => {
        const p = pull.current
        if (!p || !e.buttons) return
        const by = Math.round((p.x - e.clientX) / (thumb + gap))
        if (Math.abs(p.x - e.clientX) > 6) p.moved = true
        if (p.moved) go(list[Math.min(list.length - 1, Math.max(0, p.idx + by))])
      }}
      onPointerLeave={() => (pull.current = null)}
    >
      {list.slice(Math.max(0, idx - 30), idx + 31).map((id, n) => {
        const d = Math.max(0, idx - 30) + n - idx
        return <Thumb key={id} id={id} now={!d} width={d ? thumb : wide} height={high} x={d * (thumb + gap) + Math.sign(d) * extra} onClick={() => !pull.current?.moved && go(id)} />
      })}
    </div>
  )
}
function Thumb({ id, now, width, height, x, onClick }: { id: string; now: boolean; width: number; height: number; x: number; onClick: () => void }) {
  const m = mediaOf(id)
  const src = useMediaSrc(m, 64, !!m && hasPicture(m) && !now), sharp = useMediaSrc(m, 400, !!m && hasPicture(m) && now)
  if (!m) return null
  return (
    <button
      tabIndex={-1}
      aria-label={m.props.title || m.name}
      className={cn('absolute top-0.5 left-1/2 flex items-center justify-center overflow-hidden bg-foreground/10 text-muted-foreground transition-[transform,width,border-radius] duration-250 ease-out', now ? 'rounded-md' : 'rounded-sm')}
      style={{ width, height, transform: `translateX(calc(-50% + ${x}px))` }}
      onClick={onClick}
    >
      {(sharp ?? src) ? <img src={sharp ?? src} alt="" draggable={false} className="size-full object-cover" /> : !isPicture(m) && <FileIcon m={m} className="size-4" />}
    </button>
  )
}
