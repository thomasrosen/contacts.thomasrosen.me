import { memo, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Face } from './face-stack'
import { textWidth, type TimelineItem } from './lib/timeline'
import type { CalendarPerson } from './lib/types'

/** How large everything in a row is, in px. */
export type RowSize = { bar: number; picture: number; font: number }
/** Limits of the height of a bar. */
export const MIN_ROW = 14, MAX_ROW = 72, ROW = 24
/** Pictures grow with the bar, names only a little. */
// eslint-disable-next-line react/only-export-components
export const rowSize = (bar: number): RowSize => ({ bar, picture: bar - 4, font: bar < ROW ? Math.max(8.5, bar / 2) : Math.min(16, 12 + (bar - ROW) / 10) })

export type Face = (person: CalendarPerson, size: number) => ReactNode
const face: Face = (person, size) => <Face person={person} size={size} />

/** One way to write who an entry is about: the text behind each picture ('' = only the picture). */
export type NameStep = { texts: string[]; width: number }
/** Between a picture and its name, between two pictures, and from a name to the next picture. */
// eslint-disable-next-line react/only-export-components
export const TO_TEXT = 4, BESIDE = 2, APART = 9

/**
 * The ways to write the names of an entry, from the longest to the shortest: everything, only first names,
 * first names with the others (an organisation) as a picture, only pictures. A title without people has one way.
 */
// eslint-disable-next-line react/only-export-components
export function nameSteps({ names, title }: TimelineItem, { picture, font }: RowSize): NameStep[] {
  // measured once, at the usual size
  const long = (text: string) => (textWidth(text) * font) / 12
  if (!names?.length) return [{ texts: [title], width: long(title) }]
  const ways = [names.map((n) => n.name), names.map((n) => n.short || n.name), names.map((n) => n.short ?? ''), names.map(() => '')]
  return ways
    .filter((texts, i) => !i || texts.some((t, k) => t !== ways[i - 1][k]))
    .map((texts) => ({
      texts,
      width: texts.reduce((sum, t, i) => sum + picture + (t ? TO_TEXT + long(t) : 0) + (i ? (texts[i - 1] ? APART : BESIDE) : 0), 0),
    }))
}

/** Pictures and names of an entry, as long as `texts` says. `rest`: so much of the last name still fits, in px. */
export const TimelineNames = memo(function TimelineNames({ item, texts, rest, size, face: draw = face, className }: { item: TimelineItem; texts: string[]; rest?: number; size: RowSize; face?: Face; className?: string }) {
  return (
    <span data-slot="timeline-names" className={cn('flex items-center whitespace-nowrap', className)} style={{ height: size.bar, fontSize: size.font }}>
      {item.names?.length
        ? item.names.map((n, i) => (
            <span key={n.id} className="flex items-center" style={{ marginLeft: i ? (texts[i - 1] ? APART : BESIDE) : 0 }}>
              {draw(n, size.picture)}
              {!!rest && i === item.names!.length - 1 && <span className="cal-fade" style={{ marginLeft: TO_TEXT, width: rest }}>{n.name}</span>}
              {texts[i] && <span style={{ marginLeft: TO_TEXT }}>{texts[i]}</span>}
            </span>
          ))
        : texts[0]}
    </span>
  )
}, (a, b) => a.item === b.item && a.size === b.size && a.face === b.face && a.className === b.className && a.rest === b.rest && a.texts.join('\n') === b.texts.join('\n'))
