import * as Y from 'yjs'
import { homeArea } from './areas/rights'
import { routed } from './areas/route'
import { BOOK, inArea, OBJECTS } from './areas/scope'

/**
 * Data model (schema v3): one Y.Doc per address book, deliberately generic.
 *
 * Since 2.0 every entry lies in an area, and a device has only the areas its account may read
 * (src/model/areas/scope.ts): the things themselves (root `objects`: kind, stamps, `props`, photos,
 * mergedInto) are for everybody with an account, each prop is in the area of the client that made it.
 *
 * Everything is a "thing" in one map. A thing only has a `kind` (person, org, link, category, …)
 * and a bag of properties. Which properties exist is decided by the frontend, never by the
 * storage, so new kinds and fields need no migration.
 *
 *   things: Y.Map<id, Y.Map {
 *     kind, createdAt, createdBy, updatedAt, updatedBy, deletedAt?, deletedBy?, mergedInto?,
 *     props:  Y.Map<propId, Y.Map { key, value (string | Y.Text), label?, comment?, order,
 *                                   createdAt, createdBy, updatedAt, updatedBy, deletedAt?,
 *                                   history?: Y.Array<{ value, label, comment, at, by }> }>,
 *     photos: Y.Map<photoId, Y.Map { addedAt, addedBy, deletedAt? }>, photo?: currentPhotoId
 *   }>
 *
 * Every property is a list entry: concurrent adds never collide and merging two things simply
 * unions their props. Single-valued props (a link's `from`, a category's `color`) are just the
 * first live entry with that key. Long text (notes) is a Y.Text → character-level merge.
 * Deletes are soft (deletedAt), so a concurrent edit is never lost and history stays readable.
 *
 * Links (connections) are things too: kind 'link' with props from, to, category, dir, note, and
 * optionally role and dates (below).
 *
 * Dates are the same everywhere: key `date`, the value an ISO date cut off after the known part
 * ("2023-10", see period.ts), the label which date it is ("Geburtstag", "Gegründet"), `approx` how
 * exact. When a connection or an event begins and ends are the ones labelled "Beginn" and "Ende"
 * (DATE_LABELS in ops.ts). Only an address and a language level keep their period inside their own
 * entry (`start`, `end`), because a thing can have many of them.
 *
 * Events (a party, a concert) are things of kind 'event' with props title, date (as above,
 * a full one may carry a time: "2026-12-22T21:00"), adr (the place, like a person's address), note, and
 * one prop per person or organisation: `host` (who organises it), `guest` (who was there); `partOf`: the
 * event it is a part of; `eventType`: '' (just an event), 'holiday' or 'trip'; see events.ts.
 *
 * Holidays are calculated (holidays.ts). What was changed about one is a thing of kind 'holiday' with only
 * the difference, for all years: title, shift (days), note, hidden; see ownHolidays.ts.
 *
 * Places are things of kind 'place' with props adr (its value is the name, unless there is a `name`), geo, note, orgCategory
 * and part (which part of an address it is: a street, a town, a country; see placeParts.ts): only
 * where something is kept about one. What is there are the people, organisations and events with that
 * address (`adr` with `place`, on people and events also `org`, and `geo` where somebody said the
 * exact spot). What an organisation or a place is: one prop `orgCategory` per
 * category, with its period; the categories are things too (kind 'orgCategory'; `usedFor` says
 * whether places, people, photos and files can have one as well, see mediaLabels.ts), and so are the
 * labels of people's addresses (kind 'addressLabel'); see places.ts.
 *
 * Facts are sentences (kind 'fact': "Thomas mag Marmelade") with one prop `mention` per person,
 * organisation, place, event or thing they name; a thing is of kind 'topic' (Marmelade); see facts.ts.
 *
 * Tasks (kind 'task') have a title, note (what they are about, written like every text), two dates (`Erstellt`, `Fällig`),
 * `done` (the moment it was ticked off), `partOf` (the task it is a step of), one prop `assignee` per person who is
 * responsible, one `event` per event it belongs to
 * and one `orgCategory` per label; see tasks.ts.
 */

export const SCHEMA_VERSION = 14

export type YThing = Y.Map<unknown>
export type YProp = Y.Map<unknown>
export type Direction = 'ab' | 'ba' | 'both'
/** extra: an address's parts and period at that time (see address.ts) */
export type HistoryItem = {
  value: string
  label?: string
  comment?: string
  extra?: Record<string, string>
  at?: number
  by?: string
  deleted?: boolean
  /** this value lost against a concurrent edit (id of the dropped Yjs item) */
  conflict?: string
  /** with conflict: which attribute was overwritten (value, label, comment, an address part) */
  field?: string
}

export const KIND = { person: 'person', org: 'org', link: 'link', category: 'category', socialService: 'socialService', role: 'role', event: 'event', generation: 'generation', place: 'place', orgCategory: 'orgCategory', addressLabel: 'addressLabel', holiday: 'holiday', fact: 'fact', topic: 'topic', task: 'task' } as const
/** What an object can be changed into, and back (changeKind.ts): it stays the same object. All others are made for one thing only. */
export const TYPES = [KIND.person, KIND.org, KIND.place, KIND.event, KIND.topic] as const
export type ThingType = (typeof TYPES)[number]
export const isType = (kind: unknown): kind is ThingType => (TYPES as readonly unknown[]).includes(kind)

/**
 * Default relation categories. Labels read "A <label> B". Directed ones say what may stand at the
 * start and the end (from → to); undirected ones only `from` (both sides). labelPast: once ended,
 * reverse: the category a directed one is when read from its end ("B ist Kind von A").
 */
export type DefaultCategory = {
  id: string
  label: string
  color: string
  vcard?: string
  directed: boolean
  from: ('person' | 'org')[]
  to?: ('person' | 'org')[]
  labelPast?: string
  reverse?: string
  /** see CategoryType in ops.ts, stored as `categoryType` */
  type?: 'couple' | 'relative' | 'sibling' | 'parent' | 'child' | 'part-of' | 'umbrella' | 'together'
}
export const DEFAULT_CATEGORIES: DefaultCategory[] = [
  { id: 'knows', label: 'kennt', color: '#64748b', vcard: 'acquaintance', directed: false, from: ['person'] },
  { id: 'sibling', label: 'ist Geschwister von', color: '#16a34a', vcard: 'sibling', directed: false, from: ['person'], type: 'sibling' },
  { id: 'works-at', label: 'arbeitet bei', color: '#d97706', directed: true, from: ['person'], to: ['org'] },
  { id: 'worked-at', label: 'hat gearbeitet bei', color: '#a16207', directed: true, from: ['person'], to: ['org'] },
  { id: 'volunteers-at', label: 'engagiert sich bei', color: '#0891b2', directed: true, from: ['person'], to: ['org'], labelPast: 'hat sich engagiert bei' },
  { id: 'founded', label: 'hat gegründet', color: '#7c3aed', directed: true, from: [], to: ['org'] },
  { id: 'member-of', label: 'ist Mitglied von', color: '#2563eb', directed: true, from: [], to: ['org'], labelPast: 'war Mitglied von' },
  { id: 'parent', label: 'ist Elternteil von', color: '#0d9488', vcard: 'parent', directed: true, from: ['person'], to: ['person'], reverse: 'child', type: 'parent' },
  { id: 'child', label: 'ist Kind von', color: '#14b8a6', vcard: 'child', directed: true, from: ['person'], to: ['person'], reverse: 'parent', type: 'child' },
  { id: 'part-of', label: 'gehört zu', color: '#0284c7', directed: true, from: ['org'], to: ['org'], labelPast: 'gehörte zu', reverse: 'umbrella-of', type: 'part-of' },
  { id: 'umbrella-of', label: 'ist Dachorganisation von', color: '#0369a1', directed: true, from: ['org'], to: ['org'], labelPast: 'war Dachorganisation von', reverse: 'part-of', type: 'umbrella' },
  { id: 'together-with', label: 'gehört zusammen mit', color: '#64748b', directed: false, from: ['org'], labelPast: 'gehörte zusammen mit', type: 'together' },
]

export const PALETTE = ['#64748b', '#2563eb', '#16a34a', '#d97706', '#db2777', '#7c3aed', '#0891b2', '#dc2626', '#ca8a04', '#0d9488']

/** A name in more than one language, see words.ts: `text` is in `lang`, the others are in `more`, by code. */
export type Word = { text: string; lang: string; more: Record<string, string> }

/** Of a notification: when it came up, and who skipped it or did what it says, and when. `for`: whom it is for; missing: everybody. */
export type Noted = { since: number; how?: 'skipped' | 'done'; by?: string; at?: number; for?: string[] }

/**
 * Where everything is. Since there are areas (src/model/areas): the objects and `book` are for everybody
 * with an account; the others are those of the area somebody is at home in (`homeArea`).
 */
export function getRoots(doc: Y.Doc) {
  routed(doc)
  const home = <T>(name: string) => doc.getMap<T>(inArea(homeArea(doc), name))
  return {
    /** the same for everybody, and only the server writes it: the version of the schema */
    book: doc.getMap<unknown>(BOOK),
    /** id → thing (person, org, link, category, …) */
    things: doc.getMap<YThing>(OBJECTS),
    /** who was said not to be the same, and the names editors had before they were people */
    get meta() {
      return home<unknown>('meta')
    },
    /** thingId → true: core members, pulled to the centre of the graph */
    get core() {
      return home<boolean>('core')
    },
    /** field key → (label text → addedAt): label suggestions shared by the whole area */
    get labels() {
      return home<Y.Map<number>>('labels')
    },
    get words() {
      return home<Word>('words')
    },
    /** suggestion → since when it is known, and what somebody did about it (inbox.ts) */
    get inbox() {
      return home<Noted>('inbox')
    },
  }
}
