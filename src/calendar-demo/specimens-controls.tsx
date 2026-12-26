import { Bell, Repeat, Users } from '@/components/icons'
import { useMemo, useState, type ReactNode } from 'react'
import { AgendaView } from '@/components/calendar/agenda-view'
import { ApproxSelect } from '@/components/calendar/approx-select'
import { CalendarPicker } from '@/components/calendar/calendar-picker'
import { DateFields } from '@/components/calendar/date-fields'
import { DateNav, DateTitle } from '@/components/calendar/date-nav'
import { DayExcerpt } from '@/components/calendar/day-excerpt'
import { DaysView } from '@/components/calendar/days-view'
import { EventDetail } from '@/components/calendar/event-detail'
import { EventForm } from '@/components/calendar/event-form'
import { EventHeader } from '@/components/calendar/event-header'
import { GuestList } from '@/components/calendar/guest-list'
import { expand } from '@/components/calendar/lib/recurrence'
import { DAY } from '@/components/calendar/lib/time'
import type { CalendarEvent } from '@/components/calendar/lib/types'
import { NoteCard } from '@/components/calendar/note-card'
import { MonthView } from '@/components/calendar/month-view'
import { PhaseList } from '@/components/calendar/phase-list'
import { PlaceCard } from '@/components/calendar/place-card'
import { RepeatEditor } from '@/components/calendar/repeat-editor'
import { RepeatRow } from '@/components/calendar/repeat-row'
import { SearchField } from '@/components/calendar/search-field'
import { Segmented } from '@/components/calendar/segmented'
import { ChoiceRow, SettingRow, SwitchRow } from '@/components/calendar/setting-row'
import { SidePanel } from '@/components/calendar/side-panel'
import { Stepper } from '@/components/calendar/stepper'
import { ViewSwitch, type CalendarView } from '@/components/calendar/view-switch'
import { WhenField } from '@/components/calendar/when-field'
import { Group } from '@/components/Grouped'
import { Button } from '@/components/ui/button'
import { DemoMap } from './demo-map'
import { EVENTS, PEOPLE, SOURCES, TODAY } from './data'
import { Case, Frame, Row, type Specimen } from './specimen-parts'

const event = (id: string) => EVENTS.find((e) => e.id === id)!
const source = (id: string) => SOURCES.find((s) => s.id === event(id).calendar)
const next = (e: CalendarEvent) => expand([e], SOURCES, (TODAY - 7) * DAY, (TODAY + 60) * DAY)[0]

/** The grey ground the parts of an event stand on. */
const Ground = ({ children }: { children: ReactNode }) => <div className="mx-auto max-w-md rounded-2xl bg-muted py-3 dark:bg-sidebar">{children}</div>
/** An event that can be changed in the example. */
function useDraft(id: string) {
  const [draft, setDraft] = useState(() => event(id))
  return [draft, (change: Partial<CalendarEvent>) => setDraft((d) => ({ ...d, ...change }))] as const
}

const VIEWS: CalendarView[] = ['month', 'week', 'days', 'day', 'list', 'timeline']
function Switches() {
  const [view, setView] = useState<CalendarView>('week')
  const props = { views: VIEWS, view, onView: setView }
  return (
    <Row>
      <Case name="Buttons" className="max-w-full overflow-x-auto pb-4"><ViewSwitch {...props} /></Case>
      <Case name="Menu"><ViewSwitch {...props} menu /></Case>
      <Case name="Icon only"><ViewSwitch {...props} menu iconOnly className="size-12" /></Case>
    </Row>
  )
}
function Dates() {
  const [day, setDay] = useState(TODAY)
  return (
    <Row>
      <DateTitle day={day} onDay={setDay} />
      <DateNav here={day === TODAY} onStep={(by) => setDay(day + by * 7)} onToday={() => setDay(TODAY)} />
    </Row>
  )
}
function Picker() {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set([SOURCES[3].id]))
  return (
    <Ground>
      <CalendarPicker sources={SOURCES} hidden={hidden} onToggle={(id) => setHidden((h) => (h.has(id) ? new Set([...h].filter((x) => x !== id)) : new Set([...h, id])))} onAll={(all) => setHidden(all ? new Set() : new Set(SOURCES.map((s) => s.id)))} />
    </Ground>
  )
}
function Search() {
  const [value, setValue] = useState('')
  return <SearchField value={value} onChange={setValue} className="max-w-80" />
}
function Segments() {
  const [value, setValue] = useState('week')
  return <Segmented label="Unit" value={value} options={['day', 'week', 'month', 'year'].map((v) => ({ value: v, label: v[0].toUpperCase() + v.slice(1) }))} onChange={setValue} className="max-w-80" />
}
function Steps() {
  const [n, setN] = useState(2)
  return <Stepper value={n} min={1} onChange={setN} label="Weeks" className="w-fit" />
}

function Settings() {
  const [on, setOn] = useState(true)
  const [alert, setAlert] = useState('10')
  return (
    <Ground>
      <Group>
        <SettingRow label="Guests" icon={<Users />}>4</SettingRow>
        <SwitchRow label="Repeat" icon={<Repeat />} checked={on} onChange={setOn} />
        <ChoiceRow label="Alert" icon={<Bell />} value={alert} options={[{ value: '0', label: 'None' }, { value: '10', label: '10 min' }, { value: '60', label: '1 h' }]} onChange={setAlert} />
      </Group>
    </Ground>
  )
}
function When() {
  const [draft, change] = useDraft('dinner')
  return <Ground><Group><WhenField event={draft} color={source('dinner')?.color} onChange={change} /></Group></Ground>
}
function Fields() {
  const [value, setValue] = useState('2026-12-24')
  return <Row><Case name="Day"><DateFields label="Date" value={value} onChange={setValue} /></Case><Partial start="2019-04" name="Month" /><Partial start="2019" name="Year" /></Row>
}
function Partial({ start, name }: { start: string; name: string }) {
  const [value, setValue] = useState(start)
  return <Case name={name}><DateFields label="Date" value={value} onChange={setValue} /></Case>
}
function Note() {
  const [text, setText] = useState('Bring the folding chairs and the long table.\nThe key is with the neighbours on the second floor.\n\nMusic until eleven, afterwards inside.\nLeyla makes the soup, everybody else brings something for the grill.\nDogs are welcome.\nParking behind the hall.')
  return <Ground><Group title="Notes"><NoteCard text={text} about="Garden day" onChange={setText} /></Group></Ground>
}
function Approx() {
  const [value, setValue] = useState<string | undefined>('+2h/-1h')
  const [end, setEnd] = useState<string | undefined>('+3d')
  return <Row><Case name="Start"><ApproxSelect value={value} onChange={setValue} color={SOURCES[1].color} /></Case><Case name="End, only a day"><ApproxSelect value={end} onChange={setEnd} end timeless /></Case></Row>
}
function RepeatChoice() {
  const [draft, change] = useDraft('volley')
  return <Ground><Group><RepeatRow event={draft} onChange={(rrule) => change({ rrule })} onCustom={() => change({ rrule: 'FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH' })} /></Group></Ground>
}
function RepeatFull() {
  const [draft, change] = useDraft('volley')
  return <Ground><RepeatEditor event={draft} onChange={(rrule) => change({ rrule })} /></Ground>
}
function Guests() {
  const [people, setPeople] = useState(PEOPLE.slice(0, 3))
  return <Ground><GuestList people={people} everyone={PEOPLE} onChange={setPeople} /></Ground>
}
function Panels() {
  const [open, setOpen] = useState<'card' | 'sheet' | undefined>('card')
  const o = next(event('dinner'))
  const content = <EventDetail o={o} source={source('dinner')} map={<DemoMap name="dinner" />} />
  return (
    <>
      <Row>
        <Button variant="secondary" onClick={() => setOpen(open === 'card' ? undefined : 'card')}>Card</Button>
        <Button variant="secondary" onClick={() => setOpen('sheet')}>Sheet</Button>
      </Row>
      <Frame className="relative mt-4 h-120">
        <SidePanel open={open === 'card'} onClose={() => setOpen(undefined)} sheet={false} title="" page="card">{content}</SidePanel>
      </Frame>
      <SidePanel open={open === 'sheet'} onClose={() => setOpen(undefined)} sheet title="" page="sheet">{content}</SidePanel>
    </>
  )
}
function Form() {
  const [draft, change] = useDraft('dinner')
  return <Ground><EventForm event={draft} sources={SOURCES} everyone={PEOPLE} onChange={change} onCustomRepeat={() => change({ rrule: 'FREQ=WEEKLY;INTERVAL=2' })} onDelete={() => change(event('dinner'))} /></Ground>
}
function Detail({ id }: { id: string }) {
  const o = useMemo(() => next(event(id)), [id])
  return <Ground><EventDetail o={o} source={source(id)} map={<DemoMap name={id} />} /></Ground>
}
const withPhases = EVENTS.find((e) => e.phases?.length)

export const CONTROL_SPECIMENS: Specimen[] = [
  { nr: 25, name: 'View switch', file: 'view-switch', base: ['Dropdown menu'], wide: true, Demo: Switches },
  { nr: 26, name: 'Date nav', file: 'date-nav', base: ['Popover', 'Calendar'], Demo: Dates },
  { nr: 27, name: 'Calendar picker', file: 'calendar-picker', Demo: Picker },
  { nr: 37, name: 'Side panel', file: 'side-panel', base: ['Drawer'], wide: true, Demo: Panels },
  { nr: 38, name: 'Search field', file: 'search-field', Demo: Search },
  { nr: 39, name: 'Segmented', file: 'segmented', Demo: Segments },
  { nr: 40, name: 'Stepper', file: 'stepper', Demo: Steps },
]
export const EVENT_SPECIMENS: Specimen[] = [
  { nr: 28, name: 'Event header', file: 'event-header', Demo: () => <div className="grid gap-3"><Ground><EventHeader o={next(event('dinner'))} /></Ground><Ground><EventHeader o={next(event('volley'))} /></Ground></div> },
  { nr: 29, name: 'Place card', file: 'place-card', Demo: () => <Ground><Group><PlaceCard place={event('volley').place!} map={<DemoMap name="volley" />} /></Group><Group><PlaceCard place={{ name: 'Weimar' }} /></Group></Ground> },
  { nr: 30, name: 'Day excerpt', file: 'day-excerpt', Demo: () => <Ground><Group><DayExcerpt o={next(event('dinner'))} /></Group></Ground> },
  { nr: 31, name: 'Setting row', file: 'setting-row', base: ['Switch', 'Dropdown menu'], Demo: Settings },
  { nr: 32, name: 'When field', file: 'when-field', base: ['Calendar', 'Switch'], Demo: When },
  { nr: 33, name: 'Approx select', file: 'approx-select', Demo: Approx },
  { nr: 34, name: 'Repeat row', file: 'repeat-row', base: ['Dropdown menu'], Demo: RepeatChoice },
  { nr: 35, name: 'Repeat editor', file: 'repeat-editor', Demo: RepeatFull },
  { nr: 36, name: 'Guest list', file: 'guest-list', base: ['Avatar'], Demo: Guests },
  { nr: 41, name: 'Phase list', file: 'phase-list', Demo: () => <Ground><Group>{withPhases && <PhaseList phases={withPhases.phases!} color={source(withPhases.id)!.color} />}</Group></Ground> },
  { nr: 48, name: 'Date fields', file: 'date-fields', base: ['Popover', 'Calendar'], Demo: Fields },
  { nr: 49, name: 'Note card', file: 'note-card', base: ['Dialog'], Demo: Note },
  { nr: 42, name: 'Event detail', file: 'event-detail', Demo: () => <Detail id="volley" /> },
  { nr: 43, name: 'Event form', file: 'event-form', Demo: Form },
]
export const VIEW_SPECIMENS: Specimen[] = [
  { nr: 44, name: 'Month view', file: 'month-view', wide: true, Demo: () => <Frame className="h-140"><MonthView day={TODAY} /></Frame> },
  { nr: 45, name: 'Days view', file: 'days-view', wide: true, Demo: () => <Frame className="h-140"><DaysView days={1} day={TODAY} strip /></Frame> },
  { nr: 46, name: 'Agenda view', file: 'agenda-view', wide: true, Demo: () => <Frame className="h-140 bg-muted dark:bg-background"><AgendaView day={TODAY} /></Frame> },
]
