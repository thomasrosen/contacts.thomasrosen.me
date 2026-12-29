import { describe, expect, it, vi } from 'vitest'
import { COUNTRY_CODES } from '@/model/addressFormatData'
import { builtIn } from '@/model/countries'
import { saveGeo } from '@/model/geoCache'
import { distance, missingEntry, targetOf, type LngLat } from '@/model/geoData'
import { peoplePlaces, placeOf, placeSpot } from '@/model/geoPeople'
import { addAddress } from '@/model/places'
import { ME, newBook, person } from './book'

// nothing is sent, the page only keeps it
vi.mock('@/browser/page', async (original) => ({ ...(await original<object>()), ask: async () => new Response() }))

const near = (a: LngLat | undefined, b: LngLat, km = 15) => expect(distance(a!, b) / 1000).toBeLessThan(km)
const where = (parts: Parameters<typeof placeOf>[0]) => placeOf(parts)?.entry

describe('Länder und große Städte ohne Internet', () => {
  it('kennt jedes Land', () => {
    // two islands that belong to Saint Helena
    expect(COUNTRY_CODES.filter((c) => !builtIn(`country:${c.toLowerCase()}`))).toEqual(['AC', 'TA'])
    for (const c of COUNTRY_CODES) {
      const e = builtIn(`country:${c.toLowerCase()}`)
      if (e) expect(e.bbox[0] <= e.bbox[2] && e.bbox[1] <= e.bbox[3], c).toBe(true)
    }
  })
  it('findet Städte, wie man sie auch schreibt', () => {
    for (const locality of ['Köln', 'cologne', 'KOLN']) near(where({ locality, country: 'DE' })?.center, [6.96, 50.94])
    for (const locality of ['Frankfurt', 'Frankfurt am Main', 'Frankfurt a.M.']) near(where({ locality, country: 'DE' })?.center, [8.68, 50.11])
    for (const locality of ['Rom', 'Roma', 'Rome']) near(where({ locality, country: 'IT' })?.center, [12.49, 41.9])
    for (const locality of ['Łódź', 'Lodz']) near(where({ locality, country: 'PL' })?.center, [19.46, 51.76])
    // without a country it is a German one, like everywhere
    near(where({ locality: 'Berlin' })?.center, [13.4, 52.52])
  })
  it('nimmt sonst das Land, aber rät keins', () => {
    expect(placeOf({ street: 'Rue du Port', locality: 'Kleinkleckersdorf', country: 'FR' })).toMatchObject({ rough: true, target: { key: 'country:fr' } })
    // Paris in Texas is not the one in France
    expect(where({ locality: 'Paris', country: 'US' })?.kind).toBe('country')
    expect(placeOf({ locality: 'Kleinkleckersdorf' })).toBeNull()
  })
  it('gibt allem den Vorrang, was genauer bekannt ist, und sucht weiter danach', async () => {
    const parts = { street: 'Hauptstraße', houseNumber: '5', locality: 'Bonn', country: 'DE' }
    const house = targetOf('streetAddress', parts)!, town = targetOf('locality', parts)!
    const doc = await newBook(), id = person(doc, 'Mia')
    addAddress(doc, ME, id, parts)
    expect(placeSpot({ parts })).toMatchObject({ kind: 'city', rough: true, target: { key: house.key } })
    expect(peoplePlaces(doc, [id])).toMatchObject({ places: [{ key: town.key, name: 'Bonn', ids: [id] }], unplaced: 1 })

    // OpenStreetMap does not know the town: nothing left to look up, but still on the map
    await saveGeo(missingEntry(town))
    expect(peoplePlaces(doc, [id])).toMatchObject({ places: [{ key: town.key }], unplaced: 0 })

    await saveGeo({ ...missingEntry(house), missing: undefined, center: [7.1, 50.7] })
    expect(placeOf(parts)).toEqual({ target: house, entry: expect.objectContaining({ center: [7.1, 50.7] }) })
    expect(peoplePlaces(doc, [id])).toMatchObject({ places: [{ key: house.key }], unplaced: 0 })
  })
})
