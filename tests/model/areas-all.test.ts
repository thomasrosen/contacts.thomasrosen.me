import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { bringLate, deleteArea, entriesIn, filesToGo, moveAll, refusesAll, shareAll, targetsOf, whoSees } from '@/model/areas/all'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { areasForFile } from '@/model/areas/files'
import { areaInfo, areasIn, createArea, setMember } from '@/model/areas/list'
import { areaIds, viewAs } from '@/model/areas/rights'
import { intoArea, scopeOfClient, workIn, workingAreas } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { addLink, addProp, addToArea, areasOf, areasOfEntry, deletedPropsOf, displayName, getThing, historyOf, linkNick, linksOf, liveEntry, propsOf, propValue, rememberLabel, removeProp, sameEntry, setProp, setVal, softDeleteThing, storedLabels } from '@/model/ops'
import type { Media } from '@/model/media'
import { Scopes } from '@/server/scopes'
import { coupleCategory, person, thing } from './book'
import { bigBook } from './big'
import { memory } from './library'

/* All of an area at once (src/model/areas/all.ts): another area gets access, it moves there, the area is deleted. */

/** What a device has that is only in these areas. */
function seenIn(from: Y.Doc, areas: string[], user: string) {
  const doc = new Y.Doc(), wanted = new Set(['*', ...areas.flatMap((a) => [a, `${a}!`])])
  const skip = new Map([...from.store.clients.keys()].map((c) => [c, wanted.has(scopeOfClient(from, c) ?? '') ? 0 : Y.getState(from.store, c)]))
  Y.applyUpdate(doc, Y.encodeStateAsUpdate(from, Y.encodeStateVector(skip)))
  viewAs(doc, { user })
  return doc
}
const send = (from: Y.Doc, to: Y.Doc) => Y.applyUpdate(to, Y.encodeStateAsUpdate(from, Y.encodeStateVector(to)))

/** Anna has two people who know each other in the choir, and an own area nobody else is in. */
function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor'), family = createArea(doc, 'anna', { name: 'Familie' }, 'familie')
  viewAs(doc, { user: 'anna' })
  setMember(doc, choir, 'max', 'write')
  setMember(doc, family, 'lena', 'read')
  workIn(doc, choir)
  person(doc, 'Selma Vogt')
  person(doc, 'Max Becker')
  const tel = addProp(doc, 'anna', thing(doc, 'selma'), 'tel', { value: '+49 30 23125001' })
  const link = addLink(doc, 'anna', 'selma', 'max', coupleCategory(doc))
  return { doc, choir, family, tel, link, selma: thing(doc, 'selma') }
}

test('another area gets access to everything, connections included, and nothing twice', () => {
  const { doc, choir, family, tel, selma } = book()
  // what is only in another area does not go along
  intoArea(doc, MAIN, () => addProp(doc, 'anna', selma, 'email', { value: 'selma@example.org' }))
  addToArea(doc, 'anna', selma, tel, family)
  shareAll(doc, 'anna', choir, family)
  const size = Y.encodeStateAsUpdate(doc).byteLength
  shareAll(doc, 'anna', choir, family)
  expect(Y.encodeStateAsUpdate(doc).byteLength).toBe(size)
  expect(propsOf(selma, 'tel')).toHaveLength(1)
  const lena = seenIn(doc, [family], 'lena')
  expect(displayName(thing(lena, 'selma'))).toBe('Selma Vogt')
  expect(linksOf(lena, 'selma')).toHaveLength(1)
  expect(propsOf(thing(lena, 'selma'), 'email')).toEqual([])
  // it stays where it was
  expect(areasOfEntry(selma, tel).sort()).toEqual([choir, family].sort())
})

test('moving leaves an area empty; who entered what, its history and what refers to it stay', () => {
  const { doc, choir, family, tel, link, selma } = book()
  setProp(doc, 'max', selma, tel, 'value', '+49 30 23125002')
  const nick = addProp(doc, 'max', selma, 'nickname', { value: 'Selmi' })
  setVal(doc, 'anna', getThing(doc, link)!, 'asFrom', nick)
  person(doc, 'Otto Lang')
  softDeleteThing(doc, 'anna', 'otto')
  moveAll(doc, 'anna', choir, family)
  expect(entriesIn(doc, choir, true)).toEqual([])
  expect(areaIds(doc)).toContain(choir)
  const [[now, p]] = propsOf(selma, 'tel')
  expect(propValue(p)).toBe('+49 30 23125002')
  expect(historyOf(p).map((h) => h.value)).toEqual(['+49 30 23125001'])
  expect(p.get('createdBy')).toBe('anna')
  expect(propsOf(selma, 'nickname')[0][1].get('createdBy')).toBe('max')
  // it is not listed as deleted, and its old id still means it
  expect(deletedPropsOf(selma, 'tel')).toEqual([])
  expect(liveEntry(selma, tel)).toBe(now)
  expect(sameEntry(selma, tel, now)).toBe(true)
  expect(linkNick(doc, linksOf(doc, 'selma')[0], 'selma')?.name).toBe('Selmi')
  // also for somebody who never had the old one
  const lena = seenIn(doc, [family], 'lena')
  expect(linkNick(lena, linksOf(lena, 'selma')[0], 'selma')?.name).toBe('Selmi')
  // out of the trash it comes back in the area everything went to
  softDeleteThing(doc, 'anna', 'otto', false)
  expect(areasOf(thing(doc, 'otto'))).toEqual([family])
  // deleted for good it is listed again
  removeProp(doc, 'anna', selma, now)
  expect(deletedPropsOf(selma, 'tel')).toHaveLength(1)
})

test('a deleted area is gone everywhere, and what arrives late goes after the rest', () => {
  const { doc, choir, family, selma } = book(), max = seenIn(doc, [choir], 'max')
  rememberLabel(doc, 'tel', 'Probe')
  expect(storedLabels(doc, 'tel')).toEqual(['Probe'])
  // Max writes without a connection
  addProp(max, 'max', thing(max, 'selma'), 'email', { value: 'selma@example.org' })
  deleteArea(doc, 'anna', choir, family)
  expect(areaIds(doc)).toEqual([MAIN, family].sort())
  expect(areasIn(doc).map((a) => a.id)).not.toContain(choir)
  expect(areasOf(selma)).toEqual([family])
  // where new things went goes there, too, also files
  expect(workingAreas(doc)).toEqual([family])
  expect(areasForFile(doc, 'anna', {})).toEqual([family])
  send(max, doc)
  expect(areasOf(selma).sort()).toEqual([choir, family].sort())
  bringLate(doc, 'anna')
  expect(areasOf(selma)).toEqual([family])
  expect(propsOf(selma, 'email').map(([, p]) => p.get('createdBy'))).toEqual(['max'])
  // Max hears of it: the area is gone, and everything with it he sees nowhere else
  send(doc, max)
  expect(areaIds(max)).not.toContain(choir)
  expect(workingAreas(max)).not.toContain(choir)
  // nobody can move it on, or choose it
  expect(targetsOf(doc, MAIN)).toEqual([family])
  expect(() => shareAll(doc, 'anna', MAIN, choir)).toThrow()
})

test('two areas deleted into each other at the same time: one stays', () => {
  const { doc, choir, family } = book(), other = seenIn(doc, [choir, family, MAIN], 'anna')
  deleteArea(doc, 'anna', choir, family)
  deleteArea(other, 'anna', family, choir)
  send(other, doc)
  send(doc, other)
  for (const d of [doc, other]) expect(areaIds(d).filter((a) => a !== MAIN)).toEqual(['chor'])
  bringLate(doc, 'anna')
  expect(areasOf(thing(doc, 'selma'))).toEqual(['chor'])
  expect(displayName(thing(doc, 'selma'))).toBe('Selma Vogt')
})

test('who may do it, and what has to stay', () => {
  const { doc, choir, family } = book()
  createArea(doc, 'anna', {}, 'own-anna')
  expect(refusesAll(doc, 'delete', MAIN)).toBe('stays')
  expect(refusesAll(doc, 'delete', 'own-anna')).toBe('stays')
  expect(refusesAll(doc, 'move', MAIN)).toBeUndefined()
  const max = seenIn(doc, [choir, family], 'max')
  expect(refusesAll(max, 'share', choir)).toBeUndefined()
  expect(refusesAll(max, 'move', choir)).toBe('right')
  expect(refusesAll(max, 'delete', choir)).toBe('right')
  expect(targetsOf(max, choir)).toEqual([])
  expect(() => deleteArea(doc, 'anna', MAIN, choir)).toThrow()
  expect(() => moveAll(max, 'max', choir, family)).toThrow()
  expect(whoSees(doc, 'move', choir, family)).toEqual({ more: ['lena'], less: ['max'] })
  expect(whoSees(doc, 'share', choir, family)).toEqual({ more: ['lena'], less: [] })
  expect(areaInfo(doc, choir).members).toHaveLength(2)
})

test('photos and files go along, also those of the trash when it moves', () => {
  const { doc, choir, family } = book(), file = (id: string, areas: string[] | undefined, more = {}) => ({ id, createdBy: 'max', props: { areas }, ...more })
  const all = [file('a', [choir]), file('b', [choir, family]), file('c', undefined), file('d', [choir], { deletedAt: 1 }), file('e', [choir], { purged: true })]
  const went = (way: 'share' | 'move', from: string) => filesToGo(doc, all, way, from, family).map(([m, a]) => [m.id, a])
  expect(went('share', choir)).toEqual([['a', { add: [family] }]])
  expect(went('move', choir)).toEqual(['a', 'b', 'd'].map((id) => [id, { add: [family], out: [choir] }]))
  // without a word about areas a file lies in the first one
  expect(went('move', MAIN)).toEqual([['c', { add: [family], out: [MAIN] }]])
})

test('the server takes all of it from who moderates, and nobody else', () => {
  const { doc, choir, family } = book(), cloud = new Y.Doc(), scopes = new Scopes(memory().sql, (client) => Y.getState(cloud.store, client))
  const take = (update: Uint8Array, person?: string) => {
    const { parts, refused } = scopes.sort(update, person ? { person, admin: false } : undefined)
    for (const p of parts) Y.applyUpdate(cloud, p.update)
    return refused
  }
  take(Y.encodeStateAsUpdate(doc))
  shareAll(doc, 'anna', choir, MAIN)
  deleteArea(doc, 'anna', choir, family)
  expect(take(Y.encodeStateAsUpdate(doc, Y.encodeStateVector(cloud)), 'max')).not.toEqual([])
  expect(take(Y.encodeStateAsUpdate(doc, Y.encodeStateVector(cloud)), 'anna')).toEqual([])
  // its people are still known, so that what they wrote before they heard of it arrives
  expect(scopes.rightOf('max', choir)).toBe('write')
})

test('with a big address book it takes no longer than somebody waits', () => {
  const doc = new Y.Doc()
  createArea(doc, 'me', {}, MAIN)
  const family = createArea(doc, 'me', { name: 'Familie' }, 'familie'), third = createArea(doc, 'me', { name: 'Stadtchor' }, 'chor')
  bigBook(doc, 'me')
  viewAs(doc, { user: 'me' })
  const n = entriesIn(doc, MAIN).length
  let at = performance.now()
  shareAll(doc, 'me', MAIN, family)
  const shared = performance.now() - at
  at = performance.now()
  deleteArea(doc, 'me', family, third)
  const moved = performance.now() - at
  expect(entriesIn(doc, third)).toHaveLength(n)
  expect(shared).toBeLessThan(5000)
  expect(moved).toBeLessThan(5000)
})

test('an AI can do the same, and says before what would happen', async () => {
  const { doc, choir, family } = book(), changed: unknown[] = []
  person(doc, 'Lena Sommer')
  const files = [{ id: 'a', name: 'a.jpg', mime: 'image/jpeg', createdBy: 'anna', links: [], props: { areas: [choir] } }] as unknown as Media[]
  const c = (may: (p: string) => boolean = () => true): Context => ({ doc, user: 'anna', may, library: { all: () => files, change: async (id: string, p: object) => (changed.push([id, p]), files[0]) } as unknown as Library })
  const run = (name: string, input: object, may?: (p: string) => boolean) => runAction(ACTIONS, c(may), name, input)
  expect(await ACTIONS.get('delete_area')!.preview!(c(), { id: choir, into: family } as never)).toMatch(/Deletes the area "Stadtchor".*"Familie".*1 photos.*Lena Sommer.*Max Becker/is)
  await expect(run('delete_area', { id: MAIN, into: family })).rejects.toThrow('always stay')
  await expect(run('add_all_to_area', { from: choir, to: choir })).rejects.toThrow('same area')
  // a key that may not change connections does not move the rest without them
  await expect(run('move_all_to_area', { from: choir, to: family }, (p) => p !== 'links.write')).rejects.toThrow('links.write')
  expect(changed).toEqual([])
  expect(areasOf(thing(doc, 'selma'))).toEqual([choir])
  await run('add_all_to_area', { from: choir, to: family })
  expect(changed).toEqual([['a', { by: 'anna', areas: { add: [family] } }]])
  await run('delete_area', { id: choir, into: family })
  expect(areaIds(doc)).not.toContain(choir)
  await expect(run('add_all_to_area', { from: choir, to: family })).rejects.toThrow('No area')
})
