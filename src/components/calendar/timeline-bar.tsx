import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { cal, calColor } from './lib/color'
import { textWidth, type TimelineItem } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'

const SMALL = '400 11px "Geist Variable", sans-serif'
/** Below this width in px a soft end is drawn as a sharp one. */
const SHARP = 5
/** Around a title in px, and how far something runs out that still goes on or whose beginning isn't known. */
const PAD = 14
// eslint-disable-next-line react/only-export-components
export const GOES_ON = 44
/** Width of an entry whose title is wider than its time. */
// eslint-disable-next-line react/only-export-components
export const chipWidth = (title: string) => textWidth(title) + PAD

/**
 * An entry of the timeline: the same chip as in the calendar, as long as its time. Where a beginning or
 * an end is only roughly known (or not at all), or it still goes on, the colour runs out. Its parts are marked off inside.
 */
export function TimelineBar({ item, scale, width, selected, className, ...props }: { item: TimelineItem; scale: TimeScale; width: number; selected?: boolean } & ComponentProps<'button'>) {
  const { left, ppm } = scale
  const x = (m: number) => (m - left) * ppm
  const lead = item.openStart ? GOES_ON : 0, a = x(item.from) - lead, w = Math.max(3, x(item.to) - a), need = chipWidth(item.title)
  const softStart = !!lead || (item.surely - item.from) * ppm > SHARP, softEnd = (item.to - item.until) * ppm > SHARP
  const long = w + (item.ongoing ? GOES_ON : 0), full = Math.max(long, need)
  const pct = (m: number) => `${(lead + ((m - item.from) / (item.to - item.from)) * (w - lead)).toFixed(1)}px`
  const mask = softStart || softEnd || item.ongoing ? `linear-gradient(to right, ${softStart ? `transparent, black ${pct(item.surely)}` : 'black'}, ${item.ongoing ? `black ${w}px, transparent` : softEnd ? `black ${pct(item.until)}, transparent` : 'black'})` : undefined
  const parts = item.phases.filter((p) => p.to > item.from && p.from < item.to)
  // the title stays in sight as long as something of its entry is
  const inset = Math.min(Math.max(0, 6 - a), Math.max(0, full - need))
  return (
    <button
      type="button"
      data-slot="timeline-bar"
      data-morph={item.key}
      aria-pressed={selected}
      title={[item.title, item.occurrence.event.note].filter(Boolean).join('\n')}
      style={{ ...calColor(item.color), transform: `translateX(${a}px)`, width: full }}
      className={cn('group/bar absolute top-0 left-0 rounded-[3px] text-left text-xs leading-none font-medium transition-opacity duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring', parts.length ? 'h-[38px]' : 'h-[22px]', item.faint && 'opacity-55', className)}
      {...props}
    >
      {/* shorter than its title: the rest of the chip is only a hint */}
      {long < need && <span aria-hidden className={cn('absolute inset-0 rounded-[3px] transition-colors duration-300', selected ? 'bg-[color-mix(in_oklab,var(--cal)_70%,var(--card))]' : 'bg-[color-mix(in_oklab,var(--cal)_11%,var(--card))] dark:bg-[color-mix(in_oklab,var(--cal)_20%,var(--card))]')} />}
      <span aria-hidden className="absolute inset-y-0 left-0 overflow-hidden rounded-[3px]" style={{ width: long, maskImage: mask }}>
        <span className={cn('absolute inset-0 transition-colors duration-300', selected ? 'bg-(--cal)' : cn(cal.tint, 'group-hover/bar:bg-[color-mix(in_oklab,var(--cal)_30%,var(--card))] dark:group-hover/bar:bg-[color-mix(in_oklab,var(--cal)_44%,var(--card))]'))} />
        {!softStart && <span className={cn('absolute inset-y-0 left-0 w-[3px]', selected ? 'bg-(--cal-on)/40' : cal.solid)} />}
        {parts.map((p, i) => i > 0 && p.from > item.from && <span key={p.title + p.from} className={cn('absolute top-[21px] bottom-[3px] w-px', selected ? 'bg-(--cal-on)/40' : 'bg-(--cal)/45')} style={{ left: x(p.from) - a }} />)}
      </span>
      <span className={cn('absolute top-0 left-[7px] flex h-[22px] items-center whitespace-nowrap transition-colors duration-300', selected ? 'text-(--cal-on)' : cal.ink)} style={{ transform: `translateX(${inset}px)` }}>
        {item.title}
      </span>
      {parts.map((p) => {
        const pa = Math.max(0, x(p.from) - a), pb = Math.min(w, x(p.to) - a), begin = Math.max(6 - a, pa)
        const fits = Math.min(width, a + pb) - (a + begin) >= textWidth(p.title, SMALL) + 10
        return (
          <span key={p.title + p.from} aria-hidden className={cn('absolute top-[20px] left-[7px] text-[11px] leading-[13px] font-normal whitespace-nowrap transition-opacity duration-300', selected ? 'text-(--cal-on)/85' : cal.ink, fits ? 'opacity-80' : 'opacity-0')} style={{ transform: `translateX(${begin}px)` }}>
            {p.title}
          </span>
        )
      })}
    </button>
  )
}
