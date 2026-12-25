import { describe, expect, it } from 'vitest'
import type { Item, Journey } from '@/model/journey'
import { laidOn, sheetsOf, stacks } from '@/model/journeySheets'
import type { Media, Sheet } from '@/model/media'
import type { LngLat } from '@/model/sheetFit'
import { laid } from '@/model/sheetLaid'

const HOUR = 3600_000
const photo = (id: string, spot: LngLat, more: object = {}): Item => ({ k: 'photo', key: id, at: HOUR, m: { id, w: 400, h: 300, props: {}, ...more } as Media, by: 'a', spot })
/** A map that shows from the first corner (north west) to the second one. */
const map = (id: string, [w, n]: LngLat, [e, s]: LngLat) => {
  const sheet: Sheet = { points: [{ x: 0, y: 0, at: [w, n] }, { x: 100, y: 0, at: [e, n] }, { x: 100, y: 100, at: [e, s] }, { x: 0, y: 100, at: [w, s] }] }
  return laid({ id, w: 1000, h: 1000, props: { sheet } } as Media)!
}
const journey = (...days: Item[][]): Journey => ({ photos: [], by: ['a'], legs: [{ chapter: '2026-05-01', by: 'a', from: [8.1, 50.1], to: [9.5, 50.1] }], chapters: days.map((items, i) => ({ date: `2026-05-0${i + 1}`, items, stops: [], notes: [] })) })
const first = [photo('p1', [8.02, 50.02]), photo('p2', [8.08, 50.08])], second = [photo('p3', [8.6, 50.4]), photo('p4', [8.7, 50.3])]

describe('Karten im Reisebericht', () => {
  it('Eine Karte steht an dem Tag, um den es auf ihr geht, eine über mehrere Tage vor allen', () => {
    const near = map('near', [8, 50.1], [8.1, 50]), all = map('all', [8, 50.5], [9, 50])
    const { all: top, days } = sheetsOf(journey(first, second), [near, all])
    expect(top.map((x) => x.l.m.id)).toEqual(['all'])
    expect(top[0].marks).toHaveLength(4)
    expect([...days].map(([day, list]) => [day, list.map((x) => x.l.m.id)])).toEqual([['2026-05-01', ['near']]])
    const [x, y] = days.get('2026-05-01')![0].marks[0].at
    expect(x).toBeCloseTo(0.2, 1)
    expect(y).toBeCloseTo(0.8, 1)
    expect(laidOn({ all: top, days }, '2026-05-02').map((l) => l.m.id)).toEqual(['all'])
  })
  it('Karten von woanders oder von der halben Welt sagen nichts über die Reise', () => {
    const { all, days } = sheetsOf(journey(first), [map('far', [10, 50.1], [10.1, 50]), map('world', [-20, 70], [40, 20])])
    expect(all).toHaveLength(0)
    expect(days.size).toBe(0)
  })
  it('Eine dort fotografierte Karte ist immer dabei, liegt aber nicht als Foto auf sich selbst', () => {
    const board = map('board', [8, 50.1], [8.1, 50])
    const { days } = sheetsOf(journey([{ ...photo('board', [8.05, 50.05]), m: board.m } as Item]), [board, map('same', [8, 50.1], [8.101, 50])])
    expect(days.get('2026-05-01')!.map((x) => [x.l.m.id, x.marks.length])).toEqual([['board', 0]])
  })
  it('Der Weg geht am Rand der Karte weiter', () => {
    const { way } = sheetsOf(journey(first), [map('near', [8, 50.15], [8.2, 50])]).days.get('2026-05-01')![0]
    expect(way).toHaveLength(1)
    expect(way[0].to[0]).toBeGreaterThan(1)
  })
  it('Fotos, die sich verdecken würden, sind ein Stapel', () => {
    const marks = [0.1, 0.12, 0.5].map((x, i) => ({ at: [x, 0.5] as [number, number], item: photo(`p${i}`, [8, 50]) }))
    expect(stacks(marks, 500, 500, 60).map((s) => s.list.length)).toEqual([2, 1])
  })
})
