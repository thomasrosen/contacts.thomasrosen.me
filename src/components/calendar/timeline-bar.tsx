import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { calColor } from './lib/color'
import { textWidth, type TimelineItem } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'

const SMALL = '400 11px "Geist Variable", sans-serif'
/** Below this width in px a soft end is drawn as a sharp one. */
const SHARP = 5

/**
 * An entry of the timeline, like on a hand-drawn chart: a thin bar with a stroke at each end, its name
 * above. Its parts are marked off and named below. An end that is only roughly known has no stroke; the colour runs out.
 */
export function TimelineBar({ item, scale, width, selected, className, ...props }: { item: TimelineItem; scale: TimeScale; width: number; selected?: boolean } & ComponentProps<'button'>) {
  const { left, ppm } = scale
  const x = (m: number) => (m - left) * ppm
  const a = x(item.from), b = x(item.to), w = Math.max(3, b - a)
  const softStart = (item.surely - item.from) * ppm > SHARP, softEnd = (item.to - item.until) * ppm > SHARP
  const text = textWidth(item.title)
  // the name stays over the middle of what can be seen of the bar
  const from = Math.max(8, a), to = Math.min(width - 8, a + w)
  const middle = w <= text || to - from < text ? Math.min(Math.max((from + to) / 2, a + text / 2), Math.max(a + text / 2, a + w - text / 2)) : (from + to) / 2
  const centre = w <= text ? a + w / 2 : middle
  const pct = (m: number) => `${(((m - item.from) / (item.to - item.from)) * 100).toFixed(2)}%`
  const mask = softStart || softEnd ? `linear-gradient(to right, ${softStart ? `transparent, black ${pct(item.surely)}` : 'black'}, ${softEnd ? `black ${pct(item.until)}, transparent` : 'black'})` : undefined
  const parts = item.phases.filter((p) => p.to > item.from && p.from < item.to)
  return (
    <button
      type="button"
      data-slot="timeline-bar"
      data-morph={item.key}
      aria-pressed={selected}
      title={item.title}
      style={{ ...calColor(item.color), transform: `translateX(${a}px)`, width: w }}
      className={cn('group/bar absolute top-0 left-0 h-9 origin-left outline-none', item.faint && 'opacity-55', className)}
      {...props}
    >
      {/* a larger area to tap than the thin bar */}
      <span aria-hidden className="absolute -inset-x-2 inset-y-0" />
      <span className={cn('absolute top-0 left-0 rounded-full px-1.5 text-[13px] leading-[18px] font-medium whitespace-nowrap transition-colors duration-300 group-hover/bar:text-[color-mix(in_oklab,var(--cal)_60%,var(--foreground))] group-focus-visible/bar:ring-2 group-focus-visible/bar:ring-ring', selected && 'bg-(--cal) text-white group-hover/bar:text-white')} style={{ transform: `translateX(${centre - a - text / 2 - 6}px)` }}>
        {item.title}
      </span>
      <span aria-hidden className={cn('absolute inset-x-0 top-[22px] h-[5px] bg-(--cal) transition-[height,translate] duration-300 ease-(--cal-ease) group-hover/bar:h-[7px] group-hover/bar:-translate-y-px', selected && 'h-[7px] -translate-y-px')} style={{ maskImage: mask }} />
      {!softStart && <Cap />}
      {!softEnd && !item.ongoing && w > 6 && <Cap end />}
      {item.ongoing && <span aria-hidden className="absolute top-[22px] left-full h-[5px] w-8 bg-linear-to-r from-(--cal) to-transparent" />}
      {parts.map((p, i) => {
        const pa = Math.max(0, x(p.from) - a), pb = Math.min(w, x(p.to) - a)
        const seen = Math.min(width - 6, a + pb) - Math.max(6, a + pa), need = textWidth(p.title, SMALL) + 8
        return (
          <span key={p.title + p.from} aria-hidden>
            {i > 0 && p.from > item.from && <span className="absolute top-[19px] h-[11px] w-0.5 rounded-full bg-[color-mix(in_oklab,var(--cal)_75%,black)] dark:bg-[color-mix(in_oklab,var(--cal)_75%,white)]" style={{ left: pa - 1 }} />}
            <span className={cn('absolute top-[30px] left-0 text-[11px] leading-[13px] whitespace-nowrap text-muted-foreground transition-opacity duration-300', seen < need && 'opacity-0')} style={{ transform: `translateX(${Math.max(6 - a, pa) + seen / 2 - need / 2 + 4}px)` }}>
              {p.title}
            </span>
          </span>
        )
      })}
    </button>
  )
}

const Cap = ({ end }: { end?: boolean }) => <span aria-hidden className={cn('absolute top-[18px] h-[13px] w-[3px] rounded-full bg-[color-mix(in_oklab,var(--cal)_80%,black)] dark:bg-[color-mix(in_oklab,var(--cal)_80%,white)]', end ? 'right-0' : 'left-0')} />
