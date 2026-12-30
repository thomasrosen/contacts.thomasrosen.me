import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { apiKeys } from '@/model/apiKeys'
import { areaInfo, areasIn } from '@/model/areas/list'
import { isBeforeAreas, mailMark, toAreas } from '@/model/areas/move'
import { areaName } from '@/model/areaNames'
import { rightIn, viewAs } from '@/model/areas/rights'
import { personOfClient, scopeOfClient } from '@/model/areas/route'
import { MAIN, membersOf } from '@/model/areas/scope'
import { displayName, getThing, propsOf } from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { Scopes } from '@/server/scopes'
import { memory } from './library'

/** An address book as 1.x wrote it: everything in one go, under one client for each device. */
function before() {
  const doc = new Y.Doc(), things = doc.getMap<Y.Map<unknown>>('things')
  const thing = (id: string, kind: string, entries: Record<string, [key: string, value: unknown, by: string]>, more: Record<string, unknown> = {}) => {
    const t = new Y.Map<unknown>(), props = new Y.Map<unknown>()
    things.set(id, t)
    t.set('kind', kind)
    t.set('createdAt', 1700000000000)
    t.set('createdBy', 'anna')
    for (const [k, v] of Object.entries(more)) t.set(k, v)
    t.set('props', props)
    for (const [id, [key, value, by]] of Object.entries(entries)) props.set(id, new Y.Map<unknown>([['key', key], ['value', value], ['order', 1], ['createdAt', 1700000000000], ['createdBy', by], ['history', Y.Array.from([{ value: 'davor', at: 1690000000000, by }])]]))
  }
  doc.transact(() => {
    thing('anna', KIND.person, { a1: ['givenName', 'Anna', 'anna'], a2: ['familyName', 'Becker', 'anna'], a3: ['note', new Y.Text('Mag Marmelade'), 'Max'] })
    thing('max', KIND.person, { m1: ['givenName', 'Max', 'anna'], m2: ['email', 'max@example.org', 'max-alt'] })
    thing('max-alt', KIND.person, { x1: ['givenName', 'Max', 'niemand'] }, { mergedInto: 'max' })
    thing('stadtchor', KIND.org, { s1: ['name', 'Stadtchor', 'anna'] }, { deletedAt: 1710000000000 })
    const meta = doc.getMap('meta')
    meta.set('schemaVersion', 13)
    meta.set('users', new Y.Map([['Max', 'max-alt']]))
    meta.set('apart:anna|max', true)
    doc.getMap('coreMembers').set('anna', true)
    doc.getMap('labels').set('email', new Y.Map([['Privat', 1700000000000]]))
    doc.getMap('words').set('w1', { text: 'Chor', lang: 'de', more: { en: 'Choir' } })
    doc.getMap('inbox').set('n1', { since: 1700000000000 })
    doc.getMap('apiKeys').set('k1', new Y.Map<unknown>([['title', 'Assistent'], ['hash', 'a'.repeat(64)], ['hint', 'abcd'], ['actsAs', 'Max'], ['permissions', ['read']], ['expiresAt', 1700000000000 + 30 * 86_400_000], ['createdAt', 1700000000000], ['createdBy', 'anna']]))
  })
  // something deleted for good, and something changed afterwards
  things.get('anna')!.set('gone', 1)
  things.get('anna')!.delete('gone')
  ;((things.get('anna')!.get('props') as Y.Map<Y.Map<unknown>>).get('a2') as Y.Map<unknown>).set('value', 'Becker')
  return doc
}

test('an address book of 1.x moves into one area: every value is there, each entry under who made it', () => {
  const old = before(), was = { things: old.getMap('things').toJSON(), labels: old.getMap('labels').toJSON(), size: Y.encodeStateAsUpdate(old).byteLength }
  expect(isBeforeAreas(old)).toBe(true)
  const pieces: Uint8Array[] = []
  const doc = toAreas(old, ['anna'], (u) => pieces.push(u))
  expect(isBeforeAreas(doc)).toBe(false)
  expect(isBeforeAreas(new Y.Doc())).toBe(false)

  const r = getRoots(doc)
  expect(r.things.toJSON()).toEqual(was.things)
  expect(r.labels.toJSON()).toEqual(was.labels)
  expect(r.book.toJSON()).toEqual({ schemaVersion: 13 })
  expect(r.meta.toJSON()).toEqual({ users: { Max: 'max-alt' }, 'apart:anna|max': true })
  expect(r.core.toJSON()).toEqual({ anna: true })
  expect(r.words.toJSON()).toEqual({ w1: { text: 'Chor', lang: 'de', more: { en: 'Choir' } } })
  expect(r.inbox.toJSON()).toEqual({ n1: { since: 1700000000000 } })
  expect(displayName(getThing(doc, 'anna')!)).toBe('Anna Becker')
  const note = propsOf(getThing(doc, 'anna')).find(([, p]) => p.get('key') === 'note')![1].get('value')
  expect(note).toBeInstanceOf(Y.Text)
  expect(String(note)).toBe('Mag Marmelade')
  // no old root is left, and what was deleted for good did not come along
  expect([...doc.share.keys()].filter((k) => ['things', 'meta', 'coreMembers', 'labels', 'words', 'inbox', 'apiKeys'].includes(k))).toEqual([])
  expect(Y.encodeStateAsUpdate(doc).byteLength).toBeLessThan(was.size * 1.5)

  // the key now belongs to whom it acts as, who was merged in the meantime
  expect(apiKeys(doc).map((k) => [k.id, k.actsAs, k.title])).toEqual([['k1', 'max', 'Assistent']])

  // one area, what it is called, and who moderates it
  expect(areasIn(doc).map((a) => a.id)).toEqual([MAIN])
  expect(areaInfo(doc, MAIN)).toMatchObject({ name: '', owner: 'anna', at: 1700000000000, members: [{ person: 'anna', right: 'moderate' }] })
  // it is her own area, and called after her, for her too
  expect(areaName(doc, areaInfo(doc, MAIN), 'anna')).toBe('Bereich von Anna Becker')
  expect(areaName(doc, areaInfo(doc, MAIN), 'max')).toBe('Bereich von Anna Becker')
  viewAs(doc, { user: 'anna' })
  expect(rightIn(doc, MAIN)).toBe('moderate')
  viewAs(doc, { user: 'max' })
  expect(rightIn(doc, MAIN)).toBeUndefined()
  viewAs(doc, undefined)

  // where everything lies, and who made which entry
  const entry = (thing: string, id: string) => (getThing(doc, thing)!.get('props') as Y.Map<Y.Map<unknown>>).get(id)!._item!.id.client
  const of = (client: number) => [scopeOfClient(doc, client), personOfClient(doc, client)]
  expect(of(r.things.get('anna')!._item!.id.client)).toEqual(['*', undefined])
  expect(of((getThing(doc, 'anna')!.get('props') as Y.Map<unknown>)._item!.id.client)).toEqual(['*', undefined])
  expect(of(entry('anna', 'a1'))).toEqual([MAIN, 'anna'])
  expect(of(entry('anna', 'a3'))).toEqual([MAIN, 'max']) // a name from before there were ids, of somebody merged since
  expect(of(entry('max', 'm2'))).toEqual([MAIN, 'max'])
  expect(of(entry('max-alt', 'x1'))).toEqual([MAIN, undefined]) // nobody we know

  // the pieces together are the whole, and a server takes them, also from somebody who may only read after that
  const copy = new Y.Doc(), scopes = new Scopes(memory().sql, (c) => Y.getState(copy.store, c))
  for (const u of pieces) for (const p of scopes.sort(u).parts) Y.applyUpdate(copy, p.update)
  expect(getRoots(copy).things.toJSON()).toEqual(was.things)
  expect(copy.store.pendingStructs).toBeNull()
  expect(scopes.rightOf('anna', MAIN)).toBe('moderate')
  expect(new Set([...scopes.known.values()].map((c) => c.scope))).toEqual(new Set(['*', MAIN, membersOf(MAIN), '@max']))
  expect(scopes.sort(Y.encodeStateAsUpdate(copy), { person: 'max', admin: false })).toEqual({ parts: [], refused: [] })
})

test('a big one comes in pieces', () => {
  const old = new Y.Doc(), things = old.getMap<Y.Map<unknown>>('things')
  old.transact(() => {
    for (let i = 0; i < 450; i++) things.set(`p${i}`, new Y.Map<unknown>([['kind', KIND.person], ['props', new Y.Map([[`e${i}`, new Y.Map<unknown>([['key', 'givenName'], ['value', `Person ${i}`]])]])]]))
  })
  const pieces: Uint8Array[] = []
  const doc = toAreas(old, [], (u) => pieces.push(u))
  expect(pieces.length).toBeGreaterThan(5)
  expect(Math.max(...pieces.map((p) => p.byteLength))).toBeLessThan(100_000)
  expect(getRoots(doc).things.size).toBe(450)
  expect(propsOf(getThing(doc, 'p449')).map(([, p]) => p.get('value'))).toEqual(['Person 449'])
})

/** The same address book on another server: it got the changes in another order, so its maps lie differently. */
function elsewhere(doc: Y.Doc) {
  const single: Uint8Array[] = []
  for (const [client] of Y.decodeStateVector(Y.encodeStateVector(doc))) single.push(Y.diffUpdate(Y.encodeStateAsUpdate(doc), Y.encodeStateVector(new Map([...Y.decodeStateVector(Y.encodeStateVector(doc))].map(([c, clock]) => [c, c === client ? 0 : clock])))))
  const copy = new Y.Doc()
  for (const u of single.reverse()) Y.applyUpdate(copy, u)
  return copy
}
const state = (doc: Y.Doc) => new Map([...Y.decodeStateVector(Y.encodeStateVector(doc))].sort((a, b) => a[0] - b[0]))
/** Every piece of a document: where it stands, what it hangs on, how long it is. */
const structs = (doc: Y.Doc) =>
  Y.decodeUpdate(Y.encodeStateAsUpdate(doc))
    .structs.map((s) => {
      const i = s as Y.Item, at = (id: Y.ID | null) => (id ? `${id.client}:${id.clock}` : '')
      return `${at(s.id)}+${s.length} ${typeof i.parent === 'string' ? i.parent : at(i.parent as Y.ID | null)} ${i.parentSub ?? ''} ${at(i.origin)}`
    })
    .sort()
/** Two servers that moved by themselves meet: each takes what the other has. */
function meet(a: Y.Doc, b: Y.Doc) {
  const ua = Y.encodeStateAsUpdate(a), ub = Y.encodeStateAsUpdate(b)
  Y.applyUpdate(a, ub)
  Y.applyUpdate(b, ua)
}
const prop = (doc: Y.Doc, thing: string, id: string) => (getThing(doc, thing)!.get('props') as Y.Map<Y.Map<unknown>>).get(id)

test('the same address book moved on two servers is the very same changes: nothing is there twice', () => {
  const one = before(), other = elsewhere(one)
  expect(other.getMap('things').toJSON()).toEqual(one.getMap('things').toJSON())
  const a = toAreas(one, ['anna']), b = toAreas(other, ['anna'])
  expect(state(b)).toEqual(state(a))
  expect(structs(b)).toEqual(structs(a))
  // ids no device makes up for itself
  expect(Math.min(...state(a).keys())).toBeGreaterThanOrEqual(2 ** 32)
  expect(Math.max(...state(a).keys())).toBeLessThan(Number.MAX_SAFE_INTEGER)

  let news = 0
  a.on('update', () => news++)
  b.on('update', () => news++)
  meet(a, b)
  expect(news).toBe(0)
  expect(a.store.pendingStructs).toBeNull()
})

test('what comes out for an address book stays what it is: whoever changes it counts MOVE up', () => {
  const doc = toAreas(before(), ['anna'])
  // every piece of the document in one number. It changes with anything that is written differently for the
  // same data, and then a server with the version before and one with this would have the same ids for other
  // changes. So: count MOVE up in src/model/areas/move.ts, and only then put the new number here.
  const print = structs(doc).join('\n')
  let n = 0
  for (let i = 0; i < print.length; i++) n = (Math.imul(n, 31) + print.charCodeAt(i)) >>> 0
  expect([structs(doc).length, n]).toEqual([120, 1372354254])
})

test.each(['cloud', 'archive'] as const)('two servers that were not at the same state: what was changed last stays, what only one had is there (%s ahead)', (ahead) => {
  const later = 1790000000000
  const first = before(), second = elsewhere(first), [newer, older] = ahead === 'cloud' ? [first, second] : [second, first]
  // one got a new family name, a new phone number and somebody new, while the other was off
  const things = newer.getMap<Y.Map<unknown>>('things'), anna = things.get('anna')!, props = anna.get('props') as Y.Map<Y.Map<unknown>>
  newer.transact(() => {
    props.get('a2')!.set('value', 'Stern')
    props.get('a2')!.set('updatedAt', later)
    props.set('a9', new Y.Map<unknown>([['key', 'phone'], ['value', '+49 30 23125001'], ['order', 2], ['createdAt', later], ['createdBy', 'anna']]))
    anna.set('updatedAt', later)
    const t = new Y.Map<unknown>()
    things.set('selma', t)
    t.set('kind', KIND.person)
    t.set('createdAt', later)
    t.set('props', new Y.Map([['s1', new Y.Map<unknown>([['key', 'givenName'], ['value', 'Selma'], ['createdAt', later], ['createdBy', 'anna']])]]))
  })
  // and the other one something the first never got, at somebody else
  ;(older.getMap<Y.Map<unknown>>('things').get('max')!.get('props') as Y.Map<Y.Map<unknown>>).set('m9', new Y.Map<unknown>([['key', 'nickname'], ['value', 'Maxi'], ['createdAt', later - 5000], ['createdBy', 'anna']]))

  const a = toAreas(first, ['anna']), b = toAreas(second, ['anna'])
  expect(state(b)).not.toEqual(state(a))
  meet(a, b)
  for (const doc of [a, b]) {
    expect(doc.store.pendingStructs).toBeNull()
    expect(prop(doc, 'anna', 'a2')!.get('value')).toBe('Stern')
    expect(getThing(doc, 'anna')!.get('updatedAt')).toBe(later)
    expect(prop(doc, 'anna', 'a9')!.get('value')).toBe('+49 30 23125001')
    expect(prop(doc, 'max', 'm9')!.get('value')).toBe('Maxi')
    expect(displayName(getThing(doc, 'selma')!)).toBe('Selma')
    expect(String(prop(doc, 'anna', 'a3')!.get('value'))).toBe('Mag Marmelade')
    expect([...getRoots(doc).things.keys()].sort()).toEqual(['anna', 'max', 'max-alt', 'selma', 'stadtchor'])
    expect(areasIn(doc).map((x) => x.id)).toEqual([MAIN])
  }
  expect(b.toJSON()).toEqual(a.toJSON())
  // what is written after that is written into the same on both
  prop(a, 'anna', 'a1')!.set('value', 'Anne')
  meet(a, b)
  expect(prop(b, 'anna', 'a1')!.get('value')).toBe('Anne')
})

test('many objects, each server with changes of its own: both end the same, with the newer of every change', { timeout: 30_000 }, () => {
  const T = 1790000000000
  const make = () => {
    const doc = new Y.Doc(), things = doc.getMap<Y.Map<unknown>>('things')
    doc.transact(() => {
      for (let i = 0; i < 1200; i++) {
        const t = new Y.Map<unknown>()
        things.set(`p${i}`, t)
        t.set('kind', KIND.person)
        t.set('createdAt', 1700000000000 + i)
        t.set('props', new Y.Map([[`e${i}`, new Y.Map<unknown>([['key', 'givenName'], ['value', `Person ${i}`], ['createdAt', 1700000000000 + i], ['createdBy', i % 3 ? 'p1' : 'p2']])]]))
      }
    })
    return doc
  }
  const first = make(), second = elsewhere(first)
  const change = (doc: Y.Doc, i: number, value: string, at: number) => {
    const e = (doc.getMap<Y.Map<unknown>>('things').get(`p${i}`)!.get('props') as Y.Map<Y.Map<unknown>>).get(`e${i}`)!
    doc.transact(() => {
      e.set('value', value)
      e.set('updatedAt', at)
    })
  }
  // forty changes only the one has, forty only the other, and ten both made: the later one counts
  for (let n = 0; n < 40; n++) change(first, n * 7, `A${n}`, T + n * 60_000)
  for (let n = 0; n < 40; n++) change(second, n * 7 + 3, `B${n}`, T + n * 60_000)
  for (let n = 0; n < 10; n++) {
    change(first, 900 + n, `old ${n}`, T + 3_600_000)
    change(second, 900 + n, `new ${n}`, T + 7_200_000 + n * 60_000)
  }
  const a = toAreas(first), b = toAreas(second)
  const clients = state(a).size
  // most of it is the very same on both
  expect([...state(a).keys()].filter((c) => state(b).has(c)).length).toBeGreaterThan(clients * 0.5)
  meet(a, b)
  expect(a.store.pendingStructs).toBeNull()
  expect(b.toJSON()).toEqual(a.toJSON())
  const value = (i: number) => prop(a, `p${i}`, `e${i}`)!.get('value')
  expect(getRoots(a).things.size).toBe(1200)
  for (let n = 0; n < 10; n++) expect(value(900 + n)).toBe(`new ${n}`)
  // what was changed last is written object by object: nothing of the one is lost to the other
  for (let n = 0; n < 40; n++) expect([value(n * 7), value(n * 7 + 3)]).toEqual([`A${n}`, `B${n}`])
  expect(value(5)).toBe('Person 5')
})

test('one server far ahead of the other: together they have exactly what the one ahead has', { timeout: 30_000 }, () => {
  const T = 1790000000000
  const first = new Y.Doc(), person = (doc: Y.Doc, i: number, at: number) => {
    const t = new Y.Map<unknown>()
    doc.getMap<Y.Map<unknown>>('things').set(`p${i}`, t)
    t.set('kind', KIND.person)
    t.set('createdAt', at)
    t.set('updatedAt', at)
    t.set('props', new Y.Map([[`e${i}`, new Y.Map<unknown>([['key', 'givenName'], ['value', `Person ${i}`], ['createdAt', at], ['createdBy', 'p1']])]]))
  }
  first.transact(() => {
    for (let i = 0; i < 700; i++) person(first, i, 1700000000000 + i * 1000)
  })
  const behind = elsewhere(first), ahead = () => {
    const doc = elsewhere(first), things = doc.getMap<Y.Map<unknown>>('things')
    doc.transact(() => {
      // a change that came late (it was made on a phone that was off), one that is new, somebody taken out, and then many new ones
      const old = (things.get('p3')!.get('props') as Y.Map<Y.Map<unknown>>).get('e3')!
      old.set('value', 'Früher geändert')
      old.set('updatedAt', 1700000500000)
      things.get('p3')!.set('updatedAt', 1700000500000)
      const now = (things.get('p4')!.get('props') as Y.Map<Y.Map<unknown>>).get('e4')!
      now.set('value', 'Gerade geändert')
      now.set('updatedAt', T)
      things.get('p4')!.set('updatedAt', T)
      things.get('p5')!.set('deletedAt', T + 1000)
      for (let i = 700; i < 1300; i++) person(doc, i, T + 60_000 + i * 1000)
    })
    return doc
  }
  const wanted = getRoots(toAreas(ahead())).things.toJSON()
  for (const order of ['ahead first', 'behind first']) {
    const a = toAreas(ahead()), b = toAreas(elsewhere(behind))
    if (order === 'ahead first') meet(a, b)
    else meet(b, a)
    expect(a.store.pendingStructs).toBeNull()
    expect(getRoots(a).things.toJSON()).toEqual(wanted)
    expect(getRoots(b).things.toJSON()).toEqual(wanted)
  }
})

test('nobody said whose it is: the area belongs to whoever has the e-mail address', () => {
  const max = toAreas(before(), [], undefined, mailMark(' Max@Example.org'))
  expect(areaInfo(max, MAIN).members).toEqual([{ person: 'max', right: 'moderate' }])
  expect(areaInfo(max, MAIN).owner).toBe('max')
  // of several it is nobody's own, and of nobody: it is called after all of them
  const two = toAreas(before(), ['anna', 'max'])
  expect([areaInfo(two, MAIN).owner, areaName(two, areaInfo(two, MAIN), 'anna')]).toEqual([undefined, 'Bereich von Anna Becker und Max'])
  // the super admins come first, and an address nobody has gives nobody
  expect(areaInfo(toAreas(before(), ['anna'], undefined, mailMark('max@example.org')), MAIN).members).toEqual([{ person: 'anna', right: 'moderate' }])
  expect(areaInfo(toAreas(before(), [], undefined, mailMark('niemand@example.org')), MAIN).members).toEqual([])
  // nothing of the address is in the code
  expect(mailMark('max@example.org')).toBe(mailMark('MAX@example.org '))
  expect(mailMark('max@example.org')).not.toBe(mailMark('max@example.com'))
})
