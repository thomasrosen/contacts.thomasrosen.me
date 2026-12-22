import { Search, Trash2, Undo2 } from 'lucide-react'
import { useRef, useState, type ReactNode } from 'react'
import { useApp } from '@/context'
import { addDays, addToEvent, daysBetween, endsBeforeStart, eventOf, eventPeople, eventPlace, eventTitles, isUpcoming, joinWhen, removeFromEvent, splitWhen, whenText, type EventInfo, type EventRole, type EventTime } from '@/model/events'
import type { FieldDef } from '@/model/fields'
import { addProp, createThing, dateOf, displayName, findOrCreateOrg, getThing, kindOf, personSubInfo, propsOf, propValue, removeProp, setProp, setVal, softDeleteThing, val, whoName, setDate } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { KIND, type YThing } from '@/model/schema'
import { splitFullName } from '@/model/vcardImport'
import { useUi } from '@/state/ui'
import { cn } from '@/lib/utils'
import { AddressRow } from './AddressRow'
import { DateInput, HoursApproxSelect, TimeInput } from './DateInput'
import { DateTile } from './EventRow'
import { fmtTime } from './Fields'
import { AddRow, addRowClass, fieldBox, Group, RemoveButton } from './Grouped'
import { NoteDialog, NotePreview } from './Notes'
import { PersonPicker } from './PersonPicker'
import { TextSuggest } from './TextSuggest'
import { ThingAvatar } from './ThingAvatar'

const PLACE: FieldDef = { key: 'adr', label: 'Ort', input: 'text', labels: [], ownLabelsOnly: true, optionalLabel: true, placeholder: 'Straße, PLZ Ort' }

/** The end that goes with a time of day: on the day it began, or in the night after it. */
function endDate(start: { date: string; time?: EventTime }, time: EventTime) {
  const next = !!start.time && time.h * 60 + time.min < start.time.h * 60 + start.time.min
  return addDays(start.date, next ? 1 : 0)
}

/** A date of which only a part may be known, a time of day, and how exact it is. dayFor: the day a time typed on its own belongs to. `end`: something ends then. */
function WhenInput({ value, approx, onValue, onApprox, withoutDay, dayFor, end }: { value: string; approx: string; onValue: (v: string) => void; onApprox: (v: string) => void; withoutDay: boolean; dayFor?: (t: EventTime) => string; end?: boolean }) {
  const { date, time } = splitWhen(value)
  // kept while the day is empty for a moment (it is being typed again)
  const kept = useRef<EventTime | undefined>(undefined)
  const setDate = (d: string) => {
    if (time) kept.current = time
    const next = joinWhen(d, time ?? kept.current)
    if (splitWhen(next).time) kept.current = undefined
    onValue(next)
  }
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
      <DateInput value={date} onChange={setDate} needsYear approx={approx} onApprox={time ? undefined : onApprox} approxUnsigned={end ? -1 : 1} />
      <span className="flex items-center gap-1">
        <TimeInput
          value={time}
          disabled={withoutDay}
          onChange={(t) => {
            kept.current = undefined
            onValue(joinWhen(t && dayFor && !date ? dayFor(t) : date, t))
          }}
        />
        {time && <HoursApproxSelect value={approx} onChange={onApprox} />}
      </span>
    </div>
  )
}

/** Start or end: always there, even while nothing is entered. */
const FixedDate = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-start gap-2 px-3 py-2">
    <span className="mt-1.5 w-14 shrink-0 text-sm text-muted-foreground">{label}</span>
    {children}
  </div>
)

function WhenGroup({ event }: { event: EventInfo }) {
  const { doc, user } = useApp()
  const { t } = event
  const start = splitWhen(event.start)
  const setApprox = (key: 'start' | 'end', v: string) => {
    const p = dateOf(t, key)
    if (p) setProp(doc, user, t, p[0], 'approx', v)
  }
  const setStart = (v: string) =>
    doc.transact(() => {
      setDate(doc, user, t, 'start', v)
      // the end moves along
      const by = daysBetween(start.date, splitWhen(v).date)
      const end = splitWhen(event.end)
      if (by && end.date) setDate(doc, user, t, 'end', joinWhen(addDays(end.date, by), end.time))
    })
  const setEnd = (v: string) => {
    const { date, time } = splitWhen(v)
    // a time alone is enough: its day follows from the start, as long as no day further away was chosen
    const apart = daysBetween(start.date, date)
    const follows = time && (!date || (date === splitWhen(event.end).date && (apart === 0 || apart === 1)))
    setDate(doc, user, t, 'end', follows ? joinWhen(endDate(start, time), time) : v)
  }
  const day = daysBetween(start.date, start.date) !== null
  return (
    <Group title="Wann">
      <FixedDate label="Beginn">
        <WhenInput value={event.start} approx={event.startApprox} onValue={setStart} onApprox={(v) => setApprox('start', v)} withoutDay={!day} />
      </FixedDate>
      <FixedDate label="Ende">
        <WhenInput value={event.end} approx={event.endApprox} onValue={setEnd} onApprox={(v) => setApprox('end', v)} withoutDay={!day && daysBetween(splitWhen(event.end).date, splitWhen(event.end).date) === null} dayFor={(t) => endDate(start, t)} end />
      </FixedDate>
      {endsBeforeStart(event) && <p className="px-3 py-2 text-sm text-amber-700 dark:text-amber-400">Das Ende liegt vor dem Beginn.</p>}
    </Group>
  )
}

/** Who organised it, or who was there. */
function PeopleGroup({ event, role, title, add }: { event: EventInfo; role: EventRole; title: string; add: string }) {
  const { doc, user, clickThing } = useApp()
  const people = eventPeople(doc, event.t, role)
  const put = (id: string) => addToEvent(doc, user, event.t, role, id)
  return (
    <Group title={title}>
      {people.map(({ id }) => {
        const p = getThing(doc, id)
        const sub = kindOf(p) === KIND.org ? orgSubInfo(doc, id, p) : personSubInfo(doc, id, p)
        return (
          <div key={id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted/50 [&>button:first-child]:mt-0">
            <RemoveButton title={`${displayName(p)} entfernen`} onClick={() => removeFromEvent(doc, user, event.t, role, id)} />
            <button className="flex min-w-0 flex-1 items-center gap-3 text-left" onClick={() => clickThing(id, false)}>
              <ThingAvatar thing={p} size={36} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-medium">{displayName(p)}</span>
                {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
              </span>
            </button>
          </div>
        )
      })}
      {role === 'guest' && !people.some((p) => p.id === user) && <AddRow label={isUpcoming(event) ? 'Ich bin dabei' : 'Ich war da'} onClick={() => put(user)} />}
      <PersonPicker
        label={add}
        exclude={people.map((p) => p.id)}
        kinds={[KIND.person, KIND.org]}
        onPick={put}
        onCreate={(name) => put(createThing(doc, user, KIND.person, splitFullName(name)))}
        onCreateOrg={role === 'host' ? (name) => put(findOrCreateOrg(doc, user, name)) : undefined}
      />
    </Group>
  )
}

function PlaceGroup({ event }: { event: EventInfo }) {
  const { doc, user } = useApp()
  const [added, setAdded] = useState('')
  const place = propsOf(event.t, 'adr')[0]
  return (
    <Group title="Wo">
      {place ? (
        <AddressRow key={place[0]} thingId={event.id} thing={event.t} def={PLACE} propId={place[0]} prop={place[1]} removable autoFocus={place[0] === added} place />
      ) : (
        <AddRow label="Ort" onClick={() => setAdded(addProp(doc, user, event.t, 'adr'))} />
      )}
    </Group>
  )
}

function NotesGroup({ thing }: { thing: YThing }) {
  const { doc, user } = useApp()
  const [open, setOpen] = useState<string | null>(null)
  const notes = propsOf(thing, 'note')
  const placeholder = 'Was war los? …'
  const close = () => {
    // a note left empty is not kept
    const p = notes.find(([id]) => id === open)?.[1]
    if (open && p && !propValue(p).trim()) removeProp(doc, user, thing, open)
    setOpen(null)
  }
  return (
    <Group title="Notizen">
      {notes.map(([id, p]) => (
        <NotePreview key={id} thing={thing} propId={id} prop={p} removable={notes.length > 1} placeholder={placeholder} onOpen={() => setOpen(id)} />
      ))}
      {!notes.length && (
        <button className="w-full cursor-text px-3 py-3 text-left text-sm text-muted-foreground/60" onClick={() => setOpen(addProp(doc, user, thing, 'note', { text: true }))}>
          {placeholder}
        </button>
      )}
      <NoteDialog thing={thing} propId={open} placeholder={placeholder} onClose={close} />
    </Group>
  )
}

/** An event in the sheet: its name, when and where, who organised it and who was there. */
export function EventEditor({ id }: { id: string }) {
  const { doc, user, select, compact, setListOpen, setMainView } = useApp()
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">Nicht gefunden.</p>
  const event = eventOf(id, t)
  const deleted = !!t.get('deletedAt')
  const guests = eventPeople(doc, t, 'guest').length
  const place = eventPlace(t)
  const title = val(t, 'title')
  const searchTitle = () => {
    useUi.getState().set({ eventQuery: title.trim() })
    setMainView('events')
    // on the phone the list lies under the sheet
    if (!compact) return
    setListOpen(false)
    select({ kind: 'none' })
  }
  return (
    <div className="pb-8">
      <div className="flex flex-col items-center gap-1 px-4 pt-2 pb-4 text-center">
        <span className="rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10 [&>span]:bg-transparent">
          <DateTile event={event} size={80} />
        </span>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">{event.title}</h2>
        <p className="text-sm text-muted-foreground">{whenText(event) || 'Noch kein Datum'}</p>
        {place && <p className="text-sm text-muted-foreground">{place}</p>}
      </div>
      {deleted && <p className="mx-3 mb-4 rounded-xl bg-destructive/10 p-3 text-sm text-destructive">Gelöscht (von {whoName(doc, t.get('deletedBy'))}).</p>}
      <Group title="Titel">
        <div className="px-3 py-2">
          <TextSuggest
            value={title}
            onChange={(v) => setVal(doc, user, t, 'title', v)}
            suggestions={eventTitles(doc).filter((x) => x !== title)}
            placeholder="Name, z. B. Geburtstag von Mara"
            autoFocus={!title}
            className={cn(fieldBox, 'h-9 px-2 focus-within:ring-2 focus-within:ring-ring/40 [&>button]:right-1.5')}
            inputClassName="font-medium"
          />
        </div>
        {title.trim() && (
          <button className={addRowClass} onClick={searchTitle}>
            <Search className="size-5 shrink-0 p-0.5 text-muted-foreground" />
            <span className="min-w-0 truncate">Termine mit „{title.trim()}“ suchen</span>
          </button>
        )}
      </Group>
      <WhenGroup event={event} />
      <PlaceGroup event={event} />
      <PeopleGroup event={event} role="host" title="Veranstalter" add="Veranstalter hinzufügen" />
      <PeopleGroup event={event} role="guest" title={`${isUpcoming(event) ? 'Wer kommt' : 'Wer war da'} (${guests})`} add="Person hinzufügen" />
      <NotesGroup thing={t} />
      <Group>
        <button
          className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50', !deleted && 'text-destructive')}
          onClick={() => {
            softDeleteThing(doc, user, id, !deleted)
            if (!deleted) select({ kind: 'none' })
          }}
        >
          {deleted ? <Undo2 className="size-4" /> : <Trash2 className="size-4" />}
          {deleted ? 'Wiederherstellen' : 'Termin löschen'}
        </button>
      </Group>
      <p className="px-6 text-center text-xs text-muted-foreground">
        Angelegt {fmtTime(t.get('createdAt'))} von {whoName(doc, t.get('createdBy'))}
        <br />
        Geändert {fmtTime(t.get('updatedAt'))} von {whoName(doc, t.get('updatedBy'))}
      </p>
    </div>
  )
}
