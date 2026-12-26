import { trx } from '@/i18n/rich'
import { tr } from '@/i18n'
import { PageTop } from '@/components/PageTop'
import { Notice } from '@/components/Notice'
import { RowText } from '@/components/ListRow'
import { ChevronDown, Mail, Search, Trash, Undo } from '@/components/icons'
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { addDays, addToEvent, allSubEvents, assignGuestEmail, daysBetween, deleteEvent, endDate, endsBeforeStart, eventOf, eventPeople, eventPlace, eventsAbove, eventTitles, guestEmails, isFullDate, isUpcoming, isWithin, joinWhen, momentOf, moveEvents, removeFromEvent, restoreEvent, splitWhen, whenText, type EventInfo, type EventRole, type EventTime } from '@/model/events'
import { RADII } from '@/model/eventArea'
import type { FieldDef } from '@/model/fields'
import { addProp, createThing, dateOf, displayName, findOrCreateOrg, getThing, kindOf, personSubInfo, propsOf, propValue, removeProp, setProp, setVal, val, whoName, setDate } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { isYearly } from '@/model/ownHolidays'
import { KIND, type YThing } from '@/model/schema'
import { splitFullName } from '@/model/vcardImport'
import { useUi } from '@/state/ui'
import { pageIs } from '@/hooks/useEditing'
import { cn } from '@/lib/utils'
import { MainEventGroup, SubEventsGroup } from './SubEvents'
import { AddressRow } from './AddressRow'
import { DateInput, HoursApproxSelect, TimeInput } from './DateInput'
import { EventTypeGroup } from './EventTypeGroup'
import { DateTile } from './EventRow'
import { AddRow, addRowClass, fieldBox, Group, RemoveButton } from './Grouped'
import { NicknameField, subWithout } from './NicknameField'
import { NoteDialog, NotePreview } from './Notes'
import { PersonPicker } from './PersonPicker'
import { TextSuggest } from './TextSuggest'
import { ThingAvatar } from './ThingAvatar'
import { DocumentsGroup } from './doc/DocumentsGroup'
import { UsageFooter } from './Usage'

// brings parts of the calendar along, so it is only loaded with the first event that has a time
const EventDay = lazy(() => import('./EventDay').then((m) => ({ default: m.EventDay })))

const PLACE: FieldDef = { key: 'adr', label: tr('common.place'), input: 'text', labels: [], ownLabelsOnly: true, optionalLabel: true, placeholder: tr('common.address-example') }

/** A date of which only a part may be known, a time of day, and how exact it is. Neither needs the other. dayFor: the day a time typed on its own belongs to. `end`: something ends then. */
function WhenInput({ value, approx, onValue, onApprox, dayFor, end }: { value: string; approx: string; onValue: (v: string) => void; onApprox: (v: string) => void; dayFor?: (t: EventTime) => string; end?: boolean }) {
  const { date, time } = splitWhen(value), timed = time?.h !== undefined
  return (
    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-1.5">
      <DateInput value={date} onChange={(d) => onValue(joinWhen(d, time))} approx={approx} onApprox={timed ? undefined : onApprox} approxUnsigned={end ? -1 : 1} />
      <span className="flex items-center gap-1">
        <TimeInput value={time} onChange={(t) => onValue(joinWhen(t && dayFor && !date ? dayFor(t) : date, t))} />
        {timed && <HoursApproxSelect value={approx} end={end} onChange={onApprox} />}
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

/** After an event with parts was moved: offers to move those that lay within it along. They stay unless asked. */
function MovePartsRow({ event }: { event: EventInfo }) {
  const { doc, user } = useApp()
  const date = splitWhen(event.start).date
  const inside = () => allSubEvents(doc, event.id).filter((s) => isWithin(s, event)).map((s) => s.id)
  const [from, setFrom] = useState(() => ({ date, ids: inside() }))
  const days = daysBetween(from.date, date)
  const parts = allSubEvents(doc, event.id).filter((s) => from.ids.includes(s.id))
  if (!days || !parts.length) return null
  const by = tr('eventEditor.n-days', { n: Math.abs(days), x: days > 0 ? tr('eventEditor.later') : tr('eventEditor.earlier') })
  return (
    <button
      className={cn(addRowClass, 'text-primary')}
      onClick={() => {
        moveEvents(doc, user, parts, days)
        setFrom({ date, ids: from.ids })
      }}
    >
      {tr('eventEditor.move-too', { x: parts.length === 1 ? `„${parts[0].title}“` : tr('eventEditor.n-parts', { n: parts.length }), by })}
    </button>
  )
}

function WhenGroup({ event }: { event: EventInfo }) {
  const { doc, user } = useApp()
  const { t } = event
  const start = splitWhen(event.start)
  const setApprox = (key: 'start' | 'end', v: string) => {
    const p = dateOf(t, key)
    if (p) setProp(doc, user, t, p[0], 'approx', v)
  }
  // the last full start, while a part of it is empty for a moment (it is being typed again)
  const full = useRef<{ start: string; end: string } | null>(null)
  const setStart = (v: string) =>
    doc.transact(() => {
      if (isFullDate(start.date)) full.current = { start: start.date, end: event.end }
      setDate(doc, user, t, 'start', v)
      // the end moves along
      const before = full.current?.end === event.end ? full.current.start : start.date
      const by = daysBetween(before, splitWhen(v).date)
      const end = splitWhen(event.end)
      if (by && end.date) setDate(doc, user, t, 'end', joinWhen(addDays(end.date, by), end.time))
      // a time of day is on the day it begins, as far as that is known by now
      else if (end.time && (!end.date || (!isFullDate(start.date) && end.date === start.date))) setDate(doc, user, t, 'end', joinWhen(endDate(splitWhen(v), end.time), end.time))
    })
  const setEnd = (v: string) => {
    const { date, time } = splitWhen(v)
    // when the time changes its day follows from the start, as long as no day further away was chosen
    const apart = daysBetween(start.date, date)
    const follows = time && date === splitWhen(event.end).date && (!date || apart === 0 || apart === 1)
    setDate(doc, user, t, 'end', follows ? joinWhen(endDate(start, time), time) : v)
  }
  return (
    <Group title={tr('eventEditor.when')}>
      <FixedDate label={tr('common.start')}>
        <WhenInput value={event.start} approx={event.startApprox} onValue={setStart} onApprox={(v) => setApprox('start', v)} />
      </FixedDate>
      <FixedDate label={tr('common.end')}>
        <WhenInput value={event.end} approx={event.endApprox} onValue={setEnd} onApprox={(v) => setApprox('end', v)} dayFor={(t) => endDate(start, t)} end />
      </FixedDate>
      {endsBeforeStart(event) && <p className="px-3 py-2 text-sm text-amber-700 dark:text-amber-400">{tr('eventEditor.end-before-start')}</p>}
      {val(t, 'rrule') && !isYearly(t) && <p className="px-3 py-2 text-sm text-muted-foreground">{tr('eventEditor.repeats')}</p>}
      <MovePartsRow event={event} />
    </Group>
  )
}

/** In a part of an event: what it takes over from there while nothing of its own is entered. */
const AsInMain = ({ main, children }: { main: EventInfo; children: ReactNode }) => (
  <p className="px-3 py-2.5 text-sm text-muted-foreground">
    {trx('eventEditor.same-as', { title: main.title, children })}
  </p>
)

/** Someone invited in the iPhone's calendar by an address nobody here has: which contact is it? */
function UnknownGuest({ event, propId, mail, name, exclude }: { event: EventInfo; propId: string; mail: string; name: string; exclude: string[] }) {
  const { doc, user } = useApp()
  const assign = (id: string) => assignGuestEmail(doc, user, event.t, propId, mail, id)
  return (
    <>
      <div className="flex items-center gap-2 px-3 py-2 [&>button:first-child]:mt-0">
        <RemoveButton title={tr('common.remove-named', { name: name || mail })} onClick={() => removeProp(doc, user, event.t, propId)} />
        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Mail className="size-4" />
        </span>
        <span className="ml-1 min-w-0 flex-1">
          <span className="block truncate text-sm font-medium">{name || mail}</span>
          <span className="block text-xs text-muted-foreground">{tr('eventEditor.no-contact-yet', { x: name ? `${mail} · ` : '' })}</span>
        </span>
      </div>
      <PersonPicker
        label={tr('eventEditor.assign', { name: name || mail })}
        exclude={exclude}
        kinds={[KIND.person, KIND.org]}
        onPick={assign}
        onCreate={(typed) => assign(createThing(doc, user, KIND.person, splitFullName(typed)))}
      />
    </>
  )
}

/** Who organised it, or who was there. */
function PeopleGroup({ event, above, role, title, add }: { event: EventInfo; above: EventInfo[]; role: EventRole; title: string; add: string }) {
  const { doc, user, clickThing } = useApp()
  const people = eventPeople(doc, event.t, role)
  const put = (id: string) => addToEvent(doc, user, event.t, role, id)
  const unknown = role === 'guest' ? guestEmails(event.t) : []
  const main = people.length || unknown.length ? undefined : above.find((e) => eventPeople(doc, e.t, role).length)
  const taken = main ? eventPeople(doc, main.t, role) : []
  return (
    <Group title={title}>
      {main && <AsInMain main={main}>{taken.map((p) => p.nick?.name ?? displayName(getThing(doc, p.id))).join(', ')}</AsInMain>}
      {people.map(({ id, propId, nick }) => {
        const p = getThing(doc, id)
        const sub = kindOf(p) === KIND.org ? orgSubInfo(doc, id, p) : subWithout(personSubInfo(doc, id, p), nick)
        return (
          <div key={id} data-person-menu={id} className="flex items-center gap-2 px-3 py-2 hover:bg-muted/50 [&>button:first-child]:mt-0">
            <RemoveButton title={tr('common.remove-named', { name: displayName(p) })} onClick={() => removeFromEvent(doc, user, event.t, role, id)} />
            <div className="min-w-0 flex-1">
              <button className="flex w-full min-w-0 items-center gap-3 text-left" onClick={() => clickThing(id, false)}>
                <ThingAvatar thing={p} size={36} />
                <RowText title={displayName(p)} sub={sub} />
              </button>
              {kindOf(p) === KIND.person && <NicknameField className="pl-12" who={id} nick={nick} onChange={(as) => setProp(doc, user, event.t, propId, 'as', as)} />}
            </div>
          </div>
        )
      })}
      {unknown.map((g) => (
        <UnknownGuest key={g.propId} event={event} {...g} exclude={people.map((p) => p.id)} />
      ))}
      {role === 'guest' && !taken.length && !people.some((p) => p.id === user) && <AddRow label={isUpcoming(event) ? tr('eventEditor.i-am-there') : tr('eventEditor.i-was-there')} onClick={() => put(user)} />}
      <PersonPicker
        label={taken.length ? (role === 'host' ? tr('eventEditor.other-host') : tr('eventEditor.only-some-persons')) : add}
        exclude={people.map((p) => p.id)}
        kinds={[KIND.person, KIND.org]}
        onPick={put}
        onCreate={(name) => put(createThing(doc, user, KIND.person, splitFullName(name)))}
        onCreateOrg={role === 'host' ? (name) => put(findOrCreateOrg(doc, user, name)) : undefined}
      />
    </Group>
  )
}

function PlaceGroup({ event, above }: { event: EventInfo; above: EventInfo[] }) {
  const { doc, user } = useApp()
  const [added, setAdded] = useState('')
  const place = propsOf(event.t, 'adr')[0]
  const radius = String(place?.[1].get('radius') ?? '')
  const main = place ? undefined : above.find((e) => eventPlace(e.t))
  return (
    <Group title={tr('common.where')}>
      {main && <AsInMain main={main}>{eventPlace(main.t)}</AsInMain>}
      {place ? (
        <AddressRow key={place[0]} thingId={event.id} thing={event.t} def={PLACE} propId={place[0]} prop={place[1]} removable autoFocus={place[0] === added} place />
      ) : (
        <AddRow label={main ? tr('common.other-place') : tr('common.place')} onClick={() => setAdded(addProp(doc, user, event.t, 'adr'))} />
      )}
      {place && (
        <DropdownMenu>
          <DropdownMenuTrigger className={cn(addRowClass, 'text-muted-foreground')}>
            <span className="min-w-0 flex-1">{tr('common.radius')}</span>
            <span className="text-foreground">{radius ? `${radius} km` : tr('eventEditor.automatic')}</span>
            <ChevronDown className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <MenuRadioGroup value={radius} onValueChange={(km) => setProp(doc, user, event.t, place[0], 'radius', String(km))}>
              <MenuRadioItem value="">{tr('eventEditor.automatic')}</MenuRadioItem>
              {RADII.map((km) => (
                <MenuRadioItem key={km} value={String(km)}>
                  {tr('eventEditor.km', { km })}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </Group>
  )
}

/** `make`: for something that only becomes a thing with its first note. */
export function NotesGroup({ thing, make, placeholder = tr('common.what-happened') }: { thing: YThing | undefined; make?: () => YThing; placeholder?: string }) {
  const { doc, user } = useApp()
  const [open, setOpen] = useState<string | null>(null)
  // those of a single day stand there (EventPage)
  const notes = propsOf(thing, 'note').filter(([, p]) => !p.get('day'))
  const close = () => {
    // a note left empty is not kept
    const p = notes.find(([id]) => id === open)?.[1]
    if (thing && open && p && !propValue(p).trim()) removeProp(doc, user, thing, open)
    setOpen(null)
  }
  return (
    <Group title={tr('common.notes')}>
      {thing && notes.map(([id, p]) => (
        <NotePreview key={id} thing={thing} propId={id} prop={p} removable={notes.length > 1} placeholder={placeholder} onOpen={() => setOpen(id)} />
      ))}
      {!notes.length && (
        <button className="w-full cursor-text px-3 py-3 text-left text-sm text-muted-foreground/60" onClick={() => setOpen(addProp(doc, user, (thing ?? make?.())!, 'note', { text: true }))}>
          {placeholder}
        </button>
      )}
      {thing && <NoteDialog thing={thing} propId={open} placeholder={placeholder} onClose={close} />}
    </Group>
  )
}

/** An event in the sheet: its name, when and where, who organised it and who was there. */
export function EventEditor({ id }: { id: string }) {
  const { doc, user, select } = useApp()
  const t = getThing(doc, id)
  if (!t) return <p className="p-4 text-sm text-muted-foreground">{tr('common.not-found')}</p>
  const event = eventOf(id, t)
  const deleted = !!t.get('deletedAt')
  const guests = eventPeople(doc, t, 'guest').length + guestEmails(t).length
  const above = eventsAbove(doc, event), main = above[0], subs = allSubEvents(doc, id)
  const place = [event, ...above].map((e) => eventPlace(e.t)).find(Boolean)
  const title = val(t, 'title')
  // after deleting: a part leads back to its main event
  const leave = () => (pageIs(id) ? useUi.getState().leave() : select(main ? { kind: 'event', id: main.id } : { kind: 'none' }))
  const searchTitle = () => {
    const { eventsHidden, filter, set, go } = useUi.getState()
    set({ eventsHidden: eventsHidden.filter((k) => k !== 'event') })
    go({ view: 'events', filter: { ...filter, query: '', tokens: [{ k: 'text', id: title.trim() }] } })
  }
  return (
    <div className="pb-8">
      <PageTop picture={<span className="rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10 [&>span]:bg-transparent">
          <DateTile event={event} size={80} />
        </span>} title={event.title}>
        <p className="text-sm text-muted-foreground">{whenText(event) || tr('common.no-date-yet')}</p>
        {main && <p className="text-sm text-muted-foreground">{tr('common.part-of', { title: main.title })}</p>}
        {place && <p className="text-sm text-muted-foreground">{place}</p>}
      </PageTop>
      {deleted && <Notice tone="danger" className="mx-3 mb-4">{tr('common.deleted-by', { t: whoName(doc, t.get('deletedBy')) })}</Notice>}
      <Group title={tr('common.title')}>
        <div className="px-3 py-2">
          <TextSuggest
            value={title}
            onChange={(v) => setVal(doc, user, t, 'title', v)}
            suggestions={eventTitles(doc).filter((x) => x !== title)}
            placeholder={tr('eventEditor.title-example')}
            autoFocus={!title}
            className={cn(fieldBox, 'h-9 px-2 focus-within:ring-2 focus-within:ring-ring/40 [&>button]:right-1.5')}
            inputClassName="font-medium"
          />
        </div>
        {title.trim() && (
          <button className={addRowClass} onClick={searchTitle}>
            <Search className="size-5 shrink-0 p-0.5 text-muted-foreground" />
            <span className="min-w-0 truncate">{tr('eventEditor.search-with', { title: title.trim() })}</span>
          </button>
        )}
      </Group>
      <EventTypeGroup event={event} />
      {main && <MainEventGroup event={event} main={main} />}
      <WhenGroup key={id} event={event} />
      {momentOf(event.start) && (
        <Suspense>
          <EventDay event={event} />
        </Suspense>
      )}
      <SubEventsGroup key={`parts ${id}`} event={event} />
      <PlaceGroup event={event} above={above} />
      <PeopleGroup event={event} above={above} role="host" title={tr('eventEditor.host')} add={tr('eventEditor.host-add')} />
      <PeopleGroup event={event} above={above} role="guest" title={(isUpcoming(event) ? tr('eventEditor.who-comes') : tr('eventEditor.who-was-there')) + (guests || !main ? ` (${guests})` : '')} add={tr('common.person-add')} />
      <NotesGroup thing={t} />
      <Group>
        <button
          className={cn('flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50', !deleted && 'text-destructive')}
          onClick={() => {
            if (deleted) return restoreEvent(doc, user, id)
            deleteEvent(doc, user, id, false)
            leave()
          }}
        >
          {deleted ? <Undo className="size-4" /> : <Trash className="size-4" />}
          {deleted ? tr('common.restore') : subs.length ? tr('eventEditor.delete-only') : main ? tr('eventEditor.part-delete') : tr('eventEditor.delete')}
        </button>
        {!deleted && subs.length > 0 && (
          <button
            className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm text-destructive hover:bg-muted/50"
            onClick={() => {
              deleteEvent(doc, user, id, true)
              leave()
            }}
          >
            <Trash className="size-4" />
            {tr('eventEditor.delete-with', { x: subs.length === 1 ? tr('eventEditor.part') : tr('eventEditor.all-parts', { n: subs.length }) })}
          </button>
        )}
      </Group>
      <DocumentsGroup id={id} />
      <UsageFooter id={id} stamps={t} />
    </div>
  )
}
