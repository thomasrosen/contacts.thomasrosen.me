import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { CV, entriesOfLife, lifeOf, lifeText } from '@/model/life'
import { addProp } from '@/model/ops'
import { addAddress, linkToOrg } from '@/model/places'
import { date, ME, membership, newBook, org, person, thing } from './book'

let doc: Y.Doc
const lived = (label: string, town: string, extra: Record<string, string> = {}, value = '') => addProp(doc, ME, thing(doc, 'mira'), 'adr', { label, value, extra: { ...(town ? { locality: town } : {}), ...extra } })
const lines = (of = CV) => entriesOfLife(lifeOf(doc, 'mira'), of).map((e) => [e.kind, ...Object.values(lifeText(doc, e))].filter(Boolean).join('|'))

beforeEach(async () => {
  doc = await newBook()
  person(doc, 'Mira Sommer')
})

describe('Lebenslauf und Orte einer Person', () => {
  it('zeigen, was jetzt gilt, und den Rest der Reihe nach', () => {
    lived('Lived', 'Bonn', { start: '2012', end: '2015' })
    lived('Lived', 'Köln', { start: '2015' })
    lived('Grew-Up', 'Lübeck')
    lived('Born', 'Hamburg')
    org(doc, 'Sternwarte')
    org(doc, 'Verlag')
    org(doc, 'Chor')
    membership(doc, 'mira', 'verlag', { role: 'Volontariat', start: '2013', end: '2014' }, 'worked-at')
    membership(doc, 'mira', 'sternwarte', { role: 'Leitung', start: '2017' }, 'works-at')
    membership(doc, 'mira', 'chor', { start: '2020' })
    date(doc, 'mira', 'Geburtstag', '1988-04-12')

    const life = lifeOf(doc, 'mira')
    expect(lifeText(doc, life.home!).title).toBe('Köln')
    expect(life.work.map((e) => lifeText(doc, e).title)).toEqual(['Leitung'])
    expect(life.born?.period).toBe('12. April 1988')
    expect(life.died).toBeUndefined()
    expect(life.groups).toEqual([])
    expect(lines()).toEqual(['org|Chor|ist Mitglied von', 'org|Leitung|Sternwarte', 'address|Köln|Lived', 'address|Bonn|Lived', 'org|Volontariat|Verlag', 'address|Lübeck|Grew-Up', 'born|Hamburg'])
  })

  it('kennen kein Heute mehr, wenn jemand gestorben ist, und nennen den Todestag', () => {
    lived('Lived', 'Köln', { start: '1990' })
    org(doc, 'Sternwarte')
    membership(doc, 'mira', 'sternwarte', {}, 'works-at')
    date(doc, 'mira', 'Geburtstag', '1940-01-01')
    date(doc, 'mira', 'Todestag', '2020-03-04')
    const life = lifeOf(doc, 'mira')
    expect([life.home, life.work]).toEqual([undefined, []])
    expect(life.died?.period).toBe('4. März 2020')
    expect(life.cv.map((e) => e.kind)).toEqual(['died', 'address', 'org', 'born'])
  })

  it('sammeln Besuchtes, Wünsche und eigene Bezeichnungen mit ihren Städten', () => {
    org(doc, 'Café Mokka', 'mokka')
    addAddress(doc, ME, 'mokka', { value: '', street: 'Ringstraße', houseNumber: '1', locality: 'Wien' })
    addProp(doc, ME, thing(doc, 'mira'), 'adr', { label: 'Visited', extra: linkToOrg(doc, 'mokka') })
    lived('Visited', 'Rom', { start: '2020-01-01', end: '2020-01-20' })
    lived('Visited', 'Wien', { start: '2021-05-02' })
    lived('Want to go', 'Kyoto')
    lived('Bewertet', 'Wien', {}, 'Naschmarkt')
    lived('', 'Köln')
    const { groups, home } = lifeOf(doc, 'mira')
    expect(groups.map((g) => [g.label, g.towns])).toEqual([['Visited', ['Rom', 'Wien']], ['Want to go', ['Kyoto']], ['Bewertet', ['Wien']]])
    expect(lifeText(doc, home!).title).toBe('Köln')
    expect(lines('visited')).toEqual(['address|Rom|Visited', 'address|Wien|Visited', 'address|Café Mokka|Visited|Wien'])
    expect(lines('bewertet')).toEqual(['address|Naschmarkt|Bewertet|Wien'])
  })

  it('zeigen eine Arbeit nur einmal, auch wenn sie dazu eine Adresse hat', () => {
    org(doc, 'Sternwarte')
    membership(doc, 'mira', 'sternwarte', { role: 'Leitung' }, 'works-at')
    addProp(doc, ME, thing(doc, 'mira'), 'adr', { label: 'Work', value: 'Sternwarte', extra: { org: 'sternwarte', locality: 'Bonn' } })
    expect(lines()).toEqual(['org|Leitung|Sternwarte|Bonn'])
    expect(lifeOf(doc, 'mira').work).toHaveLength(1)
  })
})
