import { describe, expect, test } from 'vitest'
import type { Media, MediaCreate, MediaProps } from '@/model/media'
import type { Piles } from '@/model/mediaFar'
import { createThing } from '@/model/ops'
import { pileName, pileNames, setTowns } from '@/model/pileNames'
import { findPile, flat, heap, pilesOf, scopeOf, type GuidePhotos, type Pile, type Scope, type Span, type Taken } from '@/model/piles'
import { ensurePlaceCategories } from '@/model/places'
import { KIND } from '@/model/schema'
import { ME, newBook, org, person } from './book'
import { memoryLibrary } from './library'

/* Stacks in stacks (src/model/piles.ts): what lies together follows from events, guides, time and place. */

const at = (s: string) => new Date(s).getTime()
const HOME: [number, number] = [13.4, 52.5], AWAY: [number, number] = [121.5, 25.03]
/** `n` photos, `minutes` apart. */
const row = (name: string, start: string, n: number, minutes = 5, spot: [number, number] | undefined = HOME): Taken[] => Array.from({ length: n }, (_, i) => ({ id: `${name}${i}`, at: at(start) + i * minutes * 60_000, day: true, spot }))
const make = (photos: Taken[], { series = [], events = [], guides = [], ...scope }: { series?: string[][]; events?: Span[]; guides?: GuidePhotos[] } & Partial<Scope> = {}) => pilesOf({ photos, series, events, guides, ...scope, better: (a, b) => (a < b ? -1 : 1) })
/** "day:a0(3)", what lies in it behind it */
const say = (items: (string | Pile)[]): string[] => items.flatMap((x) => (typeof x === 'string' ? [] : [`${x.id}(${flat([x]).length})`, ...say(x.items).map((s) => `> ${s}`)]))
const span = (id: string, from: string, to: string, more: Partial<Span> = {}): Span => ({ id, from: at(from), to: at(to), ...more })

describe('Stapel in Stapeln', () => {
  test('ein Tag ist ein Stapel, auch über Mitternacht; zwei Fotos sind keiner', () => {
    const items = make([...row('a', '2025-05-03T21:00', 5, 60), ...row('b', '2025-05-06T10:00', 2)])
    expect(say(items)).toEqual(['day:a0(5)'])
    expect(items.slice(0, 2)).toEqual(['b1', 'b0'])
  })

  test('an einem Tag mit vielen Fotos liegt zusammen, was am Stück entstand', () => {
    expect(say(make([...row('a', '2025-05-03T10:00', 8), ...row('b', '2025-05-03T13:00', 8), ...row('c', '2025-05-03T16:00', 1)]))).toEqual(['day:a0(17)', '> part:b0(8)', '> part:a0(8)'])
  })

  test('fast gleiche Fotos zählen als eines und werden nie getrennt', () => {
    const photos = [...row('a', '2025-05-03T10:00', 3), { id: 'copy', at: at('2026-02-01T10:00'), day: true }]
    expect(say(make(photos, { series: [['a0', 'a1']] }))).toEqual([])
    // the copy was only saved later
    const [day] = make(photos, { series: [['copy', 'a2']] }) as Pile[]
    expect(day.id).toBe('day:a0')
    expect(flat([day])[0]).toBe('a2')
    expect(day.to).toBe(at('2025-05-03T10:10'))
  })

  test('mehrere Tage weit weg sind eine Reise mit Tagen darin', () => {
    const home = Array.from({ length: 12 }, (_, i) => row(`h${i}-`, `2025-0${1 + (i % 6)}-0${1 + (i % 9)}T10:00`, 1)).flat()
    const trip = ['04-10', '04-11', '04-12'].flatMap((d, i) => row(`t${i}-`, `2025-${d}T12:00`, 4, 30, AWAY))
    // nobody knows where it was taken, but it was in between
    const between = [{ id: 'x', at: at('2025-04-11T20:00'), day: true }]
    expect(say(make([...home, ...trip, ...between]))).toEqual(['trip:t0-0(13)', '> day:t2-0(4)', '> day:t1-0(4)', '> day:t0-0(4)'])
  })

  test('ein Ereignis ist ein Stapel, sein Teil liegt darin, das kürzere geht vor', () => {
    const photos = [...row('a', '2025-05-03T10:00', 4), ...row('b', '2025-05-03T20:00', 4), ...row('c', '2025-05-04T10:00', 4)]
    const events = [span('wochenende', '2025-05-03T00:00', '2025-05-05T05:00'), span('feier', '2025-05-03T19:00', '2025-05-04T02:00', { above: 'wochenende' })]
    expect(say(make(photos, { events }))).toEqual(['event:wochenende(12)', '> day:c0(4)', '> event:feier(4)', '> day:a0(4)'])
    // without being said a part of it
    expect(say(make(photos, { events: [events[0], { ...events[1], above: undefined }] }))[2]).toBe('> event:feier(4)')
    // two parts of each other
    expect(say(make(photos, { events: [{ ...events[0], above: 'feier' }, events[1]] })).length).toBeGreaterThan(1)
  })

  test('ein Foto von woanders gehört nicht zum Ereignis, ein verknüpftes immer', () => {
    const photos = [...row('a', '2025-05-03T20:00', 3), ...row('b', '2025-05-03T20:00', 1, 5, AWAY), ...row('c', '2025-08-03T20:00', 1)]
    const events = [span('feier', '2025-05-03T19:00', '2025-05-04T02:00', { area: { center: HOME, km: 5, box: [0, 0, 0, 0] }, ids: ['c0'] })]
    expect(flat([findPile(make(photos, { events }), 'event:feier')!]).sort()).toEqual(['a0', 'a1', 'a2', 'c0'])
  })

  test('die Fotos eines Rezepts liegen zusammen, wann auch immer sie entstanden', () => {
    const photos = [...row('a', '2025-05-03T10:00', 5), ...row('b', '2025-09-03T10:00', 1)]
    expect(say(make(photos, { guides: [{ id: 'brot', name: 'Brot', ids: ['a0', 'b0', 'gone'] }] }))).toEqual(['doc:brot(2)', 'day:a1(4)'])
  })

  test('was gezeigt wird: Stapel an der Stelle ihres neuesten Fotos, keiner um alles herum', () => {
    const photos = [...row('a', '2025-05-03T10:00', 4), ...row('b', '2025-05-06T10:00', 1), ...row('c', '2025-05-09T10:00', 4)], items = make(photos)
    const list = photos.toReversed().map(({ id }) => ({ id })), none = new Map<string, string[]>()
    const all = heap(list, items, none)
    expect(all.list.map((m) => m.id)).toEqual(['c0', 'b0', 'a0'])
    expect(all.heaps.get('a0')!.list.map((m) => m.id)).toEqual(['a3', 'a2', 'a1', 'a0'])
    // the front one is not shown, or too few are left
    expect(heap(list.filter((m) => m.id !== 'a0'), items, none).list.map((m) => m.id)).toEqual(['c0', 'b0', 'a1'])
    expect(heap(list.filter((m) => !['a0', 'a1'].includes(m.id)), items, none).list.map((m) => m.id)).toEqual(['c0', 'b0', 'a3', 'a2'])
    expect(heap(list.filter((m) => m.id.startsWith('a')), items, none).heaps.size).toBe(0)
  })

  test('ein Stapel wird auch gefunden, wenn ein älteres Foto dazukam', () => {
    const photos = row('a', '2025-05-03T10:00', 4), before = row('0', '2025-05-03T09:00', 1)
    expect(findPile(make([...before, ...photos]), 'day:a0')!.id).toBe('day:00')
  })

  test('200.000 Fotos in unter zwei Sekunden', () => {
    const photos = Array.from({ length: 200_000 }, (_, i): Taken => ({ id: `p${i}`, at: at('2010-01-01') + i * 2_500_000 + (i % 7) * 60_000, day: true, spot: i % 900 < 60 ? AWAY : HOME }))
    const start = performance.now(), items = make(photos)
    expect(performance.now() - start).toBeLessThan(2000)
    expect(flat(items)).toHaveLength(200_000)
  })
})

/** The same with something known of each. */
const known = (photos: Taken[], tags: string[], more: Partial<Taken> = {}): Taken[] => photos.map((p) => ({ ...p, ...more, tags: [...(p.tags ?? []), ...tags] }))
const kinds = (items: (string | Pile)[]) => items.flatMap((x) => (typeof x === 'string' ? [] : [x.id]))

describe('Namen der Stapel', () => {
  /** Many others, each day somewhere else in the same town and with somebody who is always there. */
  const others = () => Array.from({ length: 40 }, (_, i) => known(row(`o${i}-`, `2024-0${1 + (i % 9)}-${10 + (i % 18)}T10:00`, 1), ['on:erika', ...(i % 9 ? [] : ['on:max'])])).flat()
  const book = async () => {
    const doc = await newBook()
    ensurePlaceCategories(doc)
    person(doc, 'Anna Becker', 'anna')
    person(doc, 'Max Beispiel', 'max')
    person(doc, 'Clara Becker', 'clara')
    person(doc, 'Erika Muster', 'erika')
    org(doc, 'Stadtchor', 'stadtchor')
    createThing(doc, ME, KIND.topic, [{ key: 'label', value: 'Gitarre' }], 'gitarre')
    return doc
  }
  const nameOf = async (photos: Taken[], more = {}) => pileName(await book(), findPile(make([...others(), ...photos]), 'day:a0')!, more)

  test('was die meisten Fotos gemeinsam haben; wer überall ist, sagt nichts', async () => {
    const a = row('a', '2023-05-03T10:00', 4)
    expect(await nameOf(known(a, ['on:erika', 'on:anna', 'on:stadtchor', 'on:gitarre', 'on:clara']))).toEqual({ title: 'Stadtchor, Gitarre, Anna, Clara', sub: '3. Mai 2023' })
    // one alone with the whole name; only on one of four: not said
    expect((await nameOf([...known(a.slice(0, 3), ['on:anna']), ...known(a.slice(3), ['on:clara'])])).title).toBe('Anna Becker')
    // nothing is known: the date, as before
    expect(await nameOf(known(a, ['on:erika']))).toEqual({ title: '3. Mai 2023', sub: '' })
  })

  test('ein Titel steht allein, Labels nur, wenn sie etwas sagen', async () => {
    const a = row('a', '2023-05-03T10:00', 4)
    expect((await nameOf(a.map((p, i) => (i < 2 ? { ...p, title: 'Konzert im Park' } : known([p], ['on:anna'])[0])))).title).toBe('Konzert im Park')
    // only one of four is called that
    expect((await nameOf([{ ...a[0], title: 'Konzert im Park' }, ...known(a.slice(1), ['on:anna'])])).title).toBe('Anna Becker')
    expect((await nameOf(a.map((p, i) => ({ ...p, title: `Probe ${i + 1}` })))).title).toBe('Probe')
    expect((await nameOf(known(a, ['label:org-category-nature', 'label:org-category-outside']))).title).toBe('Natur')
  })

  test('ein Dateiname ist nie ein Name; gleiche Namen nebeneinander sagen zuerst, wann', async () => {
    const doc = await book(), file = () => ({ name: 'IMG_1234.jpg', props: {} })
    const day = findPile(make([...others(), ...known(row('a', '2023-05-03T10:00', 4), ['file:x'])]), 'day:a0')!
    expect(day.about).toContainEqual(['file:x', 100])
    expect(pileName(doc, day, { file }).title).toBe('3. Mai 2023')
    const items = make([...others(), ...['2023-05-03', '2023-06-04'].flatMap((d, i) => known(row(`${'ab'[i]}`, `${d}T10:00`, 4), ['on:anna'])), ...known(row('c', '2023-07-05T10:00', 4), ['on:clara'])]), twice = ['c', 'b', 'a'].map((n) => findPile(items, `day:${n}0`)!)
    expect([...pileNames(doc, twice).values()]).toEqual([{ title: 'Clara Becker', sub: '5. Juli 2023' }, { title: '4. Juni 2023', sub: 'Anna Becker' }, { title: '3. Mai 2023', sub: 'Anna Becker' }])
  })

  test('was die App selbst auf Bildern sieht, steht hinten, „Stadt“ neben dem Namen der Stadt gar nicht', async () => {
    setTowns(() => [['Köln', AWAY]])
    const a = known(row('a', '2023-05-03T10:00', 4, 5, AWAY), ['label:org-category-city', 'label:org-category-nature'])
    expect((await nameOf(a)).title).toBe('Köln, Natur')
    setTowns(() => [])
  })

  test('ein Schlüssel ohne das Recht dazu sieht keine Namen', async () => {
    expect((await nameOf(known(row('a', '2023-05-03T10:00', 4), ['on:anna']), { sees: () => false })).title).toBe('3. Mai 2023')
  })

})

describe('Stapel nach etwas anderem als dem Datum', () => {
  const day = row('a', '2025-05-03T10:00', 4), week = row('b', '2025-05-10T10:00', 4)

  test('nach Art: je Art ein Stapel, darin nach Datum', () => {
    const items = make([...day, ...week, ...known(row('c', '2025-05-03T12:00', 2), [], { type: 'pdf' }), ...known(row('d', '2025-05-03T12:00', 1), [], { type: 'audio' })], { files: true, by: 'type' })
    expect(say(items)).toEqual(['f.type/type:image(8)', '> f.type/day:b0(4)', '> f.type/day:a0(4)', '> f.type/type:pdf(2)'].map((x) => x.replace('> f.type/type', 'f.type/type')))
    expect(scopeOf('f.type/type:pdf')).toEqual({ files: true, by: 'type' })
    expect(items.at(-1)).toBe('d0')
  })

  test('nach Labels: ein Foto mit zweien liegt in beiden, und jeder Stapel zeigt es', () => {
    const items = make([...known(day, ['label:x', 'label:y']), ...known(week, ['label:x'])], { by: 'labels' })
    expect(say(items)).toEqual(['p.labels/label:x(8)', '> p.labels/label:x/day:b0(4)', '> p.labels/label:x/day:a0(4)', 'p.labels/label:y(4)'])
    const list = [...week, ...day].map(({ id }) => ({ id })), shown = heap(list, items, new Map())
    expect(shown.list).toHaveLength(2)
    expect([...shown.heaps.values()].map((h) => h.list.length)).toEqual([8, 4])
    // the stack in the stack is found again there, also with an older photo in it
    expect(findPile(items, 'p.labels/label:x/day:a0')!.items).toHaveLength(4)
    expect(findPile(items, 'p.labels/label:x/day:a2')!.id).toBe('p.labels/label:x/day:a0')
    expect(findPile(items, 'p.labels/label:z/day:a0')).toBeUndefined()
  })

  test('nach Zusammenhang: gleich ist, was viel gemeinsam hat, egal von wann', () => {
    const garden = ['2023-05-03', '2024-06-03', '2025-07-03'].flatMap((d, i) => known(row(`g${i}-`, `${d}T10:00`, 2), ['on:anna', 'on:garten']))
    const band = ['2023-02-03', '2024-03-03', '2025-04-03'].flatMap((d, i) => known(row(`m${i}-`, `${d}T10:00`, 2, 5, AWAY), ['on:stadtchor']))
    const both = known(row('x', '2025-08-01T10:00', 1, 5, AWAY), ['on:stadtchor', 'on:anna', 'on:garten'])
    const rest = Array.from({ length: 20 }, (_, i) => known(row(`r${i}-`, `2022-0${1 + (i % 9)}-${10 + i}T10:00`, 1, 5, undefined), [])).flat().map((p) => ({ ...p, spot: undefined }))
    const items = make([...garden, ...band, ...both, ...rest], { by: 'match' }), piles = items.filter((x): x is Pile => typeof x !== 'string')
    expect(piles.map((p) => flat([p]).length)).toEqual([7, 7])
    expect(piles.every((p) => flat([p]).includes('x0'))).toBe(true)
  })

  test('in einem großen Stapel liegt wieder, was enger zusammengehört', () => {
    const party = known(row('p', '2025-06-01T18:00', 8), ['on:anna', 'on:feier', 'on:max']), anna = Array.from({ length: 20 }, (_, i) => known(row(`a${i}-`, `2024-0${1 + (i % 9)}-${10 + (i % 15)}T10:00`, 1), ['on:anna'])).flat()
    const rest = Array.from({ length: 60 }, (_, i) => row(`r${i}-`, `2022-0${1 + (i % 9)}-${10 + (i % 15)}T10:00`, 1)).flat().map((p) => ({ ...p, spot: undefined }))
    const items = make([...party, ...anna, ...rest], { by: 'match' }), [top] = items as Pile[]
    expect(flat([top])).toHaveLength(28)
    expect(top.items.some((x) => typeof x !== 'string' && flat([x]).length === 8)).toBe(true)
  })

  /** Three photos each at 60 spots of one town, one day each, and others in many places. */
  const town = Array.from({ length: 60 }, (_, i) => known(row(`t${String(i).padStart(2, '0')}-`, `${2022 + (i % 3)}-0${1 + (i % 9)}-${10 + (i % 15)}T10:00`, 3, 5, [AWAY[0] + (i % 8) * 0.012, AWAY[1] + Math.floor(i / 8) * 0.012]), i % 2 ? ['on:anna'] : [])).flat()
  const far = Array.from({ length: 400 }, (_, i) => row(`f${i}-`, `${2020 + (i % 5)}-0${1 + (i % 9)}-${10 + (i % 15)}T15:00`, 1, 5, [i % 100, 10 + (i % 40)])).flat()

  test('nach Zusammenhang erst grob: eine Stadt ist ein Stapel, das Feinere liegt darin', () => {
    const items = make([...town, ...far], { by: 'match' }), all = items.filter((x): x is Pile => typeof x !== 'string'), top = all.filter((p) => p.id.includes('match:'))
    const [city] = top
    expect(city.id).toContain('match:cell:')
    // the net over the world cuts it nowhere
    expect(flat([city]).filter((id) => id.startsWith('t'))).toHaveLength(180)
    expect(top.filter((p) => p !== city && flat([p]).some((id) => id.startsWith('t'))).map((p) => p.id)).toEqual([])
    expect(items.length).toBeLessThan(40)
    expect(city.items.filter((x) => typeof x !== 'string').length).toBeGreaterThan(1)
    expect(city.items.some((x) => typeof x !== 'string' && x.id.endsWith('match:on:anna'))).toBe(true)
  })

  test('was an einem Ort aus dem Adressbuch entstand, gehört zusammen', () => {
    const spot: [number, number] = [AWAY[0] + 0.5, AWAY[1]]
    const there = ['2023-05-03', '2024-06-03', '2025-07-03'].flatMap((d, i) => row(`g${i}-`, `${d}T10:00`, 2, 5, spot))
    const near = row('n', '2025-01-03T10:00', 12, 5, [spot[0] + 0.02, spot[1]])
    const items = pilesOf({ photos: [...there, ...near, ...far], series: [], events: [], guides: [], places: [['halle', spot]], by: 'match', better: (a, b) => (a < b ? -1 : 1) })
    const place = findPile(items, 'p.match/match:on:halle') ?? items.flatMap((x) => (typeof x === 'string' ? [] : x.items)).find((x): x is Pile => typeof x !== 'string' && x.id.endsWith('match:on:halle'))
    expect(place && flat([place]).sort()).toEqual(there.map((p) => p.id).sort())
  })

  test('Jahre und Monate gehen auf, solange Platz ist', () => {
    const days = Array.from({ length: 30 }, (_, i) => row(`d${String(i).padStart(2, '0')}-`, `${2023 + (i % 3)}-0${1 + (i % 9)}-${10 + (i % 15)}T10:00`, 3)).flat(), items = make(days), list = days.toReversed().map(({ id }) => ({ id }))
    expect(kinds(items).every((id) => /^(month|year):/.test(id) || id.startsWith('day:'))).toBe(true)
    expect(kinds(items).some((id) => id.startsWith('year:'))).toBe(true)
    expect([...heap(list, items, new Map()).heaps.values()].map((h) => h.pile.id.slice(0, 4))).toEqual(Array(30).fill('day:'))
    const more = [...days, ...Array.from({ length: 30 }, (_, i) => row(`e${i}-`, `${2023 + (i % 3)}-0${1 + (i % 9)}-${10 + (i % 15)}T20:00`, 3, 5, AWAY)).flat()], heaps = [...heap(more.toReversed().map(({ id }) => ({ id })), make(more), new Map()).heaps.values()]
    expect(heaps.length).toBeLessThanOrEqual(36)
  })

  test('viele Dateien nach Datum: Jahre und darin Monate, das neueste Jahr gleich nach Monaten', () => {
    const files = Array.from({ length: 60 }, (_, i) => known(row(`f${i}-`, `${2023 + (i % 3)}-0${1 + (i % 2)}-${10 + (i % 15)}T0${i % 9}:00`, 1), [], { type: 'pdf' })).flat()
    const items = make(files, { files: true })
    expect(kinds(items)).toEqual(['f.date/month:2025-02', 'f.date/month:2025-01', 'f.date/year:2024', 'f.date/year:2023'])
    expect(kinds((items[2] as Pile).items)).toEqual(['f.date/month:2024-02', 'f.date/month:2024-01'])
    expect(kinds(make(files.slice(0, 9), { files: true })).some((id) => id.includes('month:'))).toBe(false)
  })

  test('auch, was keine Datei ist: Termine bei ihren Fotos, was kein Datum hat nur nach anderem', () => {
    const people = ['anna', 'ben', 'cleo'].map((id): Taken => ({ id, at: at('2025-05-03T10:05'), day: false, dateless: true, type: 'person', tags: [`on:${id}`, 'label:chor'] }))
    const party: Taken = { id: 'feier', at: at('2025-05-03T09:00'), day: true, type: 'event', tags: ['on:feier'] }, buy: Taken = { id: 'kuchen', at: at('2025-05-01'), day: true, type: 'task' }
    // written down while it was, but about something else
    const fact: Taken = { id: 'fakt', at: at('2025-05-03T10:10'), day: true, type: 'fact' }
    const all = [...day, ...people, party, buy, fact], events = [span('feier', '2025-05-03T09:00', '2025-05-03T12:00', { ids: ['feier', 'kuchen'] })]
    const dated = make(all, { files: true, all: true, events })
    expect(say(dated)).toEqual(['e.date/event:feier(6)'])
    expect(flat([dated.find((x) => typeof x !== 'string')!]).sort()).toEqual(['a0', 'a1', 'a2', 'a3', 'feier', 'kuchen'])
    expect(dated.filter((x) => typeof x === 'string')).toEqual(expect.arrayContaining(['anna', 'ben', 'cleo', 'fakt']))
    const labels = make(all, { files: true, all: true, events, by: 'labels' }), chor = labels.find((x): x is Pile => typeof x !== 'string' && x.id === 'e.labels/label:chor')!
    expect([flat([chor]).length, chor.from, chor.to]).toEqual([3, 0, 0])
    expect(say(make(all, { files: true, all: true, events, by: 'type' }))[0]).toBe('e.type/type:person(3)')
    expect(scopeOf('e.type/type:person')).toEqual({ files: true, all: true, by: 'type' })
  })

  test('ein Termin in vielen Jahren schiebt die Fotos von heute nicht in ein altes Jahr', () => {
    const files = Array.from({ length: 30 }, (_, i) => row(`f${i}-`, `2025-0${1 + (i % 9)}-${10 + (i % 15)}T10:00`, 1)).flat(), far: Taken = { id: 'weit', at: at('2040-01-01'), day: true, type: 'event' }
    expect(kinds(make([...files, far], { files: true, all: true })).some((id) => id.includes('month:2025'))).toBe(true)
  })

  test('auch 100.000 Fotos mit je sechs Angaben in wenigen Sekunden', () => {
    const photos = Array.from({ length: 100_000 }, (_, i): Taken => ({ id: `p${i}`, at: at('2010-01-01') + i * 2_500_000, day: true, spot: i % 900 < 60 ? AWAY : HOME, tags: [`on:${i % 97}`, `on:${(i * 7) % 311}`, `on:t${Math.floor(i / 50)}`, `label:${i % 5}`, `label:l${i % 11}`, `by:${i % 3}`] }))
    for (const by of ['labels', 'match'] as const) {
      const start = performance.now()
      make(photos, { by })
      expect(performance.now() - start).toBeLessThan(6000)
    }
  }, 20_000)
})

test('der Server legt dazu, was ihm über das Adressbuch gesagt wird, aber nur, wenn alles gefragt ist', async () => {
  const { ask } = memoryLibrary()
  for (const n of ['0', '1']) await ask('POST', `/media/ph0tosa${n}`, JSON.stringify({ by: 'me', at: 1000, name: 'a.jpg', mime: 'image/jpeg', size: 4, hash: n.padEnd(64, '0'), w: 40, h: 30, links: [], props: { dates: [{ id: 'd', label: 'Aufgenommen', value: `2025-05-03T10:0${n}` }] } } satisfies MediaCreate))
  const q = { events: [span('feier', '2025-05-03T09:00', '2025-05-03T12:00', { ids: ['feier'] })], front: [], files: true, things: [{ id: 'feier', at: at('2025-05-03T09:00'), day: true, type: 'event' }, { id: 'ph0tosa1', at: 0, day: false, type: 'recipe' }] }
  const piles = async (more: object) => ((await (await ask('POST', '/media/find/piles', JSON.stringify({ ...q, ...more }))).json()) as Piles).items!
  expect(say(await piles({ all: true }))).toEqual(['e.date/event:feier(3)'])
  expect(say(await piles({ things: [], events: [span('feier', '2025-05-03T09:00', '2025-05-03T12:00')] }))).toEqual(['f.date/event:feier(2)'])
  // a file the page knows better is what it says
  expect((await piles({ all: true, by: 'type' })).every((x) => typeof x === 'string')).toBe(true)
})

test('der Server gibt sie, Rezepte erkennt er am Label', async () => {
  const { ask } = memoryLibrary()
  const add = async (id: string, props: MediaProps, more: Partial<MediaCreate> = {}) => ((await (await ask('POST', `/media/${id}`, JSON.stringify({ by: 'me', at: 1000, name: `${id}.jpg`, mime: 'image/jpeg', size: 4, hash: id.padEnd(64, '0'), w: 40, h: 30, links: [], props, ...more } satisfies MediaCreate))).json()) as { entry: Media }).entry
  const taken = (value: string): MediaProps => ({ dates: [{ id: 'd', label: 'Aufgenommen', value }] })
  for (const n of ['0', '1', '2', '3']) await add(`ph0tosa${n}`, taken(`2025-05-03T10:0${n}`))
  await add('ph0tosb0', taken('2025-09-03T10:00'))
  // only the year is known: that is no day
  for (const n of ['0', '1', '2']) await add(`ph0tosy${n}`, taken('1987'))
  await add('ph0tosd0', { title: 'Brot', written: true, labels: ['org-category-recipe'] }, { name: 'Brot.md', mime: 'text/markdown', text: 'So sieht es aus: @{ph0tosb0}\n\nQuelle: @{ph0tosa0}\n' })
  // a text like any other
  await add('ph0tosd1', { title: 'Zettel', written: true }, { name: 'Zettel.md', mime: 'text/markdown', text: '@{ph0tosa2} und @{ph0tosa3}' })
  const piles = async (q: object = {}) => (await (await ask('POST', '/media/find/piles', JSON.stringify({ events: [], front: [], ...q }))).json()) as Piles
  const first = await piles()
  expect(say(first.items!)).toEqual(['doc:ph0tosd0(2)', 'day:ph0tosa1(3)'])
  expect((first.items![0] as Pile).name).toBe('Brot')
  expect(await piles({ known: first.of })).toEqual({ of: first.of })
  expect(say((await piles({ events: [span('feier', '2025-05-03T09:00', '2025-05-03T12:00')] })).items!)).toContain('event:feier(3)')
  // a label of one's own for recipes
  expect(say((await piles({ labels: { all: [], media: [], file: [], guides: ['mine'] } })).items!).some((x) => x.startsWith('doc:'))).toBe(false)
  // all files: the recipe lies with its photos, a recording with its transcript, notes nowhere
  await add('ph0tosr0', taken('2025-06-01T10:00'), { name: 'Neue Aufnahme.m4a', mime: 'audio/mp4' })
  await add('ph0tosr1', { transcriptOf: 'ph0tosr0', written: true, labels: ['org-category-diary'] }, { name: 'Transkript.md', mime: 'text/markdown', text: 'Hallo' })
  await add('ph0tosn0', { sticky: true, written: true }, { name: 'Notiz.md', mime: 'text/markdown', text: 'Milch' })
  const all = (await piles({ files: true })).items!
  expect(flat([findPile(all, 'f.date/doc:ph0tosd0')!]).sort()).toEqual(['ph0tosa0', 'ph0tosb0', 'ph0tosd0'])
  expect(flat(all)).toEqual(expect.arrayContaining(['ph0tosr0', 'ph0tosr1', 'ph0tosd1']))
  expect(flat(all)).not.toContain('ph0tosn0')
  expect(say((await piles({ files: true, by: 'type' })).items!).filter((x) => !x.startsWith('>'))).toEqual(['f.type/type:image(8)', 'f.type/type:text(3)'])
  // a label that is not there any more makes no stack
  const labels = { all: ['org-category-recipe'], media: [], file: [] }
  for (const n of ['0', '1']) await add(`ph0tosl${n}`, { labels: ['org-category-recipe', 'gone'] })
  expect(say((await piles({ by: 'labels', labels })).items!)).toEqual(['p.labels/label:org-category-recipe(2)'])
  // who was merged is who they are now
  for (const [n, who] of [['0', 'alt'], ['1', 'neu'], ['2', 'neu']]) await add(`ph0tosm${n}`, taken(`2024-02-01T10:0${n}`), { links: [{ id: `l1nk00${n}`, thing: who }] })
  expect((findPile((await piles({ now: [['alt', 'neu']] })).items!, 'day:ph0tosm0')!).about).toContainEqual(['on:neu', 100])
})
