import { describe, expect, it } from 'vitest'
import { asShown, asStored, onlyFound, type Media, type Sheet } from '@/model/media'
import { fitOf, onSheet, type LngLat, type XY } from '@/model/sheetFit'
import { sheetsAt, laid } from '@/model/sheetLaid'
import { matchNames, SURE, type Named } from '@/model/sheetMatch'
import { toWorld } from '@/model/sheetFit'

/** Always the same numbers. */
const dice = (seed: number) => () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
const near = (a: XY, b: XY, digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits))

describe('Ein Kartenbild auf der Karte', () => {
  const corners: Sheet = { points: [{ x: 10, y: 10, at: [8, 50.2] }, { x: 90, y: 12, at: [8.4, 50.2] }, { x: 84, y: 90, at: [8.4, 50] }, { x: 16, y: 88, at: [8, 50] }] }

  it.each([2, 3, 4])('trifft seine %i Punkte und findet zurück', (n) => {
    const sheet = { points: corners.points.slice(0, n) }, fit = fitOf(sheet, 1.5)!
    for (const p of sheet.points) {
      near(fit.to([p.x, p.y]), toWorld(p.at))
      near(fit.from(toWorld(p.at)), [p.x, p.y], 3)
    }
    near(fit.from(fit.to([42, 63])), [42, 63], 3)
  })

  it('folgt auch verbogenem Papier', () => {
    const bent: Sheet = { points: [...corners.points, { x: 50, y: 50, at: [8.21, 50.11] }, { x: 30, y: 60, at: [8.09, 50.07] }] }, fit = fitOf(bent, 1.5)!
    for (const p of bent.points) near(fit.to([p.x, p.y]), toWorld(p.at), 7)
    near(fit.from(fit.to([40, 40])), [40, 40], 2)
  })

  it('braucht zwei Punkte', () => {
    expect(fitOf({ points: corners.points.slice(0, 1) }, 1)).toBeUndefined()
    expect(fitOf(undefined, 1)).toBeUndefined()
  })

  it('gilt nur, wo die Karte ist', () => {
    const area: XY[] = [[20, 20], [80, 20], [80, 80], [20, 80]]
    expect(onSheet(area, [50, 50])).toBe(true)
    expect(onSheet(area, [10, 50])).toBe(false)
  })

  const media = (sheet: Sheet, turn?: 90 | 180 | 270) => ({ id: 'm', w: 300, h: 200, links: [], props: { sheet, ...(turn && { edits: { turn } }) } }) as unknown as Media

  it('zeigt gedreht auf dieselben Stellen', () => {
    const sheet: Sheet = { ...corners, area: [[5, 5], [95, 5], [90, 95], [10, 95]] }, at: LngLat = [8.2, 50.1]
    const plain = laid(media(sheet))!, [x, y] = plain.fit.from(toWorld(at))
    const turned = asShown(media(sheet, 90)), [u, v] = laid(turned)!.fit.from(toWorld(at))
    expect([turned.w, turned.h]).toEqual([200, 300])
    near([u, v], [100 - y, x], 1)
    expect(sheetsAt([plain], at)).toHaveLength(1)
    expect(sheetsAt([plain], [9, 50.1])).toHaveLength(0)
    // and what is set in the turned picture is stored for the one as it is
    for (const turn of [90, 180, 270] as const) {
      const m = media(sheet, turn)
      expect(asStored({ by: 'x', props: { sheet: asShown(m).props.sheet } }, m).props!.sheet).toEqual(sheet)
    }
  })

  it('zählt nur von Hand als Änderung', () => {
    expect(onlyFound({ by: 'x', props: { sheet: { ...corners, auto: true }, sheetBy: 1 } })).toBe(true)
    expect(onlyFound({ by: 'x', props: { sheet: corners, sheetBy: 1 } })).toBe(false)
    expect(onlyFound({ by: 'x', props: { sheet: null, sheetBy: 1 } })).toBe(false)
  })
})

describe('Namen auf einem Kartenbild', () => {
  const random = dice(7), places = ['Ahrental', 'Birkenfeld', 'Dornheim', 'Eschbach', 'Falkenhain', 'Grünau', 'Hohenstein', 'Lindenberg', 'Mühlhausen', 'Neukirch', 'Oberwald', 'Steinbach']
  const world: Named[] = places.map((name) => ({ name, at: [0.52 + random() * 0.0006, 0.33 + random() * 0.0004] as XY }))
  /** Read in a photo of 1500 × 1000, turned a little; the name stands beside its place. */
  const read = (names: Named[]) => names.map(({ name, at: [x, y] }) => {
    const u = ((x - 0.52) / 0.0006) * 1300 + 60, v = ((y - 0.33) / 0.0004) * 860 + 60
    return { text: name, at: [u * 0.998 - v * 0.05 + 40 + random() * 8, u * 0.05 + v * 0.998 + random() * 8] as XY, w: 90, h: 16 }
  })
  const spread = 0.0006 * 0.0004

  it('sagen, wo es liegt, auch mit Lesefehlern und fremdem Text', () => {
    const lines = [...read(world.slice(0, 8)), { text: 'Wanderkarte', at: [700, 30] as XY, w: 300, h: 40 }, { text: 'Zeichenerklärung', at: [100, 940] as XY, w: 200, h: 20 }]
    lines[2].text = 'Dornhelm'
    const match = matchNames(lines, world, spread, 1500, 1000)!
    expect(match.pairs.length).toBeGreaterThanOrEqual(6)
    expect(match.chance).toBeLessThan(SURE)
  })

  it('durcheinander sagen sie nichts', () => {
    const lines = read(world), spots = lines.map((l) => l.at)
    lines.forEach((l, i) => (l.at = spots[(i * 5 + 3) % spots.length]))
    expect(matchNames(lines, world, spread, 1500, 1000)).toBeUndefined()
  })
})
