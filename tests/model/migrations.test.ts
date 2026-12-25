import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { MIGRATIONS, runMigrations } from '@/model/migrations'
import { addLink, categoryOf, createCategory, createThing, dateVal, displayName, getThing, historyOf, isDeleted, linksOf, liveCategories, liveThings, propsOf, propValue, setVal, softDeleteThing, val, whoName } from '@/model/ops'
import { getRoots, KIND, SCHEMA_VERSION } from '@/model/schema'
import { content, ME, newBook, org, person, thing } from './book'

const map = (values: Record<string, unknown>) => {
  const m = new Y.Map<unknown>()
  for (const [k, v] of Object.entries(values)) m.set(k, v)
  return m
}

/** An address book as the app stored it before 2026-12-12: people, connections and categories apart. */
function oldBook() {
  const doc = new Y.Doc()
  doc.transact(() => {
    const persons = doc.getMap('persons'), stamp = { createdAt: 1, createdBy: 'Thomas', updatedAt: 2, updatedBy: 'Thomas' }
    const entry = (field: string, value: string, order: number, more = {}) => map({ field, value, order, ...more })
    persons.set(
      'p1',
      map({
        ...stamp,
        entries: map({
          a: entry('familyName', 'Becker', 1),
          b: entry('givenName', 'Anna', 0),
          c: entry('tel', '0151 1', 2, { type: 'cell', comment: 'abends' }),
          d: entry('bday', '1990-10-04', 3),
          e: entry('org', 'Bäckerei', 4),
          f: entry('title', 'Chefin', 5),
        }),
        notes: map({ n: map({ text: new Y.Text('mag Kaffee') }) }),
        photos: map({ f1: map({ addedAt: 1, addedBy: 'Thomas' }) }),
        photo: 'f1',
      }),
    )
    persons.set('p2', map({ ...stamp, entries: map({ a: entry('givenName', 'Ben', 0) }) }))
    persons.set('p3', map({ ...stamp, deletedAt: 5, entries: map({ a: entry('givenName', 'Weg', 0) }) }))
    doc.getMap('categories').set('eigene', map({ ...stamp, label: 'spielt mit', color: '#123456' }))
    doc.getMap('connections').set('c1', map({ ...stamp, a: 'p1', b: 'p2', relations: map({ r1: map({ category: 'eigene', dir: 'both', start: '2010', note: new Y.Text('Schach') }) }) }))
  })
  return doc
}

describe('Umstellung alter Daten', () => {
  it('übernimmt ein ganz altes Adressbuch ohne Verlust', async () => {
    const doc = oldBook()
    await runMigrations(doc)
    const t = thing(doc, 'p1')
    expect(displayName(t)).toBe('Anna Becker')
    const tel = propsOf(t, 'tel')[0][1]
    expect([propValue(tel), tel.get('label'), tel.get('comment')]).toEqual(['0151 1', 'Mobil', 'abends'])
    expect(propsOf(t, 'date').map(([, p]) => [p.get('label'), propValue(p)])).toEqual([['Geburtstag', '1990-10-04']])
    expect(val(t, 'note')).toBe('mag Kaffee')
    expect(t.get('photo')).toBe('f1')
    expect(isDeleted(thing(doc, 'p3'))).toBe(true)

    // the company became an organisation with a role
    const job = linksOf(doc, 'p1').find((l) => displayName(getThing(doc, l.to)) === 'Bäckerei')!
    expect(val(job.t, 'role')).toBe('Chefin')
    const game = linksOf(doc, 'p2')[0]
    expect(categoryOf(doc, game.category).label).toBe('spielt mit')
    expect(val(game.t, 'note')).toContain('Schach')
    expect(val(game.t, 'note')).toContain('2010')
    // who changed something is a person now
    expect(whoName(doc, 'Thomas')).toBe('Thomas')
  })

  it('macht aus eigenen Feldern für Beginn und Ende Daten wie alle anderen, mit ihrem Verlauf', async () => {
    const doc = await newBook()
    person(doc, 'Anna')
    org(doc, 'Verein')
    const id = addLink(doc, ME, 'anna', 'verein', 'member-of', 'ab')
    setVal(doc, 'ben', thing(doc, id), 'start', '2019')
    setVal(doc, ME, thing(doc, id), 'start', '2020-05')
    propsOf(thing(doc, id), 'start')[0][1].set('approx', '+3m')
    expect(await runMigrations(doc)).toContain('uniform-dates')
    expect(dateVal(thing(doc, id), 'start')).toBe('2020-05')
    const p = propsOf(thing(doc, id), 'date')[0][1]
    expect(p.get('approx')).toBe('+3m')
    expect(historyOf(p).map((h) => h.value)).toEqual(['2019'])
  })

  it('macht aus „leitet“ eine Mitgliedschaft mit Rolle', async () => {
    const doc = await newBook()
    person(doc, 'Anna')
    org(doc, 'Verein')
    const leads = createCategory(doc, ME, { label: 'leitet', directed: true, fromKinds: ['person'], toKinds: ['org'] })
    setVal(doc, ME, thing(doc, leads), 'categoryType', 'leads')
    addLink(doc, ME, 'anna', 'verein', leads, 'ab')
    await runMigrations(doc)
    expect(linksOf(doc, 'anna').map((l) => [l.category, val(l.t, 'role')])).toEqual([['member-of', 'Leitung']])
    expect(isDeleted(thing(doc, leads))).toBe(true)
  })
})

describe('Die Liste der Umstellungen', () => {
  it.each([
    ['ein leeres', () => new Y.Doc()],
    ['ein altes', oldBook],
  ])('hat beim zweiten Mal nichts mehr zu tun: %s Adressbuch', async (_, make) => {
    const doc = make()
    await runMigrations(doc)
    const before = content(doc)
    expect(MIGRATIONS.filter((m) => m.needs(doc)).map((m) => m.id)).toEqual([])
    expect(await runMigrations(doc)).toEqual([])
    // each may also run without need, e.g. when it was interrupted
    for (const m of MIGRATIONS) m.run(doc)
    expect(content(doc)).toEqual(before)
    expect(getRoots(doc).meta.get('schemaVersion')).toBe(SCHEMA_VERSION)
  })

  it('macht vor jedem Schritt Platz für ein Backup', async () => {
    const before: string[] = []
    const ran = await runMigrations(oldBook(), (m) => void before.push(m.id))
    expect(before).toEqual(ran)
  })

  it('bringt gelöschte Vorgaben nicht zurück', async () => {
    const doc = await newBook()
    expect(liveCategories(doc).map((c) => c.id)).toContain('knows')
    const removed = ['knows', liveThings(doc, KIND.generation)[0][0], liveThings(doc, KIND.socialService)[0][0], liveThings(doc, KIND.addressLabel)[0][0]]
    for (const id of removed) softDeleteThing(doc, ME, id)
    await runMigrations(doc)
    for (const id of removed) expect(isDeleted(thing(doc, id))).toBe(true)
  })

  it('lässt fremde Arten von Dingen in Ruhe', async () => {
    const doc = await newBook()
    createThing(doc, 'anna', 'kommt-noch', [{ key: 'text', value: 'Hallo' }], 'neu')
    person(doc, 'Anna')
    await runMigrations(doc)
    expect(val(thing(doc, 'neu'), 'text')).toBe('Hallo')
  })
})
