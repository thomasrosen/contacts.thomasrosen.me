import * as Y from 'yjs'
import { SAYS } from '@/version'
import { viewAs } from '@/model/areas/rights'
import { scopeOfClient } from '@/model/areas/route'
import { addToEvent, createEvent } from '@/model/events'
import { createFact } from '@/model/facts'
import { runMigrations } from '@/model/migrations'
import { addLink, addProp, createCategory, createThing, getThing, setDate, setDetail, setVal } from '@/model/ops'
import { createOrgCategory } from '@/model/places'
import { KIND, type YThing } from '@/model/schema'
import { createTask } from '@/model/tasks'
import invented from '../invented.json' with { type: 'json' }

/** Who makes the changes in the tests. */
export const ME = 'ich'

/** An address book as the server makes it: empty, with everything every address book starts with. */
export async function newBook() {
  const doc = new Y.Doc()
  await runMigrations(doc)
  return doc
}

/** What a device has that is only in these areas: the shells, and what is in them. */
export function seenIn(from: Y.Doc, areas: string[], user: string) {
  const doc = new Y.Doc(), wanted = new Set(['*', ...areas.flatMap((a) => [a, `${a}!`])])
  const skip = new Map([...from.store.clients.keys()].map((c) => [c, wanted.has(scopeOfClient(from, c) ?? '') ? 0 : Y.getState(from.store, c)]))
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(from, Y.encodeStateVector(skip)))
  viewAs(doc, { user })
  return doc
}

export const thing = (doc: Y.Doc, id: string): YThing => getThing(doc, id)!

/** "Anna Becker"; the id is the first name in small letters, unless it is given. */
export function person(doc: Y.Doc, name: string, id = name.split(' ')[0].toLowerCase()) {
  const [given, ...family] = name.split(' ')
  return createThing(doc, ME, KIND.person, [{ key: 'givenName', value: given }, ...(family.length ? [{ key: 'familyName', value: family.join(' ') }] : [])], id)
}

export const org = (doc: Y.Doc, name: string, id = name.toLowerCase().replaceAll(' ', '-')) => createThing(doc, ME, KIND.org, [{ key: 'name', value: name }], id)

export const date = (doc: Y.Doc, id: string, label: string, value: string) => addProp(doc, ME, thing(doc, id), 'date', { label, value })

/** Someone in an organisation, with what is known about it. */
export function membership(doc: Y.Doc, who: string, where: string, details: { role?: string; start?: string; end?: string } = {}, category = 'member-of') {
  const id = addLink(doc, ME, who, where, category, 'ab')
  for (const key of ['role', 'start', 'end'] as const) if (details[key]) setDetail(doc, ME, thing(doc, id), key, details[key])
  return id
}

export const parent = (doc: Y.Doc, of: { parent: string; child: string }) => addLink(doc, ME, of.parent, of.child, 'parent', 'ab')

/** The category for couples, which an address book does not have by itself. */
export const coupleCategory = (doc: Y.Doc) => createCategory(doc, ME, { label: 'ist zusammen mit', labelPast: 'ist Ex von', type: 'couple', fromKinds: ['person'], toKinds: ['person'] })

type Link = { from: string; to: string; what: string; role?: string; start?: string; end?: string }
type Someone = { id: string; name: string; born?: string; died?: string; mail?: string; phone?: string; homes: { town: string; start?: string; end?: string }[] }
/**
 * Puts everybody and everything from tests/invented.json into an address book, under the ids that are there.
 * Facts, events, labels and tasks get ids of their own: `facts.museum`, `events.sommerfest`, `labels.besorgen`, `tasks.kuchen`. Works with `device().doc`, too.
 */
export function addInvented(doc: Y.Doc) {
  const towns = new Map(invented.towns.map(({ id, ...at }) => [id, at]))
  for (const p of invented.people as Someone[]) {
    person(doc, p.name, p.id)
    if (p.born) date(doc, p.id, 'Geburtstag', p.born)
    if (p.died) date(doc, p.id, 'Todestag', p.died)
    for (const key of ['mail', 'phone'] as const) if (p[key]) addProp(doc, ME, thing(doc, p.id), key === 'mail' ? 'email' : 'tel', { value: p[key], label: 'Privat' })
    for (const { town, ...when } of p.homes) addProp(doc, ME, thing(doc, p.id), 'adr', { value: '', label: 'Zuhause', extra: { ...towns.get(town)!, ...when } })
  }
  for (const o of invented.organisations) org(doc, o.name, o.id)
  for (const o of invented.organisations) if ('partOf' in o && o.partOf) membership(doc, o.id, o.partOf, {}, 'part-of')
  for (const { from, to, what, ...details } of invented.connections as Link[]) what === 'knows' ? addLink(doc, ME, from, to, what) : membership(doc, from, to, details, what)
  const facts: Record<string, string> = {}, events: Record<string, string> = {}
  for (const f of invented.facts) {
    const town = 'town' in f && f.town ? towns.get(f.town) : undefined
    facts[f.id] = createFact(doc, ME, { text: f.text, about: [town ? `adr:locality|${town.country}|${town.locality}` : f.about!] })
  }
  for (const e of invented.events) {
    const id = (events[e.id] = createEvent(doc, ME))
    setVal(doc, ME, thing(doc, id), 'title', e.title)
    setDate(doc, ME, thing(doc, id), 'start', e.start)
    e.guests.forEach((guest) => addToEvent(doc, ME, thing(doc, id), 'guest', guest))
  }
  const labels: Record<string, string> = {}, tasks: Record<string, string> = {}
  for (const l of invented.labels) labels[l.id] = createOrgCategory(doc, ME, l.name, '', ['task'])
  for (const x of invented.tasks) {
    const { title, due, ...more } = x
    tasks[x.id] = createTask(doc, ME, { title, due, event: more.event && events[more.event], main: more.partOf && tasks[more.partOf], labels: more.labels?.map((l) => labels[l]) })
    if (more.note) addProp(doc, ME, thing(doc, tasks[x.id]), 'note', { value: more.note, text: true })
  }
  return { facts, events, labels, tasks }
}

/** Two devices that are offline: `exchange` brings them together, as the server would. */
export function twoDevices(from: Y.Doc) {
  const copy = () => {
    const doc = new Y.Doc()
    Y.applyUpdate(doc, Y.encodeStateAsUpdate(from))
    return doc
  }
  const a = copy(), b = copy()
  const exchange = () => {
    const toB = Y.encodeStateAsUpdate(a, Y.encodeStateVector(b)), toA = Y.encodeStateAsUpdate(b, Y.encodeStateVector(a))
    Y.applyUpdate(b, toB)
    Y.applyUpdate(a, toA)
  }
  return { a, b, exchange }
}

/** Everything in it, to compare two of them. */
export const content = (doc: Y.Doc) => doc.getMap('things').toJSON()

/** A request as every app sends it: with its version. */
export const said = (init: RequestInit = {}): RequestInit => ({ ...init, headers: { ...SAYS, ...Object.fromEntries(new Headers(init.headers)) } })
