import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import { keepConflictLosers } from '@/model/conflicts'
import {
  addLink, addPhoto, addProp, connectAll, currentPhoto, deletedPropsOf, displayName, getThing, historyOf, isDeleted, linkEnded, linksBetween, linksOf, liveLinks, liveThings,
  mergeThings, propsOf, propValue, removeProp, restoreThing, setCore, setDetail, setProp, setVal, softDeleteThing, val, whoName,
} from '@/model/ops'
import { getRoots, KIND } from '@/model/schema'
import { content, membership, ME, newBook, org, person, thing, twoDevices } from './book'

const names = (doc: Y.Doc) => liveThings(doc, KIND.person).map(([, t]) => displayName(t)).sort()

describe('Kontakte ändern', () => {
  it('nimmt als Namen Vor- und Nachname, sonst Spitzname, sonst E-Mail', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    expect(displayName(thing(doc, 'anna'))).toBe('Anna Becker')
    setVal(doc, ME, thing(doc, 'anna'), 'familyName', 'Wolf')
    expect(displayName(thing(doc, 'anna'))).toBe('Anna Wolf')

    const nameless = person(doc, '', 'nameless')
    addProp(doc, ME, thing(doc, nameless), 'nickname', { value: 'Bärchen' })
    expect(displayName(thing(doc, nameless))).toBe('Bärchen')
  })

  it('löscht nur weich und stellt mit allem wieder her', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    person(doc, 'Ben Krüger')
    addLink(doc, ME, 'anna', 'ben', 'knows')
    softDeleteThing(doc, ME, 'anna')
    expect(names(doc)).toEqual(['Ben Krüger'])
    expect(linksOf(doc, 'ben')).toHaveLength(0)
    softDeleteThing(doc, ME, 'anna', false)
    expect(names(doc)).toEqual(['Anna Becker', 'Ben Krüger'])
    expect(linksOf(doc, 'ben')).toHaveLength(1)
  })

  it('behält gelöschte Angaben und frühere Werte im Verlauf', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    const t = thing(doc, 'anna')
    const mail = addProp(doc, ME, t, 'email', { value: 'anna@example.org' })
    setProp(doc, 'ben', t, mail, 'value', 'neu@example.org')
    expect(historyOf(propsOf(t, 'email')[0][1]).map((h) => [h.value, h.by])).toEqual([['anna@example.org', ME]])
    removeProp(doc, ME, t, mail)
    expect(propsOf(t, 'email')).toHaveLength(0)
    expect(deletedPropsOf(t, 'email').map(([, p]) => propValue(p))).toEqual(['neu@example.org'])
  })

  it('bringt einen Kontakt auf den Stand eines Backups zurück', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    addPhoto(doc, ME, thing(doc, 'anna'), 'bild-1')
    const { a: backup } = twoDevices(doc)
    setVal(doc, ME, thing(doc, 'anna'), 'givenName', 'Falsch')
    addPhoto(doc, ME, thing(doc, 'anna'), 'bild-2')
    softDeleteThing(doc, ME, 'anna')
    restoreThing(doc, ME, 'anna', thing(backup, 'anna'))
    expect(isDeleted(thing(doc, 'anna'))).toBe(false)
    expect(displayName(thing(doc, 'anna'))).toBe('Anna Becker')
    expect(currentPhoto(thing(doc, 'anna'))).toBe('bild-1')
  })
})

describe('Verbindungen', () => {
  it('stehen auf beiden Seiten und verschwinden mit einem der beiden', async () => {
    const doc = await newBook()
    for (const p of ['Anna', 'Ben', 'Clara']) person(doc, p)
    connectAll(doc, ME, ['anna', 'ben', 'clara'], 'knows')
    expect(liveLinks(doc)).toHaveLength(3)
    expect(linksBetween(doc, 'ben', 'anna')).toHaveLength(1)
    softDeleteThing(doc, ME, 'clara')
    expect(liveLinks(doc)).toHaveLength(1)
  })

  it('gelten als vorbei, sobald ihr Ende erreicht ist', async () => {
    const doc = await newBook()
    person(doc, 'Anna')
    org(doc, 'Verein')
    const l = () => linksOf(doc, 'anna')[0]
    membership(doc, 'anna', 'verein', { start: '2020' })
    expect(linkEnded(l())).toBe(false)
    setDetail(doc, ME, l().t, 'end', '2021-03')
    expect(linkEnded(l())).toBe(true)
    setDetail(doc, ME, l().t, 'end', '2999')
    expect(linkEnded(l())).toBe(false)
  })
})

describe('Zusammenführen', () => {
  it('verliert keine Angabe, kein Foto und keine Verbindung', async () => {
    vi.useFakeTimers({ now: new Date('2026-01-01T12:00') })
    const doc = await newBook()
    person(doc, 'Anna Becker')
    vi.setSystemTime(new Date('2026-01-02T12:00'))
    person(doc, 'Anna Becker', 'anna2')
    vi.useRealTimers()
    person(doc, 'Ben')
    org(doc, 'Verein')
    addProp(doc, ME, thing(doc, 'anna'), 'tel', { value: '0151 1', label: 'Mobil' })
    addProp(doc, ME, thing(doc, 'anna2'), 'tel', { value: '0151 1', label: 'Mobil' })
    addProp(doc, ME, thing(doc, 'anna2'), 'email', { value: 'anna@example.org', comment: 'nur abends' })
    addPhoto(doc, ME, thing(doc, 'anna2'), 'bild')
    setCore(doc, 'anna2', true)
    addLink(doc, ME, 'anna', 'ben', 'knows')
    addLink(doc, ME, 'ben', 'anna2', 'knows')
    membership(doc, 'anna2', 'verein', { role: 'Kasse', start: '2020' })

    expect(mergeThings(doc, 'ben', ['anna2', 'anna'])).toBe('anna') // the older one stays
    const t = thing(doc, 'anna')
    expect(propsOf(t, 'tel')).toHaveLength(1)
    expect(propsOf(t, 'email')[0][1].get('comment')).toBe('nur abends')
    expect(currentPhoto(t)).toBe('bild')
    expect(getRoots(doc).core.has('anna')).toBe(true)
    expect(linksBetween(doc, 'anna', 'ben')).toHaveLength(1) // the same one twice is one
    expect(linksBetween(doc, 'anna', 'verein').map((l) => [l.from, l.dir, val(l.t, 'role')])).toEqual([['anna', 'ab', 'Kasse']])
    expect(isDeleted(getThing(doc, 'anna2'))).toBe(true)
  })

  it('rechnet Änderungen der zusammengeführten Person der gebliebenen zu', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    person(doc, 'Anna B', 'anna2')
    const target = mergeThings(doc, ME, ['anna', 'anna2'])
    const gone = target === 'anna' ? 'anna2' : 'anna'
    expect(whoName(doc, gone)).toBe(displayName(thing(doc, target)))
  })
})

describe('Zwei Geräte gleichzeitig', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('haben nach dem Abgleich denselben Stand mit allen Änderungen', async () => {
    const start = await newBook()
    person(start, 'Anna Becker')
    const { a, b, exchange } = twoDevices(start)
    person(a, 'Ben')
    person(b, 'Clara')
    addProp(a, 'ben', thing(a, 'anna'), 'tel', { value: '1' })
    addProp(b, 'clara', thing(b, 'anna'), 'tel', { value: '2' })
    exchange()
    expect(content(a)).toEqual(content(b))
    expect(names(a)).toEqual(['Anna Becker', 'Ben', 'Clara'])
    expect(propsOf(thing(b, 'anna'), 'tel').map(([, p]) => propValue(p)).sort()).toEqual(['1', '2'])
  })

  it('heben beim selben Feld den überschriebenen Wert im Verlauf auf', async () => {
    const start = await newBook()
    person(start, 'Anna Becker')
    const { a, b, exchange } = twoDevices(start)
    const stop = [keepConflictLosers(a, () => 10), keepConflictLosers(b, () => 20)]
    setVal(a, 'ben', thing(a, 'anna'), 'givenName', 'Anne')
    setVal(b, 'clara', thing(b, 'anna'), 'givenName', 'Hanna')
    exchange()
    vi.runAllTimers()
    exchange()
    const stays = val(thing(a, 'anna'), 'givenName')
    expect(val(thing(b, 'anna'), 'givenName')).toBe(stays)
    const lost = historyOf(propsOf(thing(a, 'anna'), 'givenName')[0][1]).filter((h) => h.conflict)
    expect(lost.map((h) => h.value)).toEqual([stays === 'Anne' ? 'Hanna' : 'Anne'])
    stop.forEach((f) => f())
  })

  it('schreiben gemeinsam an einer Notiz', async () => {
    const start = await newBook()
    person(start, 'Anna')
    addProp(start, ME, thing(start, 'anna'), 'note', { value: 'mag Kaffee', text: true })
    const { a, b, exchange } = twoDevices(start)
    const text = (doc: Y.Doc) => propsOf(thing(doc, 'anna'), 'note')[0][1].get('value') as Y.Text
    text(a).insert(0, 'Anna ')
    text(b).insert(text(b).length, ' und Tee')
    exchange()
    expect(text(a).toString()).toBe('Anna mag Kaffee und Tee')
    expect(text(b).toString()).toBe('Anna mag Kaffee und Tee')
  })
})

it('hält den Index aktuell: nach jeder Änderung dasselbe wie frisch gelesen', async () => {
  const doc = await newBook()
  const ids = Array.from({ length: 12 }, (_, i) => person(doc, `Person ${i}`, `p${i}`))
  let seed = 7
  const random = (n: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n
  for (let step = 0; step < 150; step++) {
    const [x, y] = [ids[random(12)], ids[random(12)]]
    const links = liveLinks(doc)
    if (step % 5 === 0) softDeleteThing(doc, ME, x, random(2) === 0)
    else if (step % 7 === 0 && links.length) setVal(doc, ME, links[random(links.length)].t, 'to', y)
    else if (step % 3 === 0) setVal(doc, ME, thing(doc, x), 'givenName', `Neu ${step}`)
    else if (x !== y) addLink(doc, ME, x, y, 'knows')
    const { a: fresh } = twoDevices(doc)
    expect(liveLinks(doc).map((l) => l.id).sort()).toEqual(liveLinks(fresh).map((l) => l.id).sort())
    expect(names(doc)).toEqual(names(fresh))
    for (const id of ids) expect(linksOf(doc, id).length).toBe(linksOf(fresh, id).length)
  }
})
