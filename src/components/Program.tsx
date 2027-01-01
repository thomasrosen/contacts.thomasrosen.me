import { Fragment, type CSSProperties } from 'react'
import { useApp } from '@/context'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'
import { AREA_COLORS } from '@/model/areas/list'
import { allSubEvents, type EventInfo } from '@/model/events'
import { partPlace, type Part, type Program as Plan, type Stretch } from '@/model/program'
import { EventBlock } from './calendar/event-block'
import { cal, calColor } from './calendar/lib/color'
import { I18nContext } from './calendar/lib/i18n'
import { clock, HOUR } from './calendar/lib/time'
import { CALENDAR_TEXTS } from './calendarTexts'
import { occurrenceOf } from './eventOccurrence'
import { PartFaces } from './SubEvents'

/** An hour in px, so that the shortest part has room for its name. */
const hourPx = (parts: Part[], room: number, least: number, most: number) => Math.round(Math.min(most, Math.max(least, (room * HOUR) / Math.min(...parts.map((p) => p.to - p.from)))))
/** A pause longer than this takes only `SHORT` px, without its hours. */
const LONG = 2 * HOUR, SHORT = 28
/** Lowest height of a part, and that of one in a row with its name on two lines, its time and a gap. */
const LOWEST = 18, LANE = 58, LABEL = 20, AXIS = 24

/** The full hours from … to, `to` itself only where nothing follows right away. */
const hoursIn = (from: number, to: number, last: boolean) => Array.from({ length: Math.floor(to / HOUR) - Math.ceil(from / HOUR) + 1 }, (_, i) => (Math.ceil(from / HOUR) + i) * HOUR).filter((t) => last || t < to)

/**
 * What takes place at the same time in the parts of an event, with the hours: up to three side by side
 * like a day in the calendar, more of them in rows that go to the right. Only where something is on at
 * several places at once do they stand apart, each place with its name and colour.
 */
export function Program({ main, program: { view, stretches } }: { main: EventInfo; program: Plan }) {
  const { doc } = useApp(), here = partPlace(doc, main, main)
  // the same colour on every day
  const places = [...new Set([here, ...allSubEvents(doc, main.id).map((e) => partPlace(doc, e, main))])]
  const color = (name: string) => AREA_COLORS[Math.max(0, places.indexOf(name)) % (AREA_COLORS.length - 1)]
  const Hours = view === 'columns' ? Columns : Rows
  return (
    <I18nContext value={CALENDAR_TEXTS}>
      <Hours stretches={stretches} color={color} here={here} />
    </I18nContext>
  )
}

type Look = { stretches: Stretch[]; color: (place: string) => string; /** the place of the main event */ here: string }

const partsIn = (s: Stretch) => s.places.flatMap((p) => p.lanes.flat())
/** What stands between this stretch and the one before. */
const pause = (stretches: Stretch[], i: number) => (i ? { from: stretches[i - 1].to, to: stretches[i].from } : { from: 0, to: 0 })
const line = 'absolute bg-foreground/9'

const PlaceName = ({ name, color, className, style }: { name: string; color: string; className?: string; style?: CSSProperties }) => (
  <span className={cn('truncate text-xs leading-5 font-semibold', cal.ink, className)} style={{ ...calColor(color), ...style }}>
    {name || tr('common.no-address')}
  </span>
)

/** Down the page: the hours at the left, what is for everybody takes the full width. */
function Columns({ stretches, color, here }: Look) {
  const hour = hourPx(stretches.flatMap(partsIn), 34, 60, 120), px = (min: number) => (min / HOUR) * hour
  const hours = (from: number, to: number, last: boolean) =>
    hoursIn(from, to, last).map((t) => (
      <Fragment key={t}>
        <span className="absolute left-0 w-11 -translate-y-1/2 text-right text-2xs leading-none text-muted-foreground tabular-nums" style={{ top: px(t - from) }} aria-hidden>{clock(t)}</span>
        <span className={cn(line, 'right-0 left-13 h-px')} style={{ top: px(t - from) }} />
      </Fragment>
    ))
  return (
    <div className="py-3 pr-2">
      {stretches.map((s, i) => {
        const gap = pause(stretches, i), next = stretches[i + 1]
        return (
          <Fragment key={s.from}>
            <div className="relative" style={{ height: gap.to - gap.from > LONG ? SHORT : px(gap.to - gap.from) }}>{gap.to - gap.from <= LONG && hours(gap.from + 1, gap.to, false).length > 0 && <div className="absolute inset-x-0 bottom-0" style={{ top: px(1) }}>{hours(gap.from + 1, gap.to, false)}</div>}</div>
            {s.split && (
              <div className="ml-13 flex">
                {s.places.map((p) => <PlaceName key={p.name} name={p.name} color={color(p.name)} className="min-w-0 pr-1 pl-0.5" style={{ width: `${(p.lanes.length / s.across) * 100}%` }} />)}
              </div>
            )}
            <div className="relative" style={{ height: px(s.to - s.from) }}>
              {hours(s.from, s.to, next?.from !== s.to)}
              <div className="absolute inset-y-0 right-0 left-13">
                {s.places.flatMap((p) => p.lanes).map((lane, n) => lane.map((part) => (
                  <Block key={part.e.id} part={part} color={color(part.place)} place={!s.split && part.place !== here ? part.place : ''} room={Math.max(LOWEST, px(part.to - part.from) - 2)} style={{ top: px(part.from - s.from), left: `${(n / s.across) * 100}%`, width: `calc(${100 / s.across}% - 2px)` }} />
                )))}
              </div>
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}

/** To the right: a row for each place, what is for everybody fills all of them. */
function Rows({ stretches, color, here }: Look) {
  const hour = hourPx(stretches.flatMap(partsIn), 92, 96, 220), px = (min: number) => (min / HOUR) * hour
  const height = Math.max(...stretches.map((s) => s.across * LANE + (s.split ? s.places.length * LABEL : 0)))
  const hours = (from: number, to: number, last: boolean) =>
    hoursIn(from, to, last).map((t) => (
      <Fragment key={t}>
        <span className="absolute top-0 -translate-x-1/2 text-2xs leading-none text-muted-foreground tabular-nums" style={{ left: px(t - from) }} aria-hidden>{clock(t)}</span>
        <span className={cn(line, 'bottom-0 w-px')} style={{ left: px(t - from), top: AXIS - 6 }} />
      </Fragment>
    ))
  return (
    <div className="flex overflow-x-auto overscroll-x-contain px-6 py-3">
      {stretches.map((s, i) => {
        const gap = pause(stretches, i), next = stretches[i + 1]
        /** each lane, as high as there is room */
        const lane = (height - (s.split ? s.places.length * LABEL : 0)) / s.across
        let top = AXIS
        return (
          <Fragment key={s.from}>
            <div className="relative shrink-0" style={{ width: gap.to - gap.from > LONG ? SHORT : px(gap.to - gap.from) }}>{gap.to - gap.from <= LONG && <div className="absolute inset-y-0 right-0" style={{ left: px(1) }}>{hours(gap.from + 1, gap.to, false)}</div>}</div>
            <div className="relative shrink-0" style={{ width: px(s.to - s.from), height: height + AXIS }}>
              {hours(s.from, s.to, next?.from !== s.to)}
              {s.places.map((p) => {
                const name = top
                if (s.split) top += LABEL
                const first = top
                top += p.lanes.length * lane
                return (
                  <Fragment key={p.name}>
                    {s.split && <div className="absolute inset-x-0" style={{ top: name, height: LABEL }}><PlaceName name={p.name} color={color(p.name)} className="sticky left-0 inline-block max-w-48" /></div>}
                    {p.lanes.map((list, n) => list.map((part) => (
                      <Block key={part.e.id} part={part} color={color(part.place)} place={!s.split && part.place !== here ? part.place : ''} room={lane - 4} style={{ left: px(part.from - s.from), width: px(part.to - part.from) - 2, top: first + n * lane }} />
                    )))}
                  </Fragment>
                )
              })}
            </div>
          </Fragment>
        )
      })}
      {/* room at the end, which the browser leaves out otherwise */}
      <div className="w-6 shrink-0" />
    </div>
  )
}

function Block({ part: { e, open }, color, place, room, style }: { part: Part; color: string; /** named on it, as nothing beside it does */ place: string; room: number; style: CSSProperties }) {
  const { select, selection } = useApp(), o = occurrenceOf(e)
  if (!o) return null
  return (
    <div data-stop={e.id} className="absolute" style={{ ...style, height: room }}>
      <EventBlock o={{ ...o, color, event: { ...o.event, place: place ? { name: place } : undefined } }} room={room} selected={selection.kind === 'event' && selection.id === e.id} fadeBottom={open ? 0.5 : 0} onClick={() => select({ kind: 'event', id: e.id })}>
        {room > 76 && <PartFaces event={e} size={20} className="absolute right-1.5 bottom-1.5" />}
      </EventBlock>
    </div>
  )
}
