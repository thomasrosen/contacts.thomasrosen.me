import { describe, expect, it } from 'vitest'
import { asShown, asStored, onlyFound, type Media } from '@/model/media'
import { cleanPaper } from '@/model/paperClean'
import { drawPaper, paperPixels } from '@/model/paperDraw'
import { A4, HANDLES, isCorner, isSheet, onPaper, packBend, paperFrom, paperMap, paperSize, pull, ratioOf, readBend, turnPaper, type Corners, type Paper } from '@/model/paperFit'
import { linesOnPaper } from '@/components/photo/paper'
import type { XY } from '@/model/sheetFit'

const corners: Corners = [[20, 12], [78, 18], [84, 90], [14, 84]], flat: Paper = { corners, ratio: 0.7 }
/** A sheet whose edges are waves. */
const at = paperMap(flat)!, wave = paperFrom((u, v) => at(u + 0.02 * Math.sin(v * 6), v + 0.03 * Math.sin(u * 5)))!, bent: Paper = { ...wave, ratio: 0.7 }
const near = (a: XY, b: XY, digits = 1) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits))

describe('Ein Blatt Papier in einem Foto', () => {
  it('ist an jeder Stelle bekannt, auch gewellt, hin und zurück', () => {
    const to = paperMap(bent)!, back = onPaper(bent)!
    for (const [u, v] of [[0, 0], [1, 1], [0.3, 0.6], [0.9, 0.1]] as XY[]) {
      near(to(u, v), at(u + 0.02 * Math.sin(v * 6), v + 0.03 * Math.sin(u * 5)))
      near(back(to(u, v)), [u, v], 3)
    }
    expect(packBend(readBend(bent.bend))).toBe(bent.bend)
  })

  it('hat seine wahre Form, auch schräg aufgenommen, und DIN A4 genau', () => {
    expect(paperSize(0.73)).toBe(A4)
    expect(paperSize(0.4)).toBe(0.4)
    // flat on a table, seen by a phone that is tilted by 35 degrees
    const f = 0.62 * 100 * Math.SQRT2, tilt = (35 * Math.PI) / 180
    const seen = ([[-1, -1], [1, -1], [1, 1], [-1, 1]] as XY[]).map(([x, y]): XY => {
      const X = x * 20 * A4, Y = y * 20 * Math.cos(tilt), Z = 100 + y * 20 * Math.sin(tilt)
      return [50 + (X * f) / Z, 50 + (Y * f) / Z]
    }) as Corners
    expect(ratioOf({ corners: seen }, 100, 100)).toBe(A4)
    expect(isSheet(seen)).toBe(true)
    expect(isSheet([seen[0], seen[2], seen[1], seen[3]])).toBe(false)
  })

  it('wird von Hand gezogen und gedreht', () => {
    for (const h of [HANDLES.find(isCorner)!, HANDLES.find((h) => !isCorner(h))!]) near(paperMap(pull(bent, h, [33, 22]))!(h.u, h.v), [33, 22])
    const turned = turnPaper(bent, 1)
    expect(turned.ratio).toBeCloseTo(1 / 0.7, 4)
    near(paperMap(turned)!(1, 0), paperMap(bent)!(0, 0))
    expect(turnPaper(turned, -1).corners).toEqual(bent.corners)
  })

  it('dreht sich mit dem Foto mit und bleibt dasselbe Blatt', () => {
    const m = { id: 'a', w: 300, h: 400, links: [], props: { paper: bent, edits: { turn: 90 } } } as unknown as Media, shown = asShown(m)
    expect(shown.props.paper!.corners[0]).toEqual([100 - bent.corners[0][1], bent.corners[0][0]])
    expect(asStored({ by: '', props: { paper: shown.props.paper } }, m).props!.paper!.corners).toEqual(bent.corners)
    expect(onlyFound({ by: '', props: { paper: { ...flat, auto: true }, paperBy: 1 } })).toBe(true)
    expect(onlyFound({ by: '', props: { paper: flat, paperBy: 1 } })).toBe(false)
    expect(onlyFound({ by: '', props: { paper: null, paperBy: 1, paperOff: true } })).toBe(false)
  })

  it('trägt seine Zeilen gerade', () => {
    const a = at(0.2, 0.5), b = at(0.8, 0.5), photo = 0.75, long = Math.hypot(b[0] - a[0], (b[1] - a[1]) / photo), degrees = (Math.atan2((b[1] - a[1]) / photo, b[0] - a[0]) * 180) / Math.PI
    const mid: XY = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
    const [line, off] = linesOnPaper([{ text: 'Summe', at: [mid[0] - long / 2, mid[1] - 1, long, 2], tilt: [degrees, long, 2] }, { text: 'Tisch', at: [0, 0, 5, 2] }], flat, photo)
    expect(Math.abs(line.tilt![0])).toBeLessThan(2)
    expect(line.at![2]).toBeGreaterThan(50)
    expect(off.at).toBeUndefined()
  })

  it('wird weiß mit schwarzer Schrift, ohne Schatten, und behält Farben', () => {
    const w = 400, h = 560, data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      // darker to one side, with a shadow over the lower half
      const light = (1 - (x / w) * 0.4) * (y > h / 2 ? 0.7 : 1), word = y % 40 < 5 && x > 40 && x < 360 && x % 18 < 12, red = y > 400
      const ink = word ? (red ? [190, 30, 40] : [40, 40, 45]) : [235, 225, 205]
      data.set([...ink.map((c) => c * light), 255], (y * w + x) * 4)
    }
    const { data: out } = cleanPaper({ w, h, data })!, px = (x: number, y: number) => [...out.slice((y * w + x) * 4, (y * w + x) * 4 + 3)]
    for (const [x, y] of [[20, 20], [380, 20], [380, 540], [200, 300]]) expect(Math.min(...px(x, y))).toBeGreaterThan(245)
    expect(Math.max(...px(96, 122))).toBeLessThan(60)
    const [r, g, b] = px(96, 442)
    expect(r - Math.max(g, b)).toBeGreaterThan(80)
  })

  it('wird in seiner Form gezeichnet, ohne was darum herum liegt', () => {
    const w = 200, h = 200, data = new Uint8ClampedArray(w * h * 4), on = onPaper(bent)!
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const [u, v] = on([((x + 0.5) / w) * 100, ((y + 0.5) / h) * 100]), inside = u > 0 && u < 1 && v > 0 && v < 1
      data.set(inside ? [250, 250, 250, 255] : [0, 0, 0, 255], (y * w + x) * 4)
    }
    const size = paperPixels(bent, w, h, 20_000)!, out = drawPaper({ w, h, data }, bent, size.w, size.h)!
    expect(size.w / size.h).toBeCloseTo(0.7, 1)
    let dark = 0
    for (let i = 0; i < out.data.length; i += 4) if (out.data[i] < 128) dark++
    expect(dark / (size.w * size.h)).toBeLessThan(0.02)
  })
})
