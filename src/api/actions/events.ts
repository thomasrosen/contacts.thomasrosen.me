import { hasParts } from '../../model/address'
import { addToEvent, createEvent, eventsAbove, eventOf, linkSubEvent } from '../../model/events'
import { addProp, dateOf, getThing, propsOf, setDate, setProp, setVal } from '../../model/ops'
import { changeHoliday, holidaysIn, setEventType, setYearly } from '../../model/ownHolidays'
import { LEVELS, partTitle } from '../../model/placeLevels'
import { fullPart, keepPlace, keptPlace } from '../../model/placeParts'
import { addressesToMove, mergePlaces } from '../../model/placeTidy'
import { createPlace, linkTo, linkToOrg, parseGeo, placeAddress, placeInfo, placesAt, setPlaceName, setSpot } from '../../model/places'
import { KIND, type YThing } from '../../model/schema'
import { event, everything } from '../describe'
import { addPlaceLabels, address, addressParts, addSources, geo, setGeo, spot, sources } from '../given'
import { action, bad, thing, type Context } from '../run'
import { approx, id, list, maybe, moment, object, oneOf, text, whole, yes, type Of } from '../schema'

/* Events, places and public holidays. */

const PEOPLE = [KIND.person, KIND.org] as const
const where = object({ place: maybe(id('Id of a place.')), org: maybe(id('Id of an organisation: it is there.')), name: maybe(text('Name of the place, if it is not in the address book.', { maxLength: 200 })), address: maybe(address), geo: maybe(geo) }, 'Where it is.')
const eventFields = {
  start: maybe(moment('When it begins.')),
  startApprox: maybe(approx('For the start.')),
  end: maybe(moment('When it ends.')),
  endApprox: maybe(approx('For the end.')),
  type: maybe(oneOf(['event', 'trip', 'holiday'], 'event, trip, or holiday (a day of its own such as a personal holiday).')),
  yearly: maybe(yes('Comes every year on that date.')),
  hosts: maybe(list(id('Id of a person or organisation.'), 'Who hosts it.')),
  guests: maybe(list(id('Id of a person or organisation.'), 'Who was or will be there.')),
  places: maybe(list(where, 'Where it is.', 20)),
  partOf: maybe(id('Id of the bigger event it is part of.')),
  note: maybe(text('A note, added to those already there.', { minLength: 1, maxLength: 100_000 })),
  sources,
}
async function fill(c: Context, x: string, t: YThing, i: { [K in keyof typeof eventFields]?: Of<(typeof eventFields)[K]> }) {
  const { doc, user } = c
  for (const k of ['start', 'end'] as const) {
    if (i[k] !== undefined) setDate(doc, user, t, k, i[k])
    const a = i[`${k}Approx`], p = dateOf(t, k)
    if (a !== undefined && p) setProp(doc, user, t, p[0], 'approx', a)
  }
  if (i.type) setEventType(doc, user, t, i.type === 'event' ? '' : i.type)
  if (i.yearly !== undefined) setYearly(doc, user, t, i.yearly)
  for (const [role, ids] of [['host', i.hosts], ['guest', i.guests]] as const)
    for (const p of ids ?? []) {
      thing(c, p, 'read', PEOPLE)
      addToEvent(doc, user, t, role, p)
    }
  for (const w of i.places ?? []) {
    if (w.place) thing(c, w.place, 'read', [KIND.place])
    if (w.org) thing(c, w.org, 'read', [KIND.org])
    const { value = '', ...extra } = w.place ? linkTo(placeInfo(doc, w.place)) : w.org ? { ...linkToOrg(doc, w.org), org: w.org } : { value: w.name?.trim() ?? '' }
    const parts = { ...extra, ...(w.address ? (addressParts(w.address) as Record<string, string>) : {}) }
    if (!value && !hasParts(parts) && !w.place && !w.org) throw bad('A place needs "place", "org", "name" or "address"')
    setGeo(c, t, addProp(doc, user, t, 'adr', { value, extra: parts }), w.geo)
  }
  if (i.partOf) {
    const main = thing(c, i.partOf, 'read', [KIND.event])
    if (i.partOf === x || eventsAbove(doc, eventOf(i.partOf, main)).some((e) => e.id === x)) throw bad('An event cannot be part of itself')
    linkSubEvent(doc, user, i.partOf, t)
  }
  if (i.note) addProp(doc, user, t, 'note', { value: i.note, text: true })
  await addSources(c, t, i.sources)
}
const placeFields = { name: maybe(text('Name, if it has one.', { minLength: 1, maxLength: 200 })), address: maybe(address), geo: maybe(geo), rough: maybe(yes('The position is only a rough one.')), labels: maybe(list(id('Id of a label.'), 'Labels to add, only from get_options (those with "place" in usedFor). One is taken away with remove_field.', 20)), note: maybe(text('A note, added to those already there.', { minLength: 1, maxLength: 100_000 })), sources }

const spelling = object({ level: oneOf(LEVELS, 'Which part of the address the place is.'), address }, 'A place as get_notifications or get of a place gives it: its level and its address.')
function spellings(c: Context, i: { from: Of<typeof spelling>; into: Of<typeof spelling> }) {
  const [from, into] = [i.from, i.into].map((x) => fullPart(c.doc, x.level, addressParts(x.address)))
  if (!from || !into) throw bad('The address does not say this part')
  if (from.facet !== into.facet || ['streetAddress', 'postalCode', 'country'].includes(from.facet)) throw bad('Only two streets, districts, towns, counties or states can be merged, both of the same level')
  if (from.key === into.key) throw bad('These are the same place already')
  if (!addressesToMove(c.doc, from)) throw bad(`No address is written like "${partTitle(from)}"`)
  return { from, into }
}

export const events = [
  action({
    name: 'create_event',
    title: 'api.create-event',
    about: 'Adds an event: something that happened or will happen, with date, people and place. Look with get_calendar first whether it is there already. Birthdays belong in the person\'s fields, not here.',
    effect: 'add',
    needs: ['events.write', 'events.read'],
    input: object({ title: text('What it is.', { minLength: 1, maxLength: 500 }), ...eventFields, start: moment('When it begins.') }),
    run: async (c, i) => {
      const x = createEvent(c.doc, c.user, undefined, { start: i.start, end: i.end ?? '' }), t = getThing(c.doc, x)!
      setVal(c.doc, c.user, t, 'title', i.title.trim())
      await fill(c, x, t, i)
      return event(c, x, t, true)
    },
  }),
  action({
    name: 'change_event',
    title: 'api.change-event',
    about: 'Changes an event, or adds people, places and notes to it. People, places and notes are taken away with remove_field.',
    effect: 'change',
    needs: ['events.write', 'events.read'],
    input: object({ id: id('Id of the event.'), title: maybe(text('New title.', { minLength: 1, maxLength: 500 })), ...eventFields }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'write', [KIND.event])
      if (i.title) setVal(c.doc, c.user, t, 'title', i.title.trim())
      await fill(c, i.id, t, i)
      return event(c, i.id, t, true)
    },
  }),
  action({
    name: 'create_place',
    title: 'api.create-place',
    about: 'Adds a place that is no organisation: a park, a viewpoint, a house. With "level" it is a whole street, postcode, town, state or country instead: those are there by themselves as soon as an address lies in them (get of a place lists them under liesIn and inside), and are added only to give them a label, a position or a note. Never guess a position.',
    effect: 'add',
    needs: ['places.write', 'places.read'],
    input: object({ ...placeFields, level: maybe(oneOf(LEVELS, 'Not one spot but all of this part of the address.')) }),
    run: async (c, i) => {
      const parts = i.address ? addressParts(i.address) : {}
      if (!i.name && !hasParts(parts) && !i.geo) throw bad('A place needs a name, an address or a position')
      const whole = i.level && i.level !== 'streetAddress' ? i.level : undefined, part = whole && fullPart(c.doc, whole, parts)
      if (whole && i.name) throw bad('A street, town or country is called as its address says: leave "name" out')
      if (whole && !part) throw bad(`The address does not say which ${whole}`)
      const there = part ? keptPlace(c.doc, part) : hasParts(parts) && parts.houseNumber ? placesAt(c.doc, parts)[0] : undefined
      if (there) throw bad(`This place is there already (${there.id}). Change it with change_place`)
      const x = part ? keepPlace(c.doc, c.user, part) : createPlace(c.doc, c.user, { name: i.name, parts, geo: i.geo ? parseGeo(spot(i.geo)) : undefined, rough: i.rough }), t = getThing(c.doc, x)!
      if (part && i.geo) setSpot(c.doc, c.user, t, spot(i.geo))
      if (part && i.rough && propsOf(t, 'geo')[0]) setProp(c.doc, c.user, t, propsOf(t, 'geo')[0][0], 'rough', '1')
      addPlaceLabels(c, t, i.labels)
      if (i.note) addProp(c.doc, c.user, t, 'note', { value: i.note, text: true })
      await addSources(c, t, i.sources)
      return everything(c, x, t)
    },
  }),
  action({
    name: 'change_place',
    title: 'api.change-place',
    about: 'Changes the name, address or position of a place, or adds labels or a note. A street, town or country keeps its name and address: an address written another way lies in another place.',
    effect: 'change',
    needs: ['places.write', 'places.read'],
    input: object({ id: id('Id of the place.'), ...placeFields }),
    run: async (c, i) => {
      const t = thing(c, i.id, 'write', [KIND.place])
      if ((i.name || i.address) && placeInfo(c.doc, i.id, t).part) throw bad('A street, town or country keeps its name and address. Add a place for the other spelling (create_place with level)')
      addPlaceLabels(c, t, i.labels)
      if (i.name || i.address) {
        const x = placeAddress(t)?.[0] ?? addProp(c.doc, c.user, t, 'adr')
        if (i.name) setPlaceName(c.doc, c.user, t, x, i.name.trim())
        for (const [k, v] of Object.entries(i.address ? addressParts(i.address) : {})) setProp(c.doc, c.user, t, x, k, v)
      }
      if (i.geo) setSpot(c.doc, c.user, t, spot(i.geo))
      if (i.rough !== undefined && propsOf(t, 'geo')[0]) setProp(c.doc, c.user, t, propsOf(t, 'geo')[0][0], 'rough', i.rough ? '1' : '')
      if (i.note) addProp(c.doc, c.user, t, 'note', { value: i.note, text: true })
      await addSources(c, t, i.sources)
      return everything(c, i.id, t)
    },
  }),
  action({
    name: 'merge_places',
    title: 'api.merge-places',
    about: 'Makes two spellings of the same street, district, town, county or state one place: every address written like "from" is written like "into" from then on, and the labels, notes and position kept about "from" move over. Only when the person says that both are the same place; get_notifications suggests such pairs.',
    effect: 'danger',
    needs: ['places.write', 'places.delete', 'fields.write', 'events.write'],
    input: object({ from: spelling, into: spelling }),
    preview: (c, i) => {
      const { from, into } = spellings(c, i)
      return `Rewrites ${addressesToMove(c.doc, from)} addresses from "${partTitle(from)}" to "${partTitle(into)}" and moves what is kept about the place`
    },
    run: (c, i) => {
      const { from, into } = spellings(c, i), rewritten = mergePlaces(c.doc, c.user, from, into), kept = keptPlace(c.doc, into)
      return { rewritten, place: { id: kept?.id, level: into.facet, name: partTitle(into), address: into.parts } }
    },
  }),
  action({
    name: 'change_holiday',
    title: 'api.change-holiday',
    about: 'Changes how a public holiday is shown in the calendar: another name, moved by some days, or hidden. The original is the name get_calendar gives as "holiday".',
    effect: 'change',
    needs: ['events.write'],
    input: object({ holiday: text('Original name of the holiday.', { minLength: 1 }), name: maybe(text('Own name; empty: the original again.')), days: maybe(whole('Moved by so many days; 0: not at all.', -365, 365)), hidden: maybe(yes('Do not show it.')) }),
    run: (c, i) => {
      const y = new Date().getFullYear()
      if (!holidaysIn(c.doc, `${y - 1}-01-01`, `${y + 1}-12-31`).some((h) => (h.original?.name ?? h.name) === i.holiday) && !i.hidden && i.hidden !== false) throw bad(`There is no holiday "${i.holiday}"`)
      if (i.name !== undefined) changeHoliday(c.doc, c.user, i.holiday, 'title', i.name.trim())
      if (i.days !== undefined) changeHoliday(c.doc, c.user, i.holiday, 'shift', i.days ? String(i.days) : '')
      if (i.hidden !== undefined) changeHoliday(c.doc, c.user, i.holiday, 'hidden', i.hidden ? '1' : '')
      return { changed: i.holiday }
    },
  }),
]
