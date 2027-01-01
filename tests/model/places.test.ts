import { describe, expect, it } from 'vitest'
import { addressText, countryCodeOf, matchesFacet, splitStreet } from '@/model/address'
import { addressQuery, MAP_SERVICES, pickQuery } from '@/model/mapLinks'
import { addProp, displayName, kindOf, liveThings, propsOf, val } from '@/model/ops'
import { entryPick } from '@/model/picks'
import { distance, sameName } from '@/model/placeFind'
import { coordinates, googleCid, mapLinkIn, readLink } from '@/model/placeLinks'
import { categoriesOf, createPlace, linkedPlace, livePlaces, orgCategories, parseGeo, placesAt, settlePlace } from '@/model/places'
import { addShared, importPlaces, parseCsv, readList } from '@/model/placesImport'
import { KIND } from '@/model/schema'
import { ME, newBook, person, thing } from './book'

const HOUSE = { street: 'Hauptstraße', houseNumber: '5a', postalCode: '50667', locality: 'Köln', country: 'DE' }

describe('Adressen', () => {
  it('stehen so da, wie man sie im Land schreibt', () => {
    expect(addressText('', HOUSE)).toBe('Hauptstraße 5a, 50667 Köln, Deutschland')
    expect(addressText('', { street: 'Market St', houseNumber: '1', locality: 'San Francisco', region: 'CA', postalCode: '94105', country: 'US' })).toMatch(/^1 Market St, San Francisco, CA 94105/)
  })
  it.each([
    ['Hauptstraße 12a', undefined, 'Hauptstraße', '12a'],
    ['Straße des 17. Juni 135', undefined, 'Straße des 17. Juni', '135'],
    ['10 Downing Street', 'GB', 'Downing Street', '10'],
    ['Am Markt', undefined, 'Am Markt', ''],
  ])('trennt „%s“ in Straße und Nummer', (text, country, street, houseNumber) => expect(splitStreet(text, country)).toEqual({ street, houseNumber }))
  it('erkennt dieselbe Straße in jeder Schreibweise', () => {
    expect(matchesFacet('street', HOUSE, { street: 'hauptstr.', locality: 'Köln' })).toBe(true)
    expect(matchesFacet('street', HOUSE, { street: 'Hauptstraße', locality: 'Bonn' })).toBe(false)
    expect(['Deutschland', 'germany', 'DE', 'Entenhausen'].map(countryCodeOf)).toEqual(['DE', 'DE', 'DE', ''])
  })
  it('sucht in den Kartendiensten mit Hausnummer nur nach der Anschrift', () => {
    expect(addressQuery('Bei Oma', { ...HOUSE, extended: '3. Stock' })?.text).toBe('Hauptstraße 5a, 50667 Köln, Deutschland')
    expect(addressQuery('Mauerpark', { locality: 'Berlin' })?.text).toBe('Mauerpark, Berlin')
    expect(addressQuery('', {})).toBe(null)
    for (const s of MAP_SERVICES) expect(new URL(s.href({ text: 'Straße & Platz' })).href).toContain('Stra%C3%9Fe%20%26%20Platz')
  })
  it('findet, was im Menü eines Orts oder einer Adresse in anderen Karten gesucht wird', async () => {
    const doc = await newBook(), anna = person(doc, 'Anna')
    const text = (id: string, key: string) => pickQuery(doc, entryPick(id, propsOf(thing(doc, id), key)[0][0]))?.text
    addProp(doc, ME, thing(doc, anna), 'adr', { label: 'Lived', value: '', extra: HOUSE })
    addProp(doc, ME, thing(doc, anna), 'tel', { value: '030 123456' })
    expect(text(anna, 'adr')).toBe('Hauptstraße 5a, 50667 Köln, Deutschland')
    expect(text(anna, 'tel')).toBeUndefined()
    expect(pickQuery(doc, anna)).toBe(null)
    const meadow = createPlace(doc, ME, { name: 'Uferwiese', geo: [7.1, 50.7] })
    expect(pickQuery(doc, meadow)).toMatchObject({ spot: { lat: 50.7, lon: 7.1 } })
  })
})

describe('Links aus Karten-Apps', () => {
  it('findet den Link im geteilten Text und liest Name und Stelle', () => {
    const link = mapLinkIn('Café Mokka\nhttps://www.google.com/maps/place/Caf%C3%A9+Mokka/@50.7,7.1,17z/data=!4m6!3m5!1s0x47bee19f7ccbda49:0x86dbf8c6685c9617!8m2!3d50.73743!4d7.0982')!
    expect(readLink(link)).toMatchObject({ name: 'Café Mokka', geo: [7.0982, 50.73743], url: `https://maps.google.com/?cid=${BigInt('0x86dbf8c6685c9617')}` })
    expect(googleCid('https://maps.google.com/?cid=123')).toBe('123')
  })
  it('liest Apple Karten und reine Koordinaten', () => {
    expect(readLink(new URL('https://maps.apple.com/place?place-id=I1&name=Café Mokka&coordinate=50.7,7.1&address=Kornmarkt 5'))).toMatchObject({ name: 'Café Mokka', geo: [7.1, 50.7], address: 'Kornmarkt 5' })
    expect(coordinates('50.7, 7.1')).toEqual([7.1, 50.7])
    expect(coordinates('95, 7.1')).toBeUndefined()
    expect(parseGeo('geo:50.73743,7.09820')).toEqual([7.0982, 50.73743])
  })
  it('folgt keinem Link, der nur so aussieht', () => {
    expect(mapLinkIn('https://google.com.example.org/maps/place/x')).toBe(null)
    expect(mapLinkIn('https://example.org/?u=maps.app.goo.gl')).toBe(null)
  })
  it('vergleicht Namen und Entfernungen', () => {
    expect(sameName('Café Mokka', 'cafe mokka')).toBe(true)
    expect(sameName('Café Mokka', 'Bäckerei')).toBe(false)
    expect(distance([7, 50], [7, 51]) / 1000).toBeCloseTo(111, 0)
  })
})

describe('Orte aus Google Maps', () => {
  const list = () => readList('Takeout/Gespeichert/Cafés(1).csv', '\uFEFFTitel,Notiz,URL,Tags,Kommentar\n"Mokka, das Café","mit ""Terrasse""",https://www.google.com/maps/place/Mokka/data=!4m2!3m1!1s0x0:0x7b,,gut\nAbgelegte Markierung,,"https://www.google.com/maps/search/50.7,7.1",,\n\n')!

  it('liest CSV mit Anführungszeichen, Kommas und Zeilenumbrüchen', () => {
    expect(parseCsv('a,"b, ""c""\nd"\r\n1,2')).toEqual([['a', 'b, "c"\nd'], ['1', '2']])
  })
  it('liest eine Liste', () => {
    const { name, rows } = list()
    expect(name).toBe('Cafés')
    expect(rows).toMatchObject([
      { key: 'cid:123', name: 'Mokka, das Café', note: 'mit "Terrasse"\ngut' },
      { name: '', geo: [7.1, 50.7] },
    ])
  })
  it('legt beim zweiten Import nichts doppelt an', async () => {
    const doc = await newBook()
    person(doc, 'Ich', ME)
    const target = { to: 'category' as const, id: orgCategories(doc)[0].id }
    const run = () => importPlaces(doc, ME, [{ list: list(), target }, { list: list(), target: { to: 'person', label: 'Visited' } }], true, async () => true)
    expect(await run()).toMatchObject({ created: 2, updated: 0, complete: true })
    const [[, mokka]] = liveThings(doc, KIND.org)
    expect(displayName(mokka)).toBe('Mokka, das Café')
    expect(categoriesOf(doc, mokka).map((c) => c.id)).toEqual([target.id])
    expect(propsOf(thing(doc, ME), 'adr')).toHaveLength(2)
    expect(await run()).toMatchObject({ created: 0, updated: 0 })
    expect(liveThings(doc, KIND.org)).toHaveLength(1)
  })
  it('hört auf, sobald nichts mehr beim Server ankommt', async () => {
    const doc = await newBook()
    const rows = Array.from({ length: 450 }, (_, i) => ({ key: `k${i}`, name: `Ort ${i}`, note: '' }))
    const done = await importPlaces(doc, ME, [{ list: { name: 'x', rows }, target: { to: 'none' } }], false, async () => false)
    expect(done).toMatchObject({ created: 200, complete: false })
  })
})

describe('Orte', () => {
  it('ein Haus ist ein Ort: Gefundenes zieht dorthin um', async () => {
    const doc = await newBook()
    const house = createPlace(doc, ME, { parts: HOUSE })
    const shared = addShared(doc, ME, { name: 'Mokka', near: [6.9, 50.9], url: 'https://maps.google.com/?cid=5' })
    expect(kindOf(thing(doc, shared))).toBe(KIND.org)
    const adr = propsOf(thing(doc, shared), 'adr')[0][1]
    const rough = linkedPlace(doc, adr)!
    expect(rough.rough).toBe(true)
    settlePlace(doc, ME, rough.id, { geo: [6.95, 50.94], parts: { ...HOUSE, street: 'Hauptstr.' } })
    expect(linkedPlace(doc, adr)).toMatchObject({ id: house, geo: [6.95, 50.94] })
    expect(livePlaces(doc)).toHaveLength(1)
    expect(placesAt(doc, HOUSE).map((p) => p.id)).toEqual([house])
  })
  it('derselbe Link noch einmal findet, was schon da ist', async () => {
    const doc = await newBook()
    const link = { name: 'Mokka', geo: [6.9, 50.9] as [number, number], url: 'https://maps.google.com/?cid=5' }
    const id = addShared(doc, ME, link)
    expect(addShared(doc, ME, link)).toBe(id)
    addProp(doc, ME, thing(doc, id), 'note', { value: 'x' })
    expect(val(thing(doc, id), 'name')).toBe('Mokka')
  })
})
