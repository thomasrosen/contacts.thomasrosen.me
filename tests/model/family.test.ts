import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { familiesOf, personInTree, treeLayout, TREE } from '@/model/familyTree'
import { knownKin, relationOf, sortedKinLinks } from '@/model/kinship'
import { addLink, createCategory, setDetail } from '@/model/ops'
import { addRelative, childrenOfPair, parentsOf, partnersNow, siblingsOf } from '@/model/relatives'
import { coupleCategory, date, ME, newBook, parent, person, thing } from './book'

/**
 * Oma ⚭ Opa → Maria, Karl. Maria ⚭ Jan → Anna, Ben. Karl → Clara → Emil.
 * Anna ⚭ David, Eva is David's sister.
 */
let doc: Y.Doc, couple: string
beforeEach(async () => {
  doc = await newBook()
  couple = coupleCategory(doc)
  for (const p of ['Oma', 'Opa', 'Maria', 'Karl', 'Jan', 'Anna', 'Ben', 'Clara', 'Emil', 'David', 'Eva', 'Fremd']) person(doc, `${p} Test`)
  for (const [a, b] of [['oma', 'opa'], ['maria', 'jan'], ['anna', 'david']]) addLink(doc, ME, a, b, couple)
  const children = { oma: ['maria', 'karl'], opa: ['maria', 'karl'], maria: ['anna', 'ben'], jan: ['anna', 'ben'], karl: ['clara'], clara: ['emil'] }
  for (const [p, list] of Object.entries(children)) for (const child of list) parent(doc, { parent: p, child })
  addLink(doc, ME, 'david', 'eva', 'sibling')
})

const relation = (a: string, b: string) => {
  const r = relationOf(doc, a, b)
  return 'name' in r ? r.name : r.kind
}

describe('Verwandtschaft', () => {
  it.each([
    ['maria', 'anna', 'Elternteil'],
    ['anna', 'maria', 'Kind'],
    ['oma', 'anna', 'Großelternteil'],
    ['emil', 'oma', 'Urenkelkind'],
    ['anna', 'ben', 'Geschwister'],
    ['karl', 'anna', 'Onkel/Tante'],
    ['anna', 'karl', 'Neffe/Nichte'],
    ['anna', 'clara', 'Cousin/Cousine 1. Grades'],
    ['ben', 'emil', 'Cousin/Cousine 1. Grades, 1 Generation versetzt'],
    ['anna', 'david', 'partner'],
    ['david', 'maria', 'Schwiegerkind'],
    ['maria', 'david', 'Schwiegerelternteil'],
    ['eva', 'anna', 'Schwager/Schwägerin'],
    ['anna', 'fremd', 'unknown'],
  ])('%s ist für %s: %s', (a, b, name) => expect(relation(a, b)).toBe(name))

  it('kennt den Grad nach BGB', () => {
    expect(relationOf(doc, 'anna', 'clara')).toMatchObject({ degree: 4, line: 'Seitenlinie', via: expect.arrayContaining(['oma', 'opa']) })
    expect(relationOf(doc, 'anna', 'oma')).toMatchObject({ degree: 2, line: 'gerade' })
  })

  it('unterscheidet Halb- und Stiefgeschwister', () => {
    person(doc, 'Halb')
    parent(doc, { parent: 'jan', child: 'halb' })
    expect(relation('halb', 'anna')).toBe('Halbgeschwister')
    person(doc, 'Neue')
    person(doc, 'Stief')
    addLink(doc, ME, 'karl', 'neue', couple)
    parent(doc, { parent: 'neue', child: 'stief' })
    expect(relation('neue', 'clara')).toBe('Stiefelternteil')
    expect(relation('stief', 'clara')).toBe('Stiefgeschwister')
  })

  it('zählt eine beendete Beziehung nicht mehr', () => {
    const l = addLink(doc, ME, 'clara', 'fremd', couple)
    expect(relation('clara', 'fremd')).toBe('partner')
    setDetail(doc, ME, thing(doc, l), 'end', '2020')
    expect(relation('clara', 'fremd')).toBe('ex')
    expect(partnersNow(doc, 'clara')).toEqual([])
  })

  it('findet „verwandt“-Verbindungen, die nichts Neues sagen', () => {
    const related = createCategory(doc, ME, { label: 'verwandt mit', type: 'relative', fromKinds: ['person'], toKinds: ['person'] })
    addLink(doc, ME, 'anna', 'clara', related)
    addLink(doc, ME, 'anna', 'fremd', related)
    const { vague, redundant } = sortedKinLinks(doc)
    expect(redundant.map((r) => r.name)).toEqual(['Cousin/Cousine 1. Grades'])
    expect(vague.map((l) => l.to)).toEqual(['fremd'])
    expect(knownKin(doc, 'anna', 'fremd')).toBe(null)
  })
})

describe('Verwandte hinzufügen', () => {
  it('verbindet ein neues Kind mit beiden Eltern', () => {
    const { id } = addRelative(doc, ME, { kind: 'child', parents: ['anna', 'david'] }, { name: 'Frida Test' })
    expect(parentsOf(doc, id).sort()).toEqual(['anna', 'david'])
    expect(childrenOfPair(doc, 'anna', 'david').shared).toEqual([id])
    expect(relation(id, 'maria')).toBe('Enkelkind')
  })
  it('kennt Geschwister über die Eltern und über Verbindungen', () => {
    expect(siblingsOf(doc, 'anna')).toEqual(['ben'])
    expect(siblingsOf(doc, 'eva')).toEqual(['david'])
  })
})

describe('Stammbaum', () => {
  const tree = () => treeLayout(doc, familiesOf(doc).byPerson.get('anna')!, { past: false, dates: false })

  it('zeigt die ganze Familie, Eltern über ihren Kindern, niemand übereinander', () => {
    const { nodes, rows, width, height } = tree()
    for (const id of ['oma', 'opa', 'maria', 'karl', 'jan', 'anna', 'ben', 'clara', 'emil', 'david']) expect(nodes.has(id), id).toBe(true)
    expect(nodes.has('fremd')).toBe(false)
    expect(rows).toHaveLength(4)
    for (const [p, child] of [['oma', 'karl'], ['maria', 'anna'], ['karl', 'clara'], ['clara', 'emil']]) expect(nodes.get(p)!.y).toBeLessThan(nodes.get(child)!.y)
    for (const [a, b] of [['oma', 'opa'], ['maria', 'jan'], ['anna', 'david']]) expect(nodes.get(a)!.y).toBe(nodes.get(b)!.y)
    const all = [...nodes.values()]
    for (const a of all) {
      expect(a.x).toBeGreaterThanOrEqual(0)
      expect(a.x).toBeLessThanOrEqual(width)
      expect(a.y).toBeLessThanOrEqual(height)
      for (const b of all) if (a !== b && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThan(TREE.R * 2)
    }
  })

  it('zählt Generationen von der jüngsten an', () => {
    expect(personInTree(doc, 'emil', { past: false, dates: false })?.gen).toBe(0)
    expect(personInTree(doc, 'oma', { past: false, dates: false })).toMatchObject({ gen: 3, generations: 4 })
  })

  it('zeichnet auch, wenn jemand aus Versehen sein eigener Vorfahre ist', () => {
    parent(doc, { parent: 'emil', child: 'oma' })
    const { nodes } = tree()
    expect(nodes.has('emil')).toBe(true)
    for (const n of nodes.values()) expect(Number.isFinite(n.x) && Number.isFinite(n.y)).toBe(true)
  })

  it('zeigt Lebensjahre', () => {
    date(doc, 'oma', 'Geburtstag', '1930-02-01')
    date(doc, 'oma', 'Todestag', '2010')
    expect(tree().nodes.get('oma')!.years).toBe('1930 – 2010')
  })
})
