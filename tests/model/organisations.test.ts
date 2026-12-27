import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { experienceGroups } from '@/model/experience'
import { DEFAULT_ORG_CHART_OPTIONS, orgChartLayout, orgCharts } from '@/model/orgChart'
import { addPartOf, endOnDissolved, leadsOf, openAfterDissolved, orgsAbove, orgsBelow, usualCategory } from '@/model/orgTree'
import { dateVal, joinPair, linkEnded, linksOf, setDetail, setVal, UNSET_CATEGORY } from '@/model/ops'
import { date, membership, ME, newBook, org, person, thing } from './book'

/** Bund → Land → Ort, and Presse as a second part of the Bund. */
let doc: Y.Doc, orts: string
beforeEach(async () => {
  doc = await newBook()
  for (const o of ['Bund', 'Land', 'Ort', 'Presse', 'Fremd']) org(doc, o)
  addPartOf(doc, ME, 'land', 'bund')
  orts = addPartOf(doc, ME, 'ort', 'land')!
  addPartOf(doc, ME, 'presse', 'bund')
  for (const p of ['Anna', 'Ben', 'Clara']) person(doc, p)
})

describe('Unterorganisationen', () => {
  it('stehen über alle Ebenen fest, das Nächste zuerst', () => {
    expect(orgsAbove(doc, 'ort')).toEqual(['land', 'bund'])
    expect(orgsBelow(doc, 'bund')).toEqual(['land', 'presse', 'ort'])
  })
  it('werden nicht doppelt eingetragen', () => {
    expect(addPartOf(doc, ME, 'ort', 'land')).toBe(orts)
    expect(linksOf(doc, 'ort')).toHaveLength(1)
  })
  it('zählen nach ihrem Ende nur noch als früher', () => {
    setDetail(doc, ME, thing(doc, orts), 'end', '2020')
    expect(orgsAbove(doc, 'ort')).toEqual([])
    expect(orgsAbove(doc, 'ort', true)).toEqual(['land', 'bund'])
  })
  it('im Kreis hängen die App nicht auf', () => {
    addPartOf(doc, ME, 'bund', 'ort')
    expect(orgsAbove(doc, 'ort').sort()).toEqual(['bund', 'land'])
    expect(orgCharts(doc, false).byOrg.has('ort')).toBe(true)
  })
})

it('Aufgelöst: beendet nur, was noch läuft', () => {
  membership(doc, 'anna', 'land', { start: '2010' })
  membership(doc, 'ben', 'land', { start: '2010', end: '2012' })
  membership(doc, 'clara', 'land', {}, 'founded')
  date(doc, 'land', 'Aufgelöst', '2020-05-01')
  const open = openAfterDissolved(doc, 'land')!
  expect(open.links.map((l) => l.person)).toEqual(['anna'])
  endOnDissolved(doc, ME, open.date, open.links.map((x) => x.l))
  const [l] = linksOf(doc, 'anna')
  expect([dateVal(l.t, 'end'), linkEnded(l)]).toEqual(['2020-05-01', true])
  expect(openAfterDissolved(doc, 'land')).toBe(null)
})

describe('Eine neue Verbindung', () => {
  it('kommt nur dazu, wenn es sie so noch nicht gibt', () => {
    const first = joinPair(doc, ME, 'anna', 'bund', 'works-at', 'ab')
    expect(joinPair(doc, ME, 'anna', 'bund', 'works-at', 'ab')).toBe(first)
    setDetail(doc, ME, thing(doc, first), 'role', 'Presse')
    expect(joinPair(doc, ME, 'anna', 'bund', 'works-at', 'ab')).not.toBe(first)
    expect(joinPair(doc, ME, 'anna', 'bund', 'member-of', 'ab')).not.toBe(first)
    expect(linksOf(doc, 'anna')).toHaveLength(3)
  })
  it('hat zwischen Personen zuerst keine Art, in einer Abteilung ist es die Mitgliedschaft', () => {
    expect(usualCategory(doc, 'person', 'person')).toBe(UNSET_CATEGORY)
    setVal(doc, ME, thing(doc, 'presse'), 'orgKind', 'department')
    expect(usualCategory(doc, 'person', 'org', 'presse')).toBe('member-of')
    const l = joinPair(doc, ME, 'anna', 'ben', UNSET_CATEGORY, 'both')
    expect(joinPair(doc, ME, 'ben', 'anna', UNSET_CATEGORY, 'both')).toBe(l)
  })
})

describe('Organigramm', () => {
  it('zeigt jede Organisation einmal, Leitung oben, Karten nebeneinander und untereinander', () => {
    membership(doc, 'anna', 'bund')
    membership(doc, 'ben', 'bund', { role: 'Leitung' })
    expect(leadsOf(doc, 'bund')).toEqual(['ben'])
    const { list, byOrg } = orgCharts(doc, false)
    expect(list).toHaveLength(1)
    expect(byOrg.has('fremd')).toBe(false)
    expect(list[0].orgs.sort()).toEqual(['bund', 'land', 'ort', 'presse'])
    expect(list[0].root.people.map((p) => [p.id, p.lead])).toEqual([['ben', true], ['anna', false]])

    const { cards, width } = orgChartLayout(list[0], DEFAULT_ORG_CHART_OPTIONS, new Set())
    const at = (id: string) => cards.get(id)!
    expect(at('bund').y).toBeLessThan(at('land').y)
    expect(at('land').y).toBeLessThan(at('ort').y)
    const all = [...cards.values()], W = 252
    for (const a of all) {
      expect(a.x + W).toBeLessThanOrEqual(width + W)
      for (const b of all) if (a !== b) expect(Math.abs(a.x - b.x) >= W || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true)
    }
  })
})

it('Experience: gruppiert Unterorganisationen, das zuletzt Begonnene zuerst', () => {
  membership(doc, 'anna', 'ort', { start: '2015' })
  membership(doc, 'anna', 'presse', { start: '2020' })
  membership(doc, 'anna', 'fremd', { start: '2018' })
  expect(experienceGroups(doc, 'anna').map((g) => [g.org, g.entries.map((e) => e.org)])).toEqual([['bund', ['presse', 'ort']], ['fremd', ['fremd']]])
})
