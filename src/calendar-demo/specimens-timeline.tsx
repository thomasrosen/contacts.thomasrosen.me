import { useRef, useState } from 'react'
import { DAY, partialRange } from '@/components/calendar/lib/time'
import { timelineItem } from '@/components/calendar/lib/timeline'
import type { TimeScale } from '@/components/calendar/lib/use-time-scale'
import { Timeline, type TimelineHandle } from '@/components/calendar/timeline'
import { TimelineAxis } from '@/components/calendar/timeline-axis'
import { TimelineBar } from '@/components/calendar/timeline-bar'
import { TimelineLegend } from '@/components/calendar/timeline-legend'
import { TimelineStroke } from '@/components/calendar/timeline-stroke'
import { TimelineZoom } from '@/components/calendar/timeline-zoom'
import { LIFE, TODAY } from './data'
import { GROUPS } from './life'
import { Case, Frame, Row, type Specimen } from './specimen-parts'

const NOW = (TODAY + 1) * DAY
const scaleFor = (from: string, days: number, width: number): TimeScale => ({ left: partialRange(from)[0], ppm: width / (days * DAY) })

function Axes() {
  return (
    <div className="grid gap-4">
      {[['Decades', '1990', 14600], ['Years', '2014', 4000], ['Months', '2026-06', 420], ['Days', '2026-12-14', 18], ['Hours', '2026-12-22', 0.7]].map(([name, from, days]) => (
        <Case key={name} name={String(name)}>
          <TimelineAxis scale={scaleFor(String(from), Number(days), 700)} width={700} className="w-[700px]" />
        </Case>
      ))}
    </div>
  )
}

function Bars() {
  const [open, setOpen] = useState<string>()
  const bar = (id: string, name: string, from: string, days: number) => {
    const e = LIFE.items.find((i) => i.id === id)!
    return (
      <Case name={name} className="w-80">
        <div className="relative h-12 overflow-hidden">
          <TimelineBar item={timelineItem(e, LIFE.groups.find((g) => g.id === e.calendar), NOW)} scale={scaleFor(from, days, 320)} width={320} selected={open === id} onClick={() => setOpen(open === id ? undefined : id)} />
        </div>
      </Case>
    )
  }
  return (
    <Row>
      {bar('l3', 'Exact', '2014-07', 460)}
      {bar('l5', 'With parts', '2016-09', 4000)}
      {bar('l16', 'Approximate, both ends', '2012-06', 2000)}
      {bar('l14', 'Only the year', '1996', 2600)}
      {bar('l17', 'Goes on', '2018', 4000)}
      {bar('l22', 'Short', '2019-04', 500)}
      {bar('l24', 'One day', '2011', 400)}
    </Row>
  )
}

function Strokes() {
  const [open, setOpen] = useState<string>()
  const stroke = (name: string, start: string, startApprox?: string, named = true) => (
    <Case name={name} className="w-56">
      <div className="relative h-8 overflow-hidden">
        <TimelineStroke item={timelineItem({ id: name, calendar: '', title: 'Ada', start, startApprox, moment: true }, { id: '', name: '', color: 'var(--foreground)' }, NOW)} scale={scaleFor('1988', 3200, 224)} named={named} selected={open === name} onClick={() => setOpen(open === name ? undefined : name)} />
      </div>
    </Case>
  )
  return (
    <Row>
      {stroke('Exact', '1991-03-12')}
      {stroke('Only the year', '1991')}
      {stroke('Give or take two years', '1991', '+2/-2')}
      {stroke('No room for the name', '1991-03-12', undefined, false)}
    </Row>
  )
}

function useHidden() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set())
  const toggle = (id: string) => setHidden((h) => (h.has(id) ? new Set([...h].filter((x) => x !== id)) : new Set([...h, id])))
  return [hidden, toggle] as const
}
function Legend() {
  const [hidden, toggle] = useHidden()
  return <TimelineLegend groups={LIFE.groups} hidden={hidden} onToggle={toggle} />
}

function Whole() {
  const [hidden, toggle] = useHidden()
  const chart = useRef<TimelineHandle>(null)
  return (
    <Frame className="relative h-[34rem]">
      <TimelineLegend groups={LIFE.groups} hidden={hidden} onToggle={toggle} className="p-2" />
      <Timeline ref={chart} items={LIFE.items} groups={GROUPS} hidden={hidden} bottom={64} className="h-[calc(100%-3rem)]" />
      <TimelineZoom onZoom={(f) => chart.current?.zoom(f)} onAll={() => chart.current?.showAll()} className="absolute right-3 bottom-3" />
    </Frame>
  )
}

export const TIMELINE_SPECIMENS: Specimen[] = [
  { nr: 20, name: 'Timeline axis', file: 'timeline-axis', Demo: Axes },
  { nr: 21, name: 'Timeline bar', file: 'timeline-bar', Demo: Bars },
  { nr: 50, name: 'Timeline stroke', file: 'timeline-stroke', Demo: Strokes },
  { nr: 23, name: 'Timeline legend', file: 'timeline-legend', wide: true, Demo: Legend },
  { nr: 24, name: 'Timeline with zoom', file: 'timeline', base: ['Button'], wide: true, Demo: Whole },
]
