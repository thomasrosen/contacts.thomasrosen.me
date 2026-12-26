import { useId, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** A few numbers from 0 to 1 that are always the same for an id. */
function lots(id: string) {
  let h = 2166136261
  for (const c of id) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) ^ (h >>> 13)
    h = Math.imul(h, 3266489909)
    return ((h ^= h >>> 16) >>> 0) / 4294967296
  }
}

/** The corner that is bent over, in a box of 100 × 100: the crease goes from the lower left to the upper right. */
const FLAP = 'M100 0C95 6 91 9 79 9H23Q9 9 9 23V79C9 89 6 95 0 100Z'

/**
 * A sheet of yellow paper, stuck on at its top: it lifts off a little below and one corner is bent.
 * Every one is slightly different, always in the same way (`id`). What is in it has the colours of
 * the paper by itself. `size` of the corner in any unit; `flat`: a whole page, cut straight.
 */
export function PostIt({ id, size, flat, className, style, children, ...rest }: { id: string; size?: string; flat?: boolean; className?: string; style?: CSSProperties; children?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const key = useId(), lot = lots(id)
  const fold = size ? `calc(${size} * ${(0.85 + lot() * 0.4).toFixed(2)})` : `${(15 + lot() * 8).toFixed(1)}px`
  const cut = (most: number) => (flat ? '0px' : `${(lot() * most).toFixed(1)}px`), tilt = flat ? 0 : (lot() - 0.5) * 0.7, lift = 1.2 + lot() * 1.4
  // the edges are never quite straight
  const [a, b, c, d] = [cut(2), cut(2), cut(2.5), cut(2.5)]
  const shape = `polygon(${a} ${cut(1.5)}, calc(100% - ${b}) 0, 100% calc(100% - ${fold}), calc(100% - ${fold}) 100%, ${d} calc(100% - ${c}))`
  const shade = 'absolute bottom-[3px] h-1/2 max-h-16 w-[46%] bg-(--post-it-shade) blur-[5px]'
  return (
    <div data-post-it className={cn('post-it relative isolate text-foreground', className)} style={style} {...rest}>
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-1" style={{ rotate: `${tilt.toFixed(2)}deg` }}>
        <span className="absolute inset-x-0 top-1 -bottom-0.5 opacity-60 blur-[2px]">
          <span className="absolute inset-0 bg-(--post-it-shade)" style={{ clipPath: shape }} />
        </span>
        <span className={cn(shade, 'left-2.5 origin-bottom-left')} style={{ transform: `translateY(4px) rotate(${-lift}deg)` }} />
        <span className={cn(shade, 'origin-bottom-right')} style={{ right: `calc(${fold} * 0.6)`, transform: `translateY(4px) rotate(${lift}deg)` }} />
        <span className="absolute inset-0" style={{ clipPath: shape, background: `linear-gradient(${Math.round(165 + lot() * 30)}deg, var(--post-it-glue), var(--post-it) ${Math.round(14 + lot() * 12)}%, var(--post-it) 62%, var(--post-it-light))` }} />
        <svg viewBox="0 0 100 100" className="absolute right-0 bottom-0 overflow-visible" style={{ width: fold, height: fold }}>
          <defs>
            <linearGradient id={key} x1="0.5" y1="0.5" x2="0.08" y2="0.08">
              <stop offset="0" stopColor="var(--post-it-crease)" />
              <stop offset="0.45" stopColor="var(--post-it-back)" />
              <stop offset="1" stopColor="var(--post-it-back)" />
            </linearGradient>
          </defs>
          <path d={FLAP} fill={`url(#${key})`} style={{ filter: 'drop-shadow(-1px -1px 1.5px var(--post-it-shade))' }} />
        </svg>
      </span>
      {children}
    </div>
  )
}
