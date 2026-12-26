import * as Y from 'yjs'
import { describe, expect, it } from 'vitest'
import { addLink, addProp, propsOf, removeProp, setProp, softDeleteThing } from '@/model/ops'
import { countUnsent, unsentIn } from '@/model/unsentIn'
import { date, ME, newBook, org, person, thing } from './book'

const now = (doc: Y.Doc) => Y.decodeStateVector(Y.encodeStateVector(doc))

describe('what the server does not have yet', () => {
  it('is nothing when it has everything', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    expect(unsentIn(doc, now(doc))).toEqual([])
  })

  it('names the thing and what changed about it, with the last value', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    person(doc, 'Ben Roth')
    const tel = addProp(doc, ME, thing(doc, 'ben'), 'tel', { value: '1' })
    const has = now(doc)
    date(doc, 'anna', 'Geburtstag', '1988-04-12')
    setProp(doc, ME, thing(doc, 'anna'), propsOf(thing(doc, 'anna'), 'familyName')[0][0], 'value', 'Beck')
    removeProp(doc, ME, thing(doc, 'ben'), tel)
    const list = unsentIn(doc, has), of = (id: string) => list.find((x) => x.id === id)!
    expect(list).toHaveLength(2)
    expect(of('anna')).toMatchObject({ title: 'Anna Beck', kind: 'Person', n: 2 })
    expect(of('anna').what.join('|')).toContain('Nachname: Beck')
    expect(of('anna').what.join('|')).toMatch(/Geburtstag: .*1988/)
    expect(of('ben').what).toEqual(['Telefon entfernt'])
    expect(countUnsent(list)).toBe(3)
  })

  it('says connections as a sentence, and what is new or deleted', async () => {
    const doc = await newBook()
    person(doc, 'Anna Becker')
    org(doc, 'Kino')
    person(doc, 'Carl Weg')
    const has = now(doc)
    addLink(doc, ME, 'anna', 'kino', 'works-at', 'ab')
    person(doc, 'Dora Neu')
    softDeleteThing(doc, ME, 'carl')
    const list = unsentIn(doc, has)
    expect(list.find((x) => x.kind === 'Verbindung')).toMatchObject({ title: 'Anna Becker arbeitet bei Kino', what: ['Neu'], n: 1 })
    expect(list.find((x) => x.id === 'dora')!.what[0]).toBe('Neu')
    expect(list.find((x) => x.id === 'carl')!.what).toEqual(['Gelöscht'])
  })
})
