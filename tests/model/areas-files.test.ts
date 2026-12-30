import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { areasForFile, mayChangeFile, mayTakeFileOut, refusesFileChange } from '@/model/areas/files'
import { GROUND_COLOR, areaInfo, areasIn, createArea, ensureOwnArea, paleArea, setMember } from '@/model/areas/list'
import { moveAll } from '@/model/areas/all'
import { framesOf, partsOf } from '@/model/areas/frames'
import { viewAs } from '@/model/areas/rights'
import { toAreas } from '@/model/areas/move'
import { intoArea, intoAreas, workIn } from '@/model/areas/route'
import { MAIN, ownAreaId } from '@/model/areas/scope'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { applyPatch, type Media, type MediaPatch } from '@/model/media'
import { addProp, addThingToArea, createThing, pairKey, propsOf, setVal } from '@/model/ops'
import { createFact } from '@/model/facts'
import { togetherAnchors } from '@/model/graphTogether'
import { KIND } from '@/model/schema'
import { addToEvent, createEvent } from '@/model/events'
import { addAddress, createPlace, linkTo } from '@/model/places'
import { person, thing } from './book'
import { graphData } from '@/components/graphData'
import { EMPTY_FILTER } from '@/model/filter'

/* Where a new photo or file goes when nobody says, and what somebody may do with one (src/model/areas/files.ts). */

function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const family = createArea(doc, 'anna', { name: 'Familie' }, 'fam'), choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
  viewAs(doc, { user: 'anna' })
  person(doc, 'Laura Müller')
  intoArea(doc, family, () => person(doc, 'Clara Becker'))
  intoArea(doc, choir, () => person(doc, 'Selma Vogt'))
  intoArea(doc, family, () => addProp(doc, 'anna', thing(doc, 'selma'), 'note', { value: 'singt im Alt' }))
  return { doc, family, choir, own: ownAreaId('anna')! }
}
const file = (areas?: string[], createdBy = 'anna') => ({ createdBy, props: areas ? { areas } : {} }) as Pick<Media, 'props' | 'createdBy'>

test('something new that belongs to nothing is only for whoever adds it: their own area, made if it is not there', () => {
  const { doc, own } = book()
  expect(areasIn(doc).map((a) => a.id)).not.toContain(own)
  expect(areasForFile(doc, 'anna', {})).toEqual([own])
  expect(areasIn(doc).map((a) => a.id)).toContain(own)
})

test('where everything from before there were areas was moved for somebody, that is their own area, as long as only they are in it', () => {
  const old = new Y.Doc(), t = new Y.Map<unknown>()
  old.getMap('things').set('anna', t)
  t.set('kind', KIND.person)
  t.set('createdAt', 1700000000000)
  t.set('props', new Y.Map([['a1', new Y.Map<unknown>([['key', 'givenName'], ['value', 'Anna'], ['createdBy', 'anna']])]]))
  const doc = toAreas(old, ['anna'])
  viewAs(doc, { user: 'anna', admin: true })
  expect(areasForFile(doc, 'anna', {})).toEqual([MAIN])
  expect(areasIn(doc).map((a) => a.id)).toEqual([MAIN])
  expect(paleArea(areasIn(doc), 'anna')?.id).toBe(MAIN)
  // somebody else is let in: what is only hers needs an area of its own again
  setMember(doc, MAIN, 'clara', 'read')
  expect(areasForFile(doc, 'anna', {})).toEqual([ownAreaId('anna')])
  expect(areasIn(doc).map((a) => a.id)).toEqual([MAIN, ownAreaId('anna')])
  // and she stays there, also when she is alone in the first one again
  setMember(doc, MAIN, 'clara', undefined)
  expect(areasForFile(doc, 'anna', {})).toEqual([ownAreaId('anna')])
})

test('added to somebody it lies in all the areas they are in; a note, a comment and a transcript where theirs is', () => {
  const { doc, family, choir, own } = book()
  expect(areasForFile(doc, 'anna', { things: ['clara'] })).toEqual([family])
  expect(areasForFile(doc, 'anna', { things: ['clara', 'laura'] }).sort()).toEqual([family, MAIN].sort())
  expect(areasForFile(doc, 'anna', { things: ['selma'] }).sort()).toEqual([choir, family].sort())
  // the note of her that is only in the family's area
  const [note] = propsOf(thing(doc, 'selma'), 'note')[0]
  expect(areasForFile(doc, 'anna', { id: note, props: { noteOf: 'selma' } })).toEqual([family])
  expect(areasForFile(doc, 'anna', { props: { comment: { on: 'selma', prop: note } } })).toEqual([family])
  // on a file: where the file lies
  const other = (id: string) => (id === 'recording' ? file([choir]) : undefined)
  expect(areasForFile(doc, 'anna', { props: { transcriptOf: 'recording' } }, other)).toEqual([choir])
  expect(areasForFile(doc, 'anna', { props: { comment: { on: 'recording' } } }, other)).toEqual([choir])
  // somebody nobody knows here: as if it belonged to nothing
  expect(areasForFile(doc, 'anna', { things: ['nobody'] })).toEqual([own])
})

test('what was chosen wins: for this one thing, or as where new things go', () => {
  const { doc, family, choir } = book()
  workIn(doc, [choir])
  expect(areasForFile(doc, 'anna', {})).toEqual([choir])
  // somebody it belongs to still says more
  expect(areasForFile(doc, 'anna', { things: ['clara'] })).toEqual([family])
  expect(intoAreas(doc, [family, choir], () => areasForFile(doc, 'anna', { things: ['laura'] })).sort()).toEqual([choir, family].sort())
})

test('only where they may write: reading an area does not put anything there', () => {
  const { doc, family, own } = book()
  setMember(doc, family, 'ben', 'read')
  viewAs(doc, { user: 'ben' })
  expect(areasForFile(doc, 'ben', { things: ['clara'] })).toEqual([ownAreaId('ben')])
  expect(mayChangeFile(doc, file([family]))).toBe(false)
  expect(refusesFileChange(doc, file([family]), { by: 'ben', props: { title: 'x' } })?.what).toBe('read')
  // with the right to write: change and add, take out only their own
  const give = (right: 'write' | 'moderate') => (viewAs(doc, { user: 'anna' }), setMember(doc, family, 'ben', right), viewAs(doc, { user: 'ben' }))
  give('write')
  expect(mayChangeFile(doc, file([family]))).toBe(true)
  expect(refusesFileChange(doc, file([family]), { by: 'ben', props: { title: 'x' } })).toBeUndefined()
  expect(mayTakeFileOut(doc, file([family]), family)).toBe(false)
  expect(mayTakeFileOut(doc, file([family], 'ben'), family)).toBe(true)
  expect(refusesFileChange(doc, file([family, own]), { by: 'ben', deleted: true })?.what).toBe('file')
  expect(refusesFileChange(doc, file([family]), { by: 'ben', areas: { out: [family] } })?.what).toBe('file')
  // who moderates takes out what others added, who sees everything too
  give('moderate')
  expect(refusesFileChange(doc, file([family]), { by: 'ben', deleted: true })).toBeUndefined()
  viewAs(doc, { user: 'anna', admin: true })
  expect(refusesFileChange(doc, file([own]), { by: 'anna', deleted: true })).toBeUndefined()
})

test('over the API: a new file goes where what it shows is, else to one\'s own area; into a further area and out again', async () => {
  const { doc, family, choir, own } = book()
  const files: Media[] = []
  const library = {
    all: () => files,
    add: async (f: { name: string; mime: string; props: Media['props']; links: Media['links'] }) => {
      const m = { id: `file-${files.length + 1}`, name: f.name, mime: f.mime, size: 1, hash: 'x', createdAt: 1, createdBy: 'anna', updatedAt: 1, ready: true, props: f.props, links: f.links } as unknown as Media
      files.push(m)
      return m
    },
    change: async (id: string, patch: MediaPatch) => {
      const i = files.findIndex((m) => m.id === id)
      return (files[i] = applyPatch(files[i], patch, 2))
    },
  } as unknown as Library
  const c: Context = { doc, user: 'anna', library, may: () => true }
  const run = (name: string, input: unknown) => runAction(ACTIONS, c, name, input) as Promise<{ id: string; areas: string[]; changed: { areas: string[] } }>
  const picture = { type: 'image/jpeg', base64: btoa('not really a picture') }

  expect((await run('add_file', { name: 'a.jpg', ...picture, shows: [{ id: 'clara' }] })).areas).toEqual([family])
  expect((await run('add_file', { name: 'b.jpg', ...picture })).areas).toEqual([own])
  const third = await run('add_file', { name: 'c.jpg', ...picture, areas: [choir] })
  expect(third.areas).toEqual([choir])
  await expect(run('add_file', { name: 'd.jpg', ...picture, areas: ['nowhere'] })).rejects.toThrow(/No area/)

  expect((await run('get_areas_of', { id: third.id })).areas).toEqual([choir])
  expect((await run('add_to_area', { id: third.id, area: family })).changed.areas.sort()).toEqual([choir, family].sort())
  await expect(run('add_to_area', { id: third.id, area: family, field: 'x' })).rejects.toThrow(/no fields/)
  expect((await run('take_out_of_area', { id: third.id, area: choir })).changed.areas).toEqual([family])
  await expect(run('take_out_of_area', { id: third.id, area: family })).rejects.toThrow(/no other area/)

  // somebody who writes in the family's area adds to it, and takes out only what is theirs
  setMember(doc, family, 'ben', 'write')
  setMember(doc, choir, 'ben', 'write')
  viewAs(doc, { user: 'ben' })
  const his = (name: string, input: unknown) => runAction(ACTIONS, { ...c, user: 'ben' }, name, input) as ReturnType<typeof run>
  expect((await his('add_to_area', { id: third.id, area: choir })).changed.areas.sort()).toEqual([choir, family].sort())
  await expect(his('take_out_of_area', { id: third.id, area: choir })).rejects.toThrow(/added yourself/)
  // and not into an area he is not in
  await expect(his('add_to_area', { id: third.id, area: own })).rejects.toThrow(/only read in this area/)
})

test('the graph: photos and files stand with who is on them, and alone only in the frame of their area', () => {
  const { doc, family, choir } = book()
  const on = (id: string, things: string[], areas?: string[]) => ({ id, name: id + '.jpg', mime: 'image/jpeg', links: things.map((t, i) => ({ id: id + i, thing: t })), props: areas ? { areas } : {} }) as Media
  const gv = { cats: {} }, files = [on('a', ['laura']), on('b', []), on('c', ['clara'], [family]), on('d', ['nobody'])]

  // without frames: only what shows somebody who is there
  const plain = graphData(doc, EMPTY_FILTER, gv, [], files)
  expect([...plain.fileOf.keys()]).toEqual(['a', 'c'])
  expect(plain.pairs.get('a|laura')?.file).toBe(true)
  expect(plain.lineMap.get('a|laura')).toHaveLength(1)
  expect(plain.label.name('a')).toBe('a.jpg')
  // a file does not make anybody better connected
  expect(plain.degree.get('laura') ?? 0).toBe(0)

  // with frames: each in its areas, also the one that shows nobody
  const framed = graphData(doc, EMPTY_FILTER, gv, [MAIN, family, choir], files)
  expect([...framed.fileOf.keys()]).toEqual(['a', 'b', 'c', 'd'])
  const of = (id: string) => framed.frames!.of[framed.nodeIds.indexOf(id)]
  expect(of('b')).toEqual([MAIN])
  expect(of('c')).toEqual([family])
  // an area that is switched off takes its files along
  expect([...graphData(doc, EMPTY_FILTER, { ...gv, areasOff: [family] }, [MAIN, family, choir], files).fileOf.keys()]).toEqual(['a', 'b', 'd'])
})

test('the graph: the frame of an area only oneself is in holds only who is in it, too', () => {
  const { doc, family, choir } = book()
  // only one person is in it and moderates it: their own area first, else the oldest
  const mine = createArea(doc, 'anna', {}, ownAreaId('anna')), later = createArea(doc, 'anna', { name: 'Später' })
  setMember(doc, family, 'ben', 'read')
  setMember(doc, choir, 'ben', 'write')
  expect(paleArea([areaInfo(doc, later), areaInfo(doc, mine), areaInfo(doc, family)], 'anna')?.id).toBe(mine)
  expect(paleArea([areaInfo(doc, later), areaInfo(doc, family)], 'anna')?.id).toBe(later)
  // an area with somebody else in it, or one of somebody else, never is
  expect(paleArea([areaInfo(doc, family), areaInfo(doc, choir)], 'anna')).toBeUndefined()
  expect(paleArea([areaInfo(doc, mine)], 'ben')).toBeUndefined()
  // one's own area is grey at first
  const fresh = new Y.Doc()
  expect(areaInfo(fresh, ensureOwnArea(fresh, 'ben')!).color).toBe(GROUND_COLOR)

  intoArea(doc, mine, () => person(doc, 'Ada Stern', 'ada'))
  const on = (id: string, areas: string[]) => ({ id, name: id + '.jpg', mime: 'image/jpeg', links: [] as Media['links'], props: { areas } }) as Media
  const g = graphData(doc, EMPTY_FILTER, { cats: {} }, [mine, family, choir], [on('x', [mine]), on('y', [mine, family])])
  const of = (id: string) => g.frames!.of[g.nodeIds.indexOf(id)]
  expect(g.frames!.shown).toEqual([mine, family, choir])
  expect(of('ada')).toEqual([mine])
  expect(of('x')).toEqual([mine])
  expect(of('y')).toEqual([mine, family])
  // switched off: gone with all that is only in it
  const off = graphData(doc, EMPTY_FILTER, { cats: {}, areasOff: [mine] }, [mine, family, choir], [on('x', [mine])])
  expect(off.frames!.shown).toEqual([family, choir])
  expect(off.nodeIds).not.toContain('ada')
  expect(off.nodeIds).not.toContain('x')
  // everything went to another area, only Ada is in both: the frame of one's own is around her alone
  moveAll(doc, 'anna', mine, choir)
  addThingToArea(doc, 'anna', thing(doc, 'ada'), mine)
  const after = graphData(doc, EMPTY_FILTER, { cats: {} }, [mine, choir])
  const parts = partsOf(after.nodeIds.map((id, i) => ({ id, areas: after.frames!.of[i] })), after.frames!.shown)
  expect(framesOf(parts, [mine]).flatMap((f) => f.parts.flatMap((i) => parts[i].ids))).toEqual(['ada'])
})

test('the graph: events and places stand with who takes part and who is there', () => {
  const { doc, family } = book()
  const laura = 'laura'
  const e = createEvent(doc, 'anna', { id: 'clara', role: 'guest' })
  setVal(doc, 'anna', thing(doc, e), 'title', 'Chorprobe')
  addToEvent(doc, 'anna', thing(doc, e), 'host', laura)
  const alone = createEvent(doc, 'anna')
  setVal(doc, 'anna', thing(doc, alone), 'title', 'Sommerfest')
  const p = createPlace(doc, 'anna', { name: 'Probenraum' })
  addAddress(doc, 'anna', laura, linkTo({ id: p, name: 'Probenraum', parts: {} }))
  addAddress(doc, 'anna', e, linkTo({ id: p, name: 'Probenraum', parts: {} }))

  // not asked for: not there
  expect(graphData(doc, EMPTY_FILTER, { cats: {} }).sideOf.size).toBe(0)
  const g = graphData(doc, EMPTY_FILTER, { cats: {}, events: true, places: true })
  expect(Object.fromEntries(g.sideOf)).toEqual({ [e]: 'event', [alone]: 'event', [p]: 'place' })
  // tied to who takes part, who is there, and the event to its place; none of it is a connection
  for (const [a, b] of [[e, 'clara'], [e, laura], [p, laura], [p, e]]) expect(g.pairs.get(pairKey(a, b))?.file).toBe(true)
  expect(g.degree.get(laura) ?? 0).toBe(0)
  expect(g.label.name(e)).toBe('Chorprobe')
  expect(g.label.name(p)).toBe('Probenraum')
  expect(g.label.mark(e)).toBe(':event')
  expect(g.label.sign(p)).toMatchObject({ org: false, mark: '' })
  expect(g.label.sign(e)).toBeUndefined()
  // while something is searched for, only what belongs to who is found
  const found = graphData(doc, { ...EMPTY_FILTER, query: 'Clara' }, { cats: {}, events: true, places: true })
  expect([...found.sideOf.keys()]).toEqual([e, p])
  // with frames each stands in its areas
  const framed = graphData(doc, EMPTY_FILTER, { cats: {}, events: true }, [MAIN, family])
  // made out of somebody of the family, so it lies there
  expect(framed.frames!.of[framed.nodeIds.indexOf(e)]).toEqual([family])
  expect(framed.frames!.of[framed.nodeIds.indexOf(alone)]).toEqual([MAIN])
})

test('the graph: facts and things stand with everybody and everything they name', () => {
  const { doc, family } = book()
  const museum = createThing(doc, 'anna', KIND.topic, [{ key: 'label', value: 'Museum' }], 'museum')
  const f = createFact(doc, 'anna', { text: 'Dort gibt es ein tolles Museum', about: ['laura', 'clara', museum] })
  const m = { id: 'scan', name: 'Notiz.md', mime: 'text/markdown', links: [] as Media['links'], props: { noteOf: 'laura' }, createdBy: 'anna' } as unknown as Media

  // not asked for: not there
  expect(graphData(doc, EMPTY_FILTER, { cats: {} }).sideOf.size).toBe(0)
  const g = graphData(doc, EMPTY_FILTER, { cats: {}, facts: true, topics: true }, [], [m], { named: () => [f, 'clara'] })
  expect(Object.fromEntries(g.sideOf)).toEqual({ [museum]: 'topic', [f]: 'fact' })
  // the fact hangs at whom it is about and at the thing; the thing only at the fact
  for (const other of ['laura', 'clara', museum]) expect(g.pairs.get(pairKey(f, other))?.file).toBe(true)
  expect(g.pairs.has(pairKey(museum, 'laura'))).toBe(false)
  expect(g.label.name(f)).toBe('Dort gibt es ein tolles Museum')
  expect(g.label.mark(f)).toBe(':chat')
  expect(g.label.mark(museum)).toBe(':lightbulb')
  // a note stands at what it is on, and at whom and what its text names
  for (const other of ['laura', 'clara', f]) expect(g.pairs.get(pairKey('scan', other))?.file).toBe(true)
  expect(g.label.name('scan')).toBe('Notiz')
  // without the facts a thing hangs at whom it is named with
  const only = graphData(doc, EMPTY_FILTER, { cats: {}, topics: true })
  for (const other of ['laura', 'clara']) expect(only.pairs.get(pairKey(museum, other))?.file).toBe(true)
  // with frames a fact stands where it was written: with those it is about
  const framed = graphData(doc, EMPTY_FILTER, { cats: {}, facts: true }, [MAIN, family])
  expect(framed.frames!.of[framed.nodeIds.indexOf(f)].length).toBeGreaterThan(0)
})

test('the graph: who went through something together stands closer, never more than by a connection', () => {
  const { doc } = book()
  const people = new Set(['laura', 'clara', 'selma'])
  const photo = (id: string, on: string[], name = 'a.jpg') => ({ id, name, mime: name.endsWith('.jpg') ? 'image/jpeg' : 'text/markdown', links: on.map((thing) => ({ thing })), props: {}, createdBy: 'anna' }) as unknown as Media
  expect(togetherAnchors(doc, people, [])).toEqual([])
  // one photo counts little, many count more, a crowd does not count
  const one = togetherAnchors(doc, people, [photo('1', ['laura', 'clara'])])
  expect(one).toEqual([{ id: 'with:clara,laura', label: 'Oft zusammen', weight: 0.2, members: ['clara', 'laura'] }])
  const many = togetherAnchors(doc, people, Array.from({ length: 200 }, (_, i) => photo(String(i), ['laura', 'clara'])))
  expect(many[0].weight).toBe(1)
  expect(togetherAnchors(doc, people, [photo('1', ['laura'])])).toEqual([])
  // an event and a fact count, too, and the group is called like the event
  const e = createEvent(doc, 'anna', { id: 'clara', role: 'guest' })
  setVal(doc, 'anna', thing(doc, e), 'title', 'Chorprobe')
  addToEvent(doc, 'anna', thing(doc, e), 'guest', 'selma')
  createFact(doc, 'anna', { text: 'Dort gibt es ein tolles Museum', about: ['clara', 'selma'] })
  const both = togetherAnchors(doc, people, [])
  expect(both).toEqual([{ id: 'with:clara,selma', label: 'Chorprobe', weight: 0.65, members: ['clara', 'selma'] }])
  // in the graph it is one more thing that pulls, and it can be switched off
  expect(graphData(doc, EMPTY_FILTER, { cats: {} }).anchors.some((a) => a.id === 'with:clara,selma')).toBe(true)
  expect(graphData(doc, EMPTY_FILTER, { cats: {}, together: false }).anchors.some((a) => a.id.startsWith('with:'))).toBe(false)
})
