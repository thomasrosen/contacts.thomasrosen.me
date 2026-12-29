import type * as Y from 'yjs'
import { describe, expect, it } from 'vitest'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { ALL } from '@/api/permissions'
import { addProp, getThing, propsOf, setProp } from '@/model/ops'
import { chainOf, partAt, partSub, partTitle } from '@/model/placeLevels'
import { fullPart, insideOf, keepPlace, keptPlace, knownParts, liesInOf, partOfThing } from '@/model/placeParts'
import { lonelyPlaces, mergePlaces, placeTwins } from '@/model/placeTidy'
import { addOrgCategory, categoriesOf, createPlace, labelsFor, livePlaces, parseGeo, placeInfo, placeTitle, setAddressSpot, whereIs } from '@/model/places'
import { ME, newBook, person, thing } from './book'

const HOUSE = { street: 'Hauptstraße', houseNumber: '5a', postalCode: '50667', locality: 'Köln', region: 'Nordrhein-Westfalen', country: 'DE' }
const titles = (parts: object) => chainOf(parts).map(partTitle)

async function withAnna(parts: Record<string, string> = HOUSE) {
  const doc = await newBook()
  person(doc, 'Anna Becker')
  const adr = addProp(doc, ME, thing(doc, 'anna'), 'adr', { value: '', label: 'Zuhause', extra: parts })
  return { doc, adr }
}

describe('Jeder Bestandteil einer Adresse ist ein Ort', () => {
  it('vom Haus bis zum Land, jeder im nächsten', () => {
    expect(titles(HOUSE)).toEqual(['Hauptstraße 5a', 'Hauptstraße', '50667 Köln', 'Köln', 'Nordrhein-Westfalen', 'Deutschland'])
    expect(chainOf(HOUSE).map(partSub)).toEqual(['50667 Köln, Nordrhein-Westfalen, Deutschland', '50667 Köln, Nordrhein-Westfalen, Deutschland', 'Nordrhein-Westfalen, Deutschland', 'Nordrhein-Westfalen, Deutschland', 'Deutschland', ''])
  })
  it('nur was in der Adresse steht: kein geratenes Land, keine Straße ohne Stadt', () => {
    expect(titles({ locality: 'Köln' })).toEqual(['Köln'])
    expect(titles({ street: 'Hauptstraße', houseNumber: '5a' })).toEqual([])
    expect(titles({ ...HOUSE, sublocality: 'Altstadt-Nord', postalCode: '' })).toEqual(['Hauptstraße 5a', 'Hauptstraße', 'Altstadt-Nord', 'Köln', 'Nordrhein-Westfalen', 'Deutschland'])
    expect(titles({ street: 'Market St', houseNumber: '1', locality: 'San Francisco', country: 'US' })[0]).toBe('1 Market St')
  })
  it('ist in jeder Schreibweise derselbe Ort, mit anderem Namen ein anderer', () => {
    const key = (street: string) => partAt('street', { ...HOUSE, street })?.key
    expect(key('hauptstr.')).toBe(key('Hauptstraße'))
    expect(key('Hauptstrasse')).toBe(key('Hauptstraße'))
    expect(key('Haupt Straße')).not.toBe(key('Hauptstraße'))
    expect(partAt('postalCode', { postalCode: '50 667' })?.key).toBe(partAt('postalCode', { postalCode: '50667', country: 'DE' })?.key)
  })
})

describe('Was über einen Ort festgehalten ist', () => {
  it('gibt es ihn, solange eine Adresse darin liegt, und gespeichert wird nichts', async () => {
    const { doc, adr } = await withAnna()
    expect(knownParts(doc).size).toBe(6)
    expect(livePlaces(doc)).toEqual([])
    setProp(doc, ME, thing(doc, 'anna'), adr, 'locality', 'Bonn')
    expect([...knownParts(doc).values()].map((k) => partTitle(k.part))).toEqual(['Hauptstraße 5a', 'Hauptstraße', '50667 Bonn', 'Bonn', 'Nordrhein-Westfalen', 'Deutschland'])
  })
  it('weiß eine kurze Adresse, worin sie liegt, wenn es eine andere sagt', async () => {
    const { doc } = await withAnna()
    const town = fullPart(doc, 'locality', { locality: 'köln' })!
    expect(liesInOf(doc, town).map(partTitle)).toEqual(['Nordrhein-Westfalen', 'Deutschland'])
    expect(insideOf(doc, town).map((x) => x.title)).toEqual(['50667 Köln'])
    expect(insideOf(doc, fullPart(doc, 'postalCode', HOUSE)!).map((x) => [x.title, x.n])).toEqual([['Hauptstraße', 1]])
  })
  it('behält eine Straße ihre Kategorie und ihren Namen, wenn die Adresse sich ändert', async () => {
    const { doc, adr } = await withAnna()
    const street = fullPart(doc, 'street', HOUSE)!
    const id = keepPlace(doc, ME, street)
    expect(keepPlace(doc, ME, partAt('street', { ...HOUSE, street: 'hauptstr.' })!)).toBe(id)
    addOrgCategory(doc, ME, getThing(doc, id)!, 'org-category-sightseeing')
    expect(placeTitle(placeInfo(doc, id))).toBe('Hauptstraße')
    expect(partOfThing(doc, id)).toMatchObject({ facet: 'street', key: street.key })

    setProp(doc, ME, thing(doc, 'anna'), adr, 'street', 'Nebenweg')
    expect(placeTitle(placeInfo(doc, id))).toBe('Hauptstraße')
    expect(categoriesOf(doc, getThing(doc, id)).map((c) => c.label)).toEqual(['Sightseeing'])
    expect(keptPlace(doc, fullPart(doc, 'street', { ...HOUSE, street: 'Nebenweg' })!)).toBeUndefined()
    // it is still there, though no address lies in it any more
    expect(knownParts(doc).get(street.key)?.n).toBe(0)
  })
  it('liegt ein Ort mit Namen in dem Ort seiner Adresse', async () => {
    const { doc } = await withAnna()
    const id = createPlace(doc, ME, { name: 'Brunnen', parts: { street: 'Hauptstraße', locality: 'Köln', country: 'DE' } })
    expect(partOfThing(doc, id)).toBeUndefined()
    expect(insideOf(doc, fullPart(doc, 'street', HOUSE)!).map((x) => x.title)).toEqual(['Brunnen', 'Hauptstraße 5a'])
  })
  it('gibt es Kategorien für Orte, andere als für Organisationen', async () => {
    const doc = await newBook()
    expect(labelsFor(doc, 'place').map((c) => c.name)).toEqual(['Sightseeing', 'Parks / Regeneration', 'Station (Bus, Train, …)'])
    expect(labelsFor(doc, 'org').length).toBeGreaterThan(10)
  })
})

describe('Die Position einer Adresse', () => {
  it('gehört bei einem Haus dem Haus, also allen dort', async () => {
    const { doc, adr } = await withAnna()
    person(doc, 'Clara Becker')
    const other = addProp(doc, ME, thing(doc, 'clara'), 'adr', { value: '', extra: HOUSE })
    setAddressSpot(doc, ME, thing(doc, 'anna'), adr, '50.94000,6.95000')
    expect(livePlaces(doc)).toHaveLength(1)
    const at = (who: string, id: string) => whereIs(doc, propsOf(thing(doc, who)).find(([x]) => x === id)![1])
    expect(at('clara', other).geo).toEqual(parseGeo('50.94,6.95'))
    expect(at('anna', adr).own).toBeUndefined()
  })
  it('bleibt sonst an der Adresse und sagt nichts über die Stadt', async () => {
    const { doc, adr } = await withAnna({ locality: 'Köln', country: 'DE' })
    setAddressSpot(doc, ME, thing(doc, 'anna'), adr, '50.94000,6.95000')
    expect(livePlaces(doc)).toEqual([])
    expect(whereIs(doc, propsOf(thing(doc, 'anna')).find(([x]) => x === adr)![1])).toMatchObject({ geo: [6.95, 50.94], own: true })
    setAddressSpot(doc, ME, thing(doc, 'anna'), adr, '')
    expect(whereIs(doc, propsOf(thing(doc, 'anna')).find(([x]) => x === adr)![1]).geo).toBeUndefined()
  })
})

describe('Über die API', () => {
  const library = { all: () => [], dated: async () => [] } as unknown as Library
  type Any = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
  const run = (doc: Y.Doc, name: string, input: unknown) => runAction(ACTIONS, { doc, user: 'anna', library, may: (p) => ALL.includes(p) } as Context, name, input) as Promise<Any>
  const town = { locality: 'Köln', country: 'DE' }

  it('wird eine Stadt zum Ort mit Kategorie, einmal und nur mit Kategorien für Orte', async () => {
    const { doc } = await withAnna()
    const made = await run(doc, 'create_place', { level: 'locality', address: town, labels: ['org-category-sightseeing'] })
    expect(made).toMatchObject({ kind: 'place', name: 'Köln', level: 'locality', labels: [{ id: 'org-category-sightseeing', name: 'Sightseeing' }] })
    expect(made.liesIn.map((x: Any) => x.name)).toEqual(['Nordrhein-Westfalen', 'Deutschland'])
    expect(made.inside.map((x: Any) => [x.name, x.level, x.id])).toEqual([['50667 Köln', 'postalCode', undefined]])
    expect(made.here.map((x: Any) => x.id)).toEqual(['anna'])
    await expect(run(doc, 'create_place', { level: 'locality', address: town })).rejects.toThrow(made.id)
    await expect(run(doc, 'change_place', { id: made.id, labels: ['org-category-bars'] })).rejects.toThrow('for a place')
    await expect(run(doc, 'change_place', { id: made.id, name: 'Colonia' })).rejects.toThrow('keeps its name')
    // twice the same label stays one
    expect((await run(doc, 'change_place', { id: made.id, labels: ['org-category-sightseeing', 'org-category-parks'] })).labels).toHaveLength(2)
    expect((await run(doc, 'list', { kind: 'place', category: 'org-category-parks' })).items.map((x: Any) => x.name)).toEqual(['Köln'])
  })
  it('stehen zwei Schreibweisen in den Benachrichtigungen und werden nach der Vorschau eine', async () => {
    const { doc } = await withAnna()
    person(doc, 'Clara Becker')
    addProp(doc, ME, thing(doc, 'clara'), 'adr', { value: '', extra: { ...HOUSE, locality: 'Koeln' } })
    addProp(doc, ME, thing(doc, 'clara'), 'adr', { value: '', extra: town })
    const { items } = await run(doc, 'get_notifications', { about: 'place' })
    expect(items).toMatchObject([{ about: 'place', suggested: 'merge_places', places: [{ level: 'locality', name: 'Köln', addresses: 2 }, { name: 'Koeln', addresses: 1 }] }])
    const [into, from] = items[0].places.map((p: Any) => ({ level: p.level, address: p.address }))
    expect(ACTIONS.get('merge_places')!.preview!({ doc, user: 'anna', library, may: () => true } as Context, { from, into } as never)).toBe('Rewrites 1 addresses from "Koeln" to "Köln" and moves what is kept about the place')
    expect(await run(doc, 'merge_places', { from, into })).toMatchObject({ rewritten: 1, place: { name: 'Köln' } })
    expect((await run(doc, 'get_notifications', { about: 'place' })).items).toEqual([])
    await expect(run(doc, 'merge_places', { from, into })).rejects.toThrow('No address is written like "Koeln"')
  })
  it('bekommt eine Adresse einen Standort', async () => {
    const { doc } = await withAnna(town)
    const { added } = await run(doc, 'add_fields', { id: 'anna', fields: [{ key: 'adr', address: { street: 'Hauptstraße', ...town }, geo: '50.94000,6.95000' }] })
    expect(added[0].geo).toBe('50.94000,6.95000')
    expect((await run(doc, 'change_field', { id: 'anna', field: added[0].field, change: { geo: '' } })).geo).toBeUndefined()
    await expect(run(doc, 'add_fields', { id: 'anna', fields: [{ key: 'tel', value: '+49 30 23125001', geo: '50.94,6.95' }] })).rejects.toThrow('does not go with')
  })
})

describe('Aufräumen', () => {
  const add = (doc: Y.Doc, who: string, parts: Record<string, string>) => addProp(doc, ME, thing(doc, who), 'adr', { value: '', extra: parts })
  async function twice() {
    const { doc } = await withAnna()
    person(doc, 'Clara Becker')
    person(doc, 'Laura Neumann')
    add(doc, 'clara', { ...HOUSE, locality: 'Koeln' })
    add(doc, 'laura', { street: 'Hauptstraße', locality: 'Köln', country: 'DE' })
    return doc
  }
  const names = (doc: Y.Doc) => placeTwins(doc).map((t) => [partTitle(t.keep.part), partTitle(t.other.part)])

  it('fallen zwei Schreibweisen derselben Stadt auf, die häufigere bleibt', async () => {
    const doc = await twice()
    expect(names(doc)).toEqual([['Köln', 'Koeln']])
    // zwei Straßen, die es beide gibt, und dieselbe Straße in zwei Städten sind nichts Doppeltes
    add(doc, 'laura', { street: 'Burgstraße', locality: 'Köln', country: 'DE' })
    add(doc, 'laura', { street: 'Bergstraße', locality: 'Köln', country: 'DE' })
    add(doc, 'laura', { street: 'Hauptstraße', locality: 'Hamburg', country: 'DE' })
    expect(names(doc)).toEqual([['Köln', 'Koeln']])
    add(doc, 'laura', { street: 'Haupt-Straße', locality: 'Köln', country: 'DE' })
    add(doc, 'laura', { street: 'Lindenthaler Weg', locality: 'Köln', country: 'DE' })
    add(doc, 'laura', { street: 'Lindentaler Weg', locality: 'Köln', country: 'DE' })
    expect(names(doc)).toEqual([['Hauptstraße', 'Haupt-Straße'], ['Lindentaler Weg', 'Lindenthaler Weg'], ['Köln', 'Koeln']])
  })
  it('schreibt Zusammenführen die Adressen um und nimmt Kategorien mit', async () => {
    const doc = await twice(), [{ keep, other }] = placeTwins(doc)
    const old = keepPlace(doc, ME, other.part), stays = keepPlace(doc, ME, keep.part)
    addOrgCategory(doc, ME, getThing(doc, old)!, 'org-category-sightseeing')
    expect(mergePlaces(doc, ME, other.part, keep.part)).toBe(1)
    expect(placeTwins(doc)).toEqual([])
    expect(whereIs(doc, propsOf(thing(doc, 'clara'), 'adr')[0][1]).parts.locality).toBe('Köln')
    expect(livePlaces(doc).map((p) => [p.id, categoriesOf(doc, p.t).map((c) => c.label)])).toEqual([[stays, ['Sightseeing']]])
    expect(getThing(doc, old)!.get('mergedInto')).toBe(stays)
  })
  it('zieht, was festgehalten ist, mit um, wenn es über die andere Schreibweise noch nichts gibt', async () => {
    const doc = await twice(), [{ keep, other }] = placeTwins(doc)
    const old = keepPlace(doc, ME, other.part)
    expect(mergePlaces(doc, ME, other.part, keep.part)).toBe(1)
    expect(keptPlace(doc, keep.part)?.id).toBe(old)
    expect(placeTitle(placeInfo(doc, old))).toBe('Köln')
  })
  it('fällt ein Ort auf, in dem keine Adresse mehr liegt', async () => {
    const { doc, adr } = await withAnna()
    const street = keepPlace(doc, ME, fullPart(doc, 'street', HOUSE)!)
    expect(lonelyPlaces(doc)).toEqual([])
    setProp(doc, ME, thing(doc, 'anna'), adr, 'street', 'Nebenstraße')
    expect(lonelyPlaces(doc).map((p) => p.id)).toEqual([street])
  })
})
