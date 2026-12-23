import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { cal, calColor } from './lib/color'
import { textWidth, type TimelineItem } from './lib/timeline'
import type { TimeScale } from './lib/use-time-scale'
import { nameSteps, ROW, rowSize, TimelineNames, TO_TEXT, type Face, type RowSize } from './timeline-names'

const SMALL = '400 11px "Geist Variable", sans-serif'
/** Below this width in px a soft end is drawn as a sharp one. */
const SHARP = 5
/** No bar is narrower than this, in px. */
const LEAST = 3
/** How far something runs out that still goes on. */
const GOES_ON = 10
/** Only the end is known: so short is the colour that runs into it. Longer would claim something. */
const RUN_IN = 14
/** Before and after the names in a bar. */
const BEFORE = 6, AFTER = 3
/** The row of the parts below the names. */
// eslint-disable-next-line react/only-export-components
export const PARTS = 16

/** Where a bar begins and ends, in px from the beginning of time. */
// eslint-disable-next-line react/only-export-components
export function barSpan(i: TimelineItem, ppm: number): [number, number] {
  const b = i.to * ppm, a = Math.min(i.from * ppm, b - (i.openStart ? RUN_IN : LEAST))
  return [a, b + (i.ongoing ? GOES_ON : 0)]
}

/**
 * An entry of the timeline: the same chip as in the calendar, exactly as long as its time. Where a beginning or
 * an end is only roughly known (or not at all), or it still goes on, the colour runs out. The names in it
 * become shorter with the room there is, down to nothing. Its parts are marked off inside.
 */
export function TimelineBar({ item, scale, width, size = DEFAULT, face, selected, className, ...props }: { item: TimelineItem; scale: TimeScale; width: number; size?: RowSize; /** Draws a picture. */ face?: Face; selected?: boolean } & ComponentProps<'button'>) {
  const { left, ppm } = scale
  const x = (m: number) => (m - left) * ppm
  const [from, end] = barSpan(item, ppm), a = from - left * ppm, long = end - from, w = long - (item.ongoing ? GOES_ON : 0)
  const softStart = item.openStart || (item.surely - item.from) * ppm > SHARP, softEnd = !item.ongoing && (item.to - item.until) * ppm > SHARP
  const px = (n: number) => `${Math.max(0, n).toFixed(1)}px`
  // without a beginning the colour is there only where it may have ended
  const full = item.openStart ? Math.min(w, Math.max(x(item.until) - a, w / 2)) : x(item.surely) - a
  const mask = softStart || softEnd || item.ongoing ? `linear-gradient(to right, ${softStart ? `transparent, black ${px(item.openStart && !softEnd ? w : full)}` : 'black'}, ${item.ongoing ? `black ${px(w)}, transparent` : softEnd ? `black ${px(x(item.until) - a)}, transparent` : 'black'})` : undefined
  const parts = item.phases.filter((p) => p.to > item.from && p.from < item.to)
  const steps = nameSteps(item, size), least = item.names ? steps[steps.length - 1].width : 24
  // the names stay in sight as long as something of their entry is, and take the room that is left
  const at = BEFORE + Math.min(Math.max(0, -a), Math.max(0, w - BEFORE - AFTER - least)), room = w - at - AFTER
  const names = steps.find((s) => s.width <= room)
  // an organisation at the end has no shorter name: as much of it as fits
  const rest = names && item.names && names.texts.length > 1 && !names.texts[names.texts.length - 1] && names.texts.slice(0, -1).every(Boolean) ? room - names.width - TO_TEXT : 0
  // a title without people is cut off
  const cut = !names && !item.names && room >= least
  return (
    <button
      type="button"
      data-slot="timeline-bar"
      data-morph={item.key}
      aria-pressed={selected}
      aria-label={item.title}
      title={[item.title, item.occurrence.event.note].filter(Boolean).join('\n')}
      style={{ ...calColor(item.color), transform: `translateX(${a}px)`, width: long, height: size.bar + (parts.length ? PARTS : 0) }}
      className={cn(
        // a short one is easier to hit than it is long
        'group/bar absolute top-0 left-0 rounded-[3px] text-left text-xs leading-none font-medium transition-opacity duration-300 outline-none focus-visible:ring-2 focus-visible:ring-ring',
        long < 24 && 'before:absolute before:inset-y-0 before:-inset-x-1.5',
        item.faint && 'opacity-55',
        className,
      )}
      {...props}
    >
      <span aria-hidden className="absolute inset-0 overflow-hidden rounded-[3px]" style={{ maskImage: mask }}>
        <span className={cn('absolute inset-0 transition-colors duration-300', selected ? 'bg-(--cal)' : cn(cal.tint, 'group-hover/bar:bg-[color-mix(in_oklab,var(--cal)_30%,var(--card))] dark:group-hover/bar:bg-[color-mix(in_oklab,var(--cal)_44%,var(--card))]'))} />
        {!softStart && <span className={cn('absolute inset-y-0 left-0 w-[3px]', selected ? 'bg-(--cal-on)/40' : cal.solid)} />}
        {item.openStart && !softEnd && <span className={cn('absolute inset-y-0 right-0 w-[3px]', selected ? 'bg-(--cal-on)/40' : cal.solid)} />}
        {parts.map((p, i) => i > 0 && p.from > item.from && <span key={p.title + p.from} className={cn('absolute bottom-[3px] w-px', selected ? 'bg-(--cal-on)/40' : 'bg-(--cal)/45')} style={{ left: x(p.from) - a, top: size.bar - 1 }} />)}
      </span>
      {(names || cut) && (
        <span className={cn('absolute top-0 left-0 block transition-colors duration-300', selected ? 'text-(--cal-on)' : cal.ink, cut && 'cal-fade')} style={{ transform: `translateX(${at}px)`, width: cut ? room : undefined }}>
          <TimelineNames item={item} texts={(names ?? steps[0]).texts} rest={rest > 36 ? rest : undefined} size={size} face={face} />
        </span>
      )}
      {parts.map((p) => {
        const pa = Math.max(0, x(p.from) - a), pb = Math.min(w, x(p.to) - a), begin = Math.max(6 - a, pa)
        const fits = Math.min(width, a + pb) - (a + begin) >= textWidth(p.title, SMALL) + 10
        return (
          <span key={p.title + p.from} aria-hidden className={cn('absolute left-[7px] text-[11px] leading-[13px] font-normal whitespace-nowrap transition-opacity duration-300', selected ? 'text-(--cal-on)/85' : cal.ink, fits ? 'opacity-80' : 'opacity-0')} style={{ transform: `translateX(${begin}px)`, top: size.bar - 2 }}>
            {p.title}
          </span>
        )
      })}
    </button>
  )
}
const DEFAULT = rowSize(ROW)
