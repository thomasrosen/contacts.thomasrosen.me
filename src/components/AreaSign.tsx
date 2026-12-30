import { cn } from '@/lib/utils'

const SIZES = { sm: { box: 8, step: 3, round: 1 }, md: { box: 12, step: 4, round: 1.5 }, lg: { box: 26, step: 7, round: 2 } }

/**
 * The sign of the areas something is in: one small square in the colour of each, its corners rounded by a pixel or two so that it never reads as a dot. Several lie over
 * each other, from the bottom left to the top right. None: an empty frame.
 */
export function AreaSign({ colors, size = 'sm', title, className }: { /** the colour of each area, the first one lies at the bottom */ colors: string[]; size?: keyof typeof SIZES; title?: string; className?: string }) {
  const { box, step, round } = SIZES[size], shown = colors.slice(0, 4), n = Math.max(1, shown.length), side = box + (n - 1) * step
  return (
    <span role="img" aria-label={title} title={title} className={cn('relative inline-block shrink-0 align-middle', className)} style={{ width: side, height: side }}>
      {shown.length ? (
        shown.map((color, i) => <span key={i} className="absolute ring-1 ring-background" style={{ left: i * step, bottom: i * step, width: box, height: box, borderRadius: round, background: color }} />)
      ) : (
        <span className="absolute inset-0 border border-dashed border-muted-foreground/60" style={{ borderRadius: round }} />
      )}
    </span>
  )
}
