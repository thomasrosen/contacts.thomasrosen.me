import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { apiKeys } from '@/model/apiKeys'
import { areasIn } from '@/model/areas/list'
import { isBeforeAreas, toAreas } from '@/model/areas/move'
import { rightIn, viewAs } from '@/model/areas/rights'
import { personOfClient, scopeOfClient } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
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

test('an address book of 1.x moves into the first area: every value is there, each entry under who made it', () => {
  const old = before(), was = { things: old.getMap('things').toJSON(), labels: old.getMap('labels').toJSON(), size: Y.encodeStateAsUpdate(old).byteLength }
  expect(isBeforeAreas(old)).toBe(true)
  const pieces: Uint8Array[] = []
  const doc = toAreas(old, ['anna'], 1720000000000, (u) => pieces.push(u))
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

  // one area, and who moderates it
  expect(areasIn(doc).map((a) => a.id)).toEqual([MAIN])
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
  expect(new Set([...scopes.known.values()].map((c) => c.scope))).toEqual(new Set(['*', MAIN, 'main!', '@max']))
  expect(scopes.sort(Y.encodeStateAsUpdate(copy), { person: 'max', admin: false })).toEqual({ parts: [], refused: [] })
})

test('a big one comes in pieces', () => {
  const old = new Y.Doc(), things = old.getMap<Y.Map<unknown>>('things')
  old.transact(() => {
    for (let i = 0; i < 450; i++) things.set(`p${i}`, new Y.Map<unknown>([['kind', KIND.person], ['props', new Y.Map([[`e${i}`, new Y.Map<unknown>([['key', 'givenName'], ['value', `Person ${i}`]])]])]]))
  })
  const pieces: Uint8Array[] = []
  const doc = toAreas(old, [], 1, (u) => pieces.push(u))
  expect(pieces.length).toBeGreaterThan(5)
  expect(Math.max(...pieces.map((p) => p.byteLength))).toBeLessThan(100_000)
  expect(getRoots(doc).things.size).toBe(450)
  expect(propsOf(getThing(doc, 'p449')).map(([, p]) => p.get('value'))).toEqual(['Person 449'])
})
