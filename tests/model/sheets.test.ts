import { describe, expect, it } from 'vitest'
import { asShown, asStored, onlyFound, type Media, type Sheet } from '@/model/media'
import { align } from '@/model/sheetAlign'
import { mapArea } from '@/model/sheetCut'
import { apply, fitOf, matrixFor, onSheet, toWorld, type LngLat, type XY } from '@/model/sheetFit'
import { sheetsAt, laid } from '@/model/sheetLaid'
import { matchNames, SURE, type Named } from '@/model/sheetMatch'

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

describe('Die Farben eines Kartenbilds', () => {
  const W = 300, H = 200, random = dice(3)
  /** Woods and lakes as discs, in a drawing as big as the world here (0 to 1 is 400 px). */
  const discs = Array.from({ length: 70 }, (_, i) => ({ x: random() * 400, y: random() * 400, r: 8 + random() * 18, kind: i % 2 }))
  const layer = (kind: number) => Float32Array.from({ length: 400 * 400 }, (_, i) => Number(discs.some((d) => d.kind === kind && Math.hypot((i % 400) - d.x, Math.floor(i / 400) - d.y) < d.r)))
  const drawn = { w: 400, h: 400, layers: [layer(0), layer(1)], toPixel: [400, 0, 0, 0, 400, 0, 0, 0, 1] }
  const corners: XY[] = [[0, 0], [W, 0], [W, H], [0, H]]
  const lies = (to: XY[]) => matrixFor(corners.map((from, i) => ({ from, to: to[i] })), 'seen')!
  // photographed a little from the side
  const truth = lies([[0.12, 0.25], [0.86, 0.22], [0.84, 0.74], [0.14, 0.72]])
  const data = new Uint8ClampedArray(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const [x, y] = apply(truth, [i % W, Math.floor(i / W)]).map((v) => Math.round(v * 400)), at = y * 400 + x
    data.set(drawn.layers[0][at] ? [120, 170, 90, 255] : drawn.layers[1][at] ? [140, 180, 230, 255] : [240, 238, 225, 255], i * 4)
  }

  it.each<[string, XY[]]>([
    ['verschoben', [[0.15, 0.27], [0.89, 0.24], [0.87, 0.76], [0.17, 0.74]]],
    ['schief, weil ein Name nicht stimmt', [[0.12, 0.27], [0.86, 0.2], [0.8, 0.68], [0.14, 0.76]]],
  ])('bringen es an seine Stelle: %s', (_, start) => {
    const { matrix, before, after } = align({ w: W, h: H, data }, drawn, lies(start), [0, 0, W, H])
    expect(after).toBeGreaterThan(before)
    for (const c of corners) {
      const [a, b] = [apply(matrix, c), apply(truth, c)]
      expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeLessThan(0.012)
    }
  })
})

describe('Der Ausschnitt eines Kartenbilds', () => {
  const W = 600, H = 450, one: [number, number, number, number, number, number, number, number, number] = [1 / 6000, 0, 0.5, 0, 1 / 6000, 0.3, 0, 0, 1]
  /** A meadow, a board between two posts, on it a title, a photo, lines of text and the map, turned a little. */
  const photo = (map: XY[] | null) => {
    const random = dice(11), data = new Uint8ClampedArray(W * H * 4)
    const discs = Array.from({ length: 60 }, () => ({ x: random() * W, y: random() * H, r: 6 + random() * 22, color: random() < 0.6 ? [150, 195, 120] : [150, 190, 235] }))
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const noise = random() * 50
        let c = [50 + noise, 90 + noise, 30 + noise]
        if ((x > 60 && x < 80) || (x > 520 && x < 540)) c = [120, 90, 60]
        if (x >= 80 && x <= 520 && y > 40 && y < 410) c = y < 90 ? [30, 90, 60] : [235, 225, 200]
        if (x > 400 && x < 500 && y > 110 && y < 180) c = [90 + noise, 60 + noise, 60]
        if (x > 400 && x < 500 && y > 200 && y < 390 && y % 10 < 5 && random() < 0.5) c = [40, 40, 40]
        if (!map || onSheet(map, [x, y])) {
          const disc = discs.find((d) => Math.hypot(d.x - x, d.y - y) < d.r)
          c = Math.abs(((x * 0.6 + y) % 70) - 35) < 1.5 ? [200, 60, 60] : (disc?.color ?? [250, 248, 240])
        }
        data.set([...c, 255], (y * W + x) * 4)
      }
    return { w: W, h: H, data }
  }
  const names: XY[] = [[150, 150], [320, 170], [240, 250], [180, 330], [330, 320]]

  it('ist nur die Karte, ohne Tafel, Fotos und Pfosten', () => {
    const map: XY[] = [[105, 112], [382, 118], [378, 372], [101, 366]]
    mapArea(photo(map), one, names).forEach((c, i) => expect(Math.hypot(c[0] - map[i][0], c[1] - map[i][1])).toBeLessThan(6))
  })

  it('ist das ganze Bild, wenn nichts anderes darauf ist', () => {
    expect(mapArea(photo(null), one, names).map((c) => c.map(Math.round))).toEqual([[0, 0], [W, 0], [W, H], [0, H]])
  })
})
