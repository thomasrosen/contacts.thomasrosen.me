import { useState } from 'react'
import { AgendaRow } from '@/components/calendar/agenda-row'
import { AllDayLane, LANE, useBars } from '@/components/calendar/all-day-lane'
import { CalendarDot } from '@/components/calendar/calendar-dot'
import { DayColumn, hourVar } from '@/components/calendar/day-column'
import { DayHeading } from '@/components/calendar/day-heading'
import { DayNumber } from '@/components/calendar/day-number'
import { DayTile } from '@/components/calendar/day-tile'
import { EventBlock } from '@/components/calendar/event-block'
import { EventChip } from '@/components/calendar/event-chip'
import { EventSpan } from '@/components/calendar/event-span'
import { EventTime } from '@/components/calendar/event-time'
import { FaceStack } from '@/components/calendar/face-stack'
import { HourAxis } from '@/components/calendar/hour-axis'
import { expand } from '@/components/calendar/lib/recurrence'
import { DAY, dayOf, weekStart } from '@/components/calendar/lib/time'
import type { Occurrence } from '@/components/calendar/lib/types'
import { useCalendar } from '@/components/calendar/calendar-context'
import { MiniMonth } from '@/components/calendar/mini-month'
import { MonthWeek } from '@/components/calendar/month-week'
import { MoreCount } from '@/components/calendar/more-count'
import { NowLine } from '@/components/calendar/now-line'
import { TimeGrid } from '@/components/calendar/time-grid'
import { WeekStrip } from '@/components/calendar/week-strip'
import { Group } from '@/components/Grouped'
import { EVENTS, PEOPLE, SOURCES, TODAY } from './data'
import { Case, Frame, Row, type Specimen } from './specimen-parts'
import { CONTROL_SPECIMENS, EVENT_SPECIMENS, VIEW_SPECIMENS } from './specimens-controls'
import { TIMELINE_SPECIMENS } from './specimens-timeline'

const monday = weekStart(TODAY)
const all = expand(EVENTS, SOURCES, (monday - 7) * DAY, (monday + 21) * DAY)
const of = (id: string, n = 0) => all.filter((o) => o.event.id === id)[n]


/** Lets examples be opened by tapping. */
function useOpen(first?: string) {
  const [open, setOpen] = useState(first)
  return { is: (o: Occurrence) => open === o.key, toggle: (o: Occurrence) => () => setOpen(open === o.key ? undefined : o.key) }
}

function Chips() {
  const { is, toggle } = useOpen(of('party').key)
  const chip = (o: Occurrence, extra = {}) => <EventChip o={o} selected={is(o)} onClick={toggle(o)} {...extra} />
  return (
    <Row className="[&>*]:w-40">
      <Case name="Default">{chip(of('lunch'))}</Case>
      <Case name="Open">{chip(of('party'))}</Case>
      <Case name="With time">{chip(of('volley'), { time: true })}</Case>
      <Case name="Tentative">{chip(of('concert'))}</Case>
      <Case name="Declined">{chip(of('school'))}</Case>
      <Case name="Past">{chip(of('dentist'), { past: true })}</Case>
      <Case name="Narrow" className="w-13!">{chip(of('dinner'))}</Case>
    </Row>
  )
}

function Spans() {
  const { is, toggle } = useOpen()
  const span = (o: Occurrence, extra = {}) => <EventSpan o={o} selected={is(o)} onClick={toggle(o)} {...extra} />
  return (
    <Row className="[&>*]:w-44">
      <Case name="One day">{span(of('b-mira'))}</Case>
      <Case name="Several days" className="w-72!">{span(of('visit'))}</Case>
      <Case name="Goes on">{span(of('trip'), { after: true })}</Case>
      <Case name="Goes on, both sides">{span(of('trip'), { before: true, after: true })}</Case>
      <Case name="Ends">{span(of('trip'), { before: true })}</Case>
    </Row>
  )
}

function Blocks() {
  const { is, toggle } = useOpen()
  const block = (o: Occurrence, height: number, extra = {}) => (
    <div style={{ height }}>
      <EventBlock o={o} room={height} selected={is(o)} onClick={toggle(o)} {...extra} />
    </div>
  )
  return (
    <Row className="[&>*]:w-40">
      <Case name="15 min">{block(of('standup'), 20)}</Case>
      <Case name="45 min">{block(of('run'), 42)}</Case>
      <Case name="90 min">{block(of('review'), 84)}</Case>
      <Case name="With guests">{block(of('volley'), 124)}</Case>
      <Case name="Approximate">{block(of('dinner'), 190, { fadeTop: 0.2, fadeBottom: 0.36, indent: 19 })}</Case>
      <Case name="Tentative">{block(of('parcel'), 84)}</Case>
      <Case name="Declined">{block(of('school'), 64)}</Case>
      <Case name="Carried">{block(of('lunch'), 64, { selected: true, lifted: true })}</Case>
    </Row>
  )
}

function Column() {
  const { index, now, selected, open } = useCalendar()
  const at = dayOf(now) * DAY + 13 * 60 + 20
  return (
    <Row>
      {[dayOf(now), monday + 2].map((d, i) => (
        <div key={d + i} className="flex w-72" style={hourVar(46)}>
          <HourAxis hourHeight={46} from={8} className="w-12" now={d === dayOf(now) ? at : undefined} />
          <DayColumn day={d} list={index.days(d)} hourHeight={46} from={8} now={at} selected={selected} onOpen={open} className="flex-1" />
        </div>
      ))}
    </Row>
  )
}

function AllDay() {
  const { index, now, selected, open } = useCalendar()
  const [max, setMax] = useState(2)
  const bars = useBars(index.days(monday, monday + 6), monday, monday + 6)
  return (
    <div className="overflow-hidden">
      <AllDayLane bars={bars} first={monday} width={104} max={max} now={now} selected={selected} onOpen={open} onMore={() => setMax(9)} className="transition-[height] duration-300" style={{ height: Math.min(max, 4) * LANE }} />
    </div>
  )
}


function Strip() {
  const [day, setDay] = useState(TODAY)
  return (
    <Frame className="max-w-96 p-2">
      <WeekStrip day={day} onDay={setDay} />
    </Frame>
  )
}
function Mini() {
  const [day, setDay] = useState(TODAY)
  return (
    <Row>
      <Frame className="w-80 p-2">
        <MiniMonth day={day} onDay={setDay} />
      </Frame>
      <Frame className="w-80 p-2">
        <MiniMonth day={weekStart(day)} range={7} onDay={setDay} />
      </Frame>
    </Row>
  )
}
function Weeks() {
  const { index, now, selected, open } = useCalendar()
  const week = (w: number, width: number, height: number) => <MonthWeek start={monday + w * 7} list={index.days(monday + w * 7, monday + w * 7 + 6)} width={width} height={height} now={now} selected={selected} onOpen={open} />
  return (
    <Row>
      {[['Numbers', 36], ['Dots', 48], ['Two events', 76], ['With time', 156]].map(([name, height]) => (
        <Case key={name} name={String(name)} className="w-96 max-w-full">
          <Frame className="pt-2">{week(0, 54, Number(height))}</Frame>
        </Case>
      ))}
      <Case name="Wide" className="w-full">
        <Frame className="pt-2">{week(0, 160, 170)}</Frame>
      </Case>
    </Row>
  )
}
function Agenda() {
  const { is, toggle } = useOpen()
  return (
    <div className="-mx-3 max-w-xl">
      <Group>
        <div className="p-1.5">
        {[of('b-mira'), of('review'), of('dinner'), of('concert'), of('school')].map((o) => (
          <AgendaRow key={o.key} o={o} selected={is(o)} onClick={toggle(o)} />
        ))}
        </div>
      </Group>
    </div>
  )
}

export const SPECIMENS: { title: string; items: Specimen[] }[] = [
  {
    title: 'Basics',
    items: [
      { nr: 1, name: 'Calendar dot', file: 'calendar-dot', Demo: () => <Row>{SOURCES.map((s) => <Case key={s.id} name={s.name}><CalendarDot color={s.color} /> <CalendarDot color={s.color} hollow /></Case>)}</Row> },
      { nr: 3, name: 'Day number', file: 'day-number', Demo: () => <Row className="text-lg"><Case name="Day"><DayNumber day={monday} /></Case><Case name="Weekend"><DayNumber day={monday + 5} /></Case><Case name="Today"><DayNumber day={TODAY} today /></Case><Case name="Selected"><DayNumber day={monday + 2} selected /></Case></Row> },
      { nr: 4, name: 'Event time', file: 'event-time', Demo: () => <Row className="text-sm"><Case name="Exact"><EventTime o={of('lunch')} /></Case><Case name="Approximate"><EventTime o={of('dinner')} /></Case><Case name="Past midnight"><EventTime o={{ ...of('party'), fuzzyStart: { before: 0, after: 0 }, fuzzyEnd: { before: 0, after: 0 } }} /></Case><Case name="Start only"><EventTime o={of('lunch')} end={false} /></Case><Case name="All day"><EventTime o={of('b-mira')} /></Case></Row> },
      { nr: 5, name: 'Face stack', file: 'face-stack', base: ['Avatar'], Demo: () => <Row><Case name="One"><FaceStack people={PEOPLE.slice(0, 1)} /></Case><Case name="Few"><FaceStack people={PEOPLE.slice(0, 4)} /></Case><Case name="Many"><FaceStack people={[...PEOPLE, ...PEOPLE.map((p) => ({ ...p, id: p.id + 2 }))]} /></Case><Case name="Large"><FaceStack people={PEOPLE.slice(3, 7)} size={36} /></Case></Row> },
      { nr: 6, name: 'Event chip', file: 'event-chip', Demo: Chips },
      { nr: 7, name: 'Event span', file: 'event-span', Demo: Spans },
      { nr: 8, name: 'More count', file: 'more-count', Demo: () => <Row><MoreCount count={2} /><MoreCount count={8} /><MoreCount count={48} /></Row> },
      { nr: 9, name: 'Event block', file: 'event-block', Demo: Blocks },
      { nr: 10, name: 'Now line', file: 'now-line', Demo: () => <div className="grid gap-5 py-2"><NowLine now={TODAY * DAY + 1100} label /><NowLine now={TODAY * DAY + 1100} dot className="ml-1" /><NowLine now={TODAY * DAY + 1100} /></div> },
    ],
  },
  {
    title: 'Grid',
    items: [
      { nr: 11, name: 'Hour axis', file: 'hour-axis', Demo: () => <Row>{[40, 96, 180].map((px) => <Case key={px} name={`${px} px`}><div className="flex h-40 overflow-hidden" style={hourVar(px)}><HourAxis hourHeight={px} from={8} mark={px === 180 ? 520 : undefined} className="w-14" /></div></Case>)}</Row> },
      { nr: 12, name: 'Day column', file: 'day-column', wide: true, Demo: Column },
      { nr: 13, name: 'All-day lane', file: 'all-day-lane', wide: true, Demo: AllDay },
      { nr: 14, name: 'Time grid', file: 'time-grid', wide: true, Demo: () => <Frame className="h-120"><TimeGrid days={3} day={TODAY} /></Frame> },
      { nr: 15, name: 'Week strip', file: 'week-strip', Demo: Strip },
      { nr: 16, name: 'Month week', file: 'month-week', wide: true, Demo: Weeks },
      { nr: 17, name: 'Mini month', file: 'mini-month', base: ['Calendar'], Demo: Mini },
      { nr: 18, name: 'Agenda row', file: 'agenda-row', Demo: Agenda },
      { nr: 47, name: 'Day tile', file: 'day-tile', Demo: () => <Row><Case name="Day"><DayTile date="2026-12-24" /></Case><Case name="Month"><DayTile date="2019-04" /></Case><Case name="Year"><DayTile date="2019" /></Case><Case name="Large"><DayTile date="2026-12-24" size={80} className="rounded-2xl" /></Case></Row> },
      { nr: 19, name: 'Day heading', file: 'day-heading', Demo: () => <Row className="[&>*]:w-20"><Case name="Day"><DayHeading day={monday} /></Case><Case name="Today"><DayHeading day={TODAY} today /></Case><Case name="Stacked"><DayHeading day={monday + 3} stacked /></Case></Row> },
    ],
  },
  { title: 'Timeline', items: TIMELINE_SPECIMENS },
  { title: 'Navigation', items: CONTROL_SPECIMENS },
  { title: 'Event', items: EVENT_SPECIMENS },
  { title: 'Views', items: VIEW_SPECIMENS },
]
