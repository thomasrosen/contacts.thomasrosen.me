import type { CSSProperties, ReactNode } from 'react'
import { useId } from 'react'
import { cn } from '@/lib/utils'

/*
 * The corner is that of a document (SHEET and FLAP in doc/FileTile.tsx), only below: the last 30 of
 * the 100 a square sheet is wide.
 */
const CORNER = 'M0 0H30C30 2 29.3 3.6 27.9 5L5 27.9C3.6 29.3 2 30 0 30Z'
/** The corner that is bent over, in a box of 100 × 100: the crease goes from the lower left to the upper right. */
const FLAP = 'M100 0C95 6 91 9 79 9H23Q9 9 9 23V79C9 89 6 95 0 100Z'
const url = `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 30 30'><path d='${CORNER}'/></svg>`)}")`
const solid = 'linear-gradient(#000 0 0)'

/** Cuts something as big as the sheet to its shape, so that nothing hangs over the edge. */
export const sheetCut = (corner: string, round: string): CSSProperties => ({
  borderRadius: round,
  // all but the corner, and what is left of that; they overlap a little so that no line shows between them
  maskImage: `${solid}, ${solid}, ${url}`,
  maskSize: `100% calc(100% - ${corner} + 0.5px), calc(100% - ${corner} + 0.5px) 100%, ${corner} ${corner}`,
  maskPosition: '0 0, 0 0, 100% 100%',
  maskRepeat: 'no-repeat',
})

/**
 * A yellow sheet of any size, drawn like the documents: flat, a little rounded, the lower right
 * corner bent over. What is in it has the colours of the paper by itself. `corner`: how big that is.
 */
export function PostIt({ corner = '30px', round = '6px', className, children, ...rest }: { corner?: string; round?: string; className?: string; children?: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const key = useId()
  return (
    <div data-post-it className={cn('post-it relative isolate text-foreground', className)} {...rest}>
      <span aria-hidden className="pointer-events-none absolute inset-0 -z-1 [filter:drop-shadow(0_0_0.5px_var(--post-it-rim))_drop-shadow(0_1px_2px_var(--post-it-shade))]">
        <span className="absolute inset-0 bg-(--post-it)" style={sheetCut(corner, round)} />
      </span>
      {children}
      {/* the corner lies over what is written */}
      <span aria-hidden className="pointer-events-none absolute inset-0">
        <svg viewBox="0 0 30 30" className="absolute right-0 bottom-0" style={{ width: corner, height: corner }}>
          <defs>
            {/* in the shade at the crease, bright where it stands up */}
            <linearGradient id={key} x1="0.52" y1="0.52" x2="0.1" y2="0.1">
              <stop offset="0" stopColor="var(--post-it-crease)" />
              <stop offset="0.75" stopColor="var(--post-it-back)" />
            </linearGradient>
          </defs>
          <g transform="translate(2.5 2.5) scale(0.275)">
            <path d={FLAP} fill={`url(#${key})`} style={{ filter: 'drop-shadow(-2px -2px 3px var(--post-it-shade))' }} />
          </g>
        </svg>
      </span>
    </div>
  )
}
