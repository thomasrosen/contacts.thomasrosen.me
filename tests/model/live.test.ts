import { beforeEach, describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { createArea, setMember } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN, ownAreaId } from '@/model/areas/scope'
import { addressMatchIds } from '@/model/addressSearch'
import { modelOf } from '@/model/carddav'
import type { LngLat } from '@/model/geoData'
import { peoplePlaces } from '@/model/geoPeople'
import { lifeOf, lifeText } from '@/model/life'
import { latestLive, movedOn, saveLive } from '@/model/live'
import { addProp, addThingToArea, areasOf, areasOfEntry, currentPlace, getThing, propsOf } from '@/model/ops'
import { allPlaces, deletePersonLabel, labelChoices, personLabels, setPersonLabelType } from '@/model/places'
import { exportVCards } from '@/model/vcard'
import { whereabouts } from '@/model/whereabouts'
import { newBook, person, seenIn, thing } from './book'

/* Where a device was: a list on the own page, and nothing anywhere else (src/model/live.ts). */

const HERE: LngLat = [13.405, 52.52], NEAR: LngLat = [13.4055, 52.5205], AWAY: LngLat = [13.41, 52.53]
const at = (street: string, houseNumber: string) => ({ street, houseNumber, postalCode: '10115', locality: 'Berlin', country: 'DE' })
const live = (doc: Y.Doc, id: string) => propsOf(getThing(doc, id), 'adr').filter(([, p]) => p.get('label') === 'Live Location')

describe('Ein Live-Standort', () => {
  let doc: Y.Doc
  beforeEach(async () => {
    doc = await newBook()
    person(doc, 'Mira Sommer')
  })

  it('kommt nur dazu, wenn es mindestens eine Straße weiter ist', () => {
    expect(movedOn(undefined, HERE)).toBe(true)
    expect(movedOn(HERE, NEAR)).toBe(false)
    expect(movedOn(HERE, AWAY)).toBe(true)
    expect(saveLive(doc, 'mira', HERE, at('Musterstraße', '1'))).toBeTruthy()
    expect(saveLive(doc, 'mira', NEAR, at('Musterstraße', '5'))).toBeUndefined()
    // a long way off, but still the same address
    expect(saveLive(doc, 'mira', AWAY, at('Musterstraße', '1'))).toBeUndefined()
    expect(saveLive(doc, 'mira', AWAY, at('Beispielweg', '2'))).toBeTruthy()
    expect(live(doc, 'mira')).toHaveLength(2)
    expect(latestLive(thing(doc, 'mira'))?.get('street')).toBe('Beispielweg')
  })

  it('ist ohne Adresse nur die Stelle', () => {
    saveLive(doc, 'mira', HERE)
    const [[, p]] = live(doc, 'mira')
    expect([p.get('value'), p.get('geo'), p.get('locality')]).toEqual(['52.52000, 13.40500', '52.52000,13.40500', undefined])
    expect(lifeText(doc, lifeOf(doc, 'mira').groups[0].entries[0]).title).toBe('52.52000, 13.40500')
  })

  it('steht bei der Person nur gesammelt, der neueste oben', () => {
    saveLive(doc, 'mira', HERE, at('Musterstraße', '1'))
    live(doc, 'mira')[0][1].set('createdAt', Date.now() - 60_000)
    saveLive(doc, 'mira', AWAY, { ...at('Beispielweg', '2'), locality: 'Potsdam' })
    const life = lifeOf(doc, 'mira')
    expect([life.home, life.work, life.cv]).toEqual([undefined, [], []])
    expect(life.groups.map((g) => [g.label, g.towns])).toEqual([['Live Location', ['Potsdam', 'Berlin']]])
    expect(life.groups[0].entries.map((e) => lifeText(doc, e))).toMatchObject([{ title: 'Beispielweg 2', where: 'Potsdam' }, { title: 'Musterstraße 1', where: 'Berlin' }])
    expect(life.groups[0].entries[0].period).toMatch(/\d\d:\d\d/)
  })

  it('ist kein Wohnort, kein Ort und geht nicht nach draußen', () => {
    const before = thing(doc, 'mira').get('updatedAt'), places = allPlaces(doc).length
    saveLive(doc, 'mira', HERE, at('Musterstraße', '1'))
    expect(thing(doc, 'mira').get('updatedAt')).toBe(before)
    expect(currentPlace(thing(doc, 'mira'))).toBe('')
    expect(whereabouts(doc)('mira').title).toBe('')
    expect(allPlaces(doc)).toHaveLength(places)
    expect(addressMatchIds(doc, 'locality', { locality: 'Berlin', country: 'DE' })).toEqual([])
    expect(peoplePlaces(doc, ['mira']).places).toEqual([])
    const card = modelOf(doc, 'mira', thing(doc, 'mira'))
    expect([card.lists.adr, card.note]).toEqual([[], ''])
    expect(exportVCards(doc, ['mira'])).not.toContain('Muster')
  })

  it('behält seine Bezeichnung: Ohne sie wäre jeder ein Wohnort', () => {
    saveLive(doc, 'mira', HERE, at('Musterstraße', '1'))
    const label = personLabels(doc).find((l) => l.type === 'live')!
    deletePersonLabel(doc, 'mira', label)
    setPersonLabelType(doc, 'mira', label, 'home')
    expect(personLabels(doc).find((l) => l.type === 'live')?.uses).toHaveLength(1)
    expect(labelChoices(doc).map((l) => l.value)).not.toContain('Live Location')
  })
})

describe('Live-Standorte und Bereiche', () => {
  function shared() {
    const doc = new Y.Doc()
    createArea(doc, 'anna', {}, MAIN)
    const family = createArea(doc, 'anna', { name: 'Familie' }, 'fam'), choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
    setMember(doc, family, 'max', 'write')
    setMember(doc, choir, 'max', 'read')
    viewAs(doc, { user: 'anna' })
    intoArea(doc, family, () => person(doc, 'Anna Becker', 'anna'))
    return { doc, family, choir, own: ownAreaId('anna')! }
  }

  it('stehen nur im eigenen Bereich, auch wenn die Person in einem geteilten ist', () => {
    const { doc, family, own } = shared()
    const id = saveLive(doc, 'anna', HERE, at('Musterstraße', '1'))!
    expect(areasOfEntry(getThing(doc, 'anna'), id)).toEqual([own])
    expect(live(seenIn(doc, [family], 'max'), 'anna')).toEqual([])
  })

  it('gehen nicht mit, wenn die Person in einen Bereich kommt, und ziehen Neues nicht zu sich', () => {
    const { doc, family, choir, own } = shared()
    const id = saveLive(doc, 'anna', HERE, at('Musterstraße', '1'))!
    addThingToArea(doc, 'anna', thing(doc, 'anna'), choir)
    expect(areasOfEntry(getThing(doc, 'anna'), id)).toEqual([own])
    expect(areasOf(getThing(doc, 'anna')).sort()).toEqual([choir, family, own].sort())
    const phone = addProp(doc, 'anna', thing(doc, 'anna'), 'tel', { value: '030 1234567' })
    expect(areasOfEntry(getThing(doc, 'anna'), phone).sort()).toEqual([choir, family].sort())
  })
})
