import { describe, expect, it, vi } from 'vitest'
import { asShown, asStored, onlyFound, type Media, type Sheet } from '@/model/media'
import { paperFrom, type Paper } from '@/model/paperFit'
import { align } from '@/model/sheetAlign'
import { mapArea, mapOnBoard } from '@/model/sheetCut'
import { drawTile, type Picture } from '@/model/sheetDraw'
import { apply, fitOf, fromWorld, matrixFor, onSheet, outlineOf, toWorld, type LngLat, type XY } from '@/model/sheetFit'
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
    // the board in it turns with it
    const board: Sheet = { points: sheet.points.slice(0, 2), paper: { corners: [[10, 10], [90, 12], [84, 90], [16, 88]], ratio: 1.4 } }, [p, q] = laid(media(board))!.fit.from(toWorld(at))
    near(laid(asShown(media(board, 90)))!.fit.from(toWorld(at)), [100 - q, p], 1)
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

describe('Mehr Marker gleichen mehr aus', () => {
  const spots: XY[] = [[15, 15], [85, 85], [85, 15], [15, 85], [50, 50], [50, 12], [50, 88], [12, 50], [88, 50], [30, 30], [70, 70], [70, 30], [30, 70]]
  const [X, Y] = toWorld([8.3, 50.1]), WIDE = 2e-4
  const world = ([x, y]: XY): LngLat => fromWorld([X + (x / 100) * WIDE, Y + (y / 100) * WIDE * 0.7])
  /** Seen a little from below and from the side, and bent by the lens. */
  const photo = (aslant: number, lens: number) => ([x, y]: XY): XY => {
    const u = x / 100 - 0.5, v = y / 100 - 0.5, w = 1 + aslant * (v + u / 2), r = 1 - (lens * (u * u + v * v)) / w ** 2
    return [50 + (u / w) * r * 90, 50 + (v / w) * r * 90]
  }
  /** How far off the worst spot between the markers is, in percent of the map; tapped not quite exactly. */
  const off = (n: number, seen: (p: XY) => XY, paper?: Paper) => {
    const random = dice(5), tapped = (v: number) => v + (random() - 0.5) * 0.4
    const fit = fitOf({ points: spots.slice(0, n).map((p) => ({ x: tapped(seen(p)[0]), y: tapped(seen(p)[1]), at: world(p) })), paper }, 1 / 0.7)!
    return Math.max(...[20, 35, 50, 65, 80].flatMap((x) => [20, 35, 50, 65, 80].map((y) => {
      const a = fit.to(seen([x, y])), b = toWorld(world([x, y]))
      return (Math.hypot(a[0] - b[0], a[1] - b[1]) / WIDE) * 100
    })))
  }

  it('von vorn reichen zwei', () => expect(off(2, photo(0, 0))).toBeLessThan(0.6))
  it('schräg fotografiert sind es vier, und jeder weitere schadet nicht', () => {
    expect(off(2, photo(0.35, 0))).toBeGreaterThan(5)
    for (const n of [4, 5, 6, 8, 13]) expect(off(n, photo(0.35, 0))).toBeLessThan(0.8)
  })
  it('ist der Rand bekannt, reichen auch schräg oder gewellt zwei', () => {
    const slanted = photo(0.35, 0), wavy = ([x, y]: XY): XY => slanted([x + Math.sin(y / 16), y + 2 * Math.sin(x / 20)])
    for (const seen of [slanted, wavy]) {
      const paper: Paper = { ...paperFrom((u, v) => seen([u * 100, v * 100]))!, ratio: 1 / 0.7 }
      for (const n of [2, 3, 4, 6]) expect(off(n, seen, paper)).toBeLessThan(0.9)
      const fit = fitOf({ points: spots.slice(0, 2).map((p) => ({ x: seen(p)[0], y: seen(p)[1], at: world(p) })), paper }, 1 / 0.7)!
      near(fit.from(fit.to([42, 63])), [42, 63], 1)
    }
  })
  it('von der Linse gewölbt hilft jeder', () => expect(off(13, photo(0.35, 0.15))).toBeLessThan(off(4, photo(0.35, 0.15)) / 1.5))

  const cities: LngLat[] = [[-74, 40.7], [151.2, -33.9], [18.4, -33.9], [-0.1, 51.5], [139.7, 35.7]]
  const R = Math.PI / 180
  it.each<[string, (p: LngLat) => XY]>([
    ['wie die große Karte', (p) => [toWorld(p)[0] * 100, toWorld(p)[1] * 100]],
    ['flach', ([l, b]) => [(l + 180) / 3.6, (90 - b) / 1.8]],
    ['nach Winkel', ([l, b]) => {
      const h = (l * R) / 2, f = b * R, a = Math.acos(Math.cos(f) * Math.cos(h)), s = a ? Math.sin(a) / a : 1
      return [50 + ((((l * R * 2) / Math.PI + (2 * Math.cos(f) * Math.sin(h)) / s) / 2) / (2 + Math.PI)) * 100, 50 - ((f + Math.sin(f) / s) / 2 / Math.PI) * 100]
    }],
  ])('eine Weltkarte liegt mit vier Markern richtig: %s', (_, drawn) => {
    const fit = fitOf({ points: cities.slice(0, 4).map((at) => ({ x: drawn(at)[0], y: drawn(at)[1], at })) }, 2)!
    for (const at of [cities[4], [-58, -34], [77, 28], [18, 69]] as LngLat[]) {
      near(fit.to(drawn(at)), toWorld(at), 4)
      near(fit.from(toWorld(at)), drawn(at), 1)
    }
  })
})

describe('Der Umriss einer Karte', () => {
  it('bleibt an rechten Winkeln eckig', () => expect(outlineOf([[0, 0], [100, 4], [96, 100], [2, 97]], 1.5)).toEqual([[0, 0], [100, 4], [96, 100], [2, 97]]))
  it('wird aus sechs Punkten ein Kreis', () => {
    const round = outlineOf([0, 1, 2, 3, 4, 5].map((i): XY => [50 + 40 * Math.cos((i * Math.PI) / 3), 50 + 40 * Math.sin((i * Math.PI) / 3)]))
    for (const [x, y] of round) expect(Math.hypot(x - 50, y - 50)).toBeCloseTo(40, 1)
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

  it('wird auch auf einer Tafel gefunden, von der nur der Rand bekannt ist', () => {
    const map: XY[] = [[105, 112], [382, 112], [382, 372], [105, 372]], share = ([x, y]: XY): XY => [(x / W) * 100, (y / H) * 100]
    const board: Paper = { corners: [share([80, 40]), share([520, 40]), share([520, 410]), share([80, 410])], ratio: 440 / 370 }
    mapOnBoard(photo(map), board)!.forEach((c, i) => near(c, share(map[i]), 0))
  })

  it('ist das ganze Bild, wenn nichts anderes darauf ist', () => {
    expect(mapArea(photo(null), one, names).map((c) => c.map(Math.round))).toEqual([[0, 0], [W, 0], [W, H], [0, H]])
  })
})

describe('Eine Kachel eines Kartenbilds', () => {
  /** Remembers the outline that is filled, and how far its shadow is from it. */
  class Canvas {
    static outlines: { xs: number[]; offset: number }[] = []
    xs: number[] = []
    getContext() {
      const own = {
        beginPath: () => (this.xs = []),
        moveTo: (x: number) => this.xs.push(x),
        lineTo: (x: number) => this.xs.push(x),
        fill: () => Canvas.outlines.push({ xs: this.xs, offset: (ctx as unknown as { shadowOffsetX: number }).shadowOffsetX }),
      }
      const ctx: object = new Proxy(own, { get: (o, k) => Reflect.get(o, k) ?? (() => {}) })
      return ctx
    }
    transferToImageBitmap = () => ({})
  }
  // more than about four tiles wide, the outline itself was seen too, and with it what is around the map
  it.each([11, 13, 15, 17])('zeigt auch nah nur die Karte (Zoom %i)', async (z) => {
    vi.stubGlobal('OffscreenCanvas', Canvas)
    Canvas.outlines = []
    const fit = fitOf({ points: [{ x: 0, y: 0, at: [13.2, 52.6] }, { x: 100, y: 0, at: [13.6, 52.6] }, { x: 0, y: 100, at: [13.2, 52.4] }], area: [[10, 10], [90, 10], [90, 90], [10, 90]] }, 1.5)!
    const picture = { w: 300, h: 200, use: async (_, __, draw) => draw({ w: 300, h: 200, parts: [] }), close: () => {} } as Picture
    const n = 2 ** z, left = Math.floor(fit.box[0] * n), size = 256
    await drawTile(picture, fit, z, left, Math.floor(((fit.box[1] + fit.box[3]) / 2) * n), size)
    vi.unstubAllGlobals()
    const [{ xs, offset }] = Canvas.outlines
    expect(Math.max(...xs)).toBeLessThan(0)
    // the shadow is where the map is
    expect(Math.min(...xs) + offset).toBeCloseTo((fit.box[0] * n - left) * size, 3)
  })
})
