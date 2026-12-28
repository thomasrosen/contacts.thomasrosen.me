import { describe, expect, it } from 'vitest'
import { colouring, readColour, TINTS, type GlassTint } from '@/components/glass/tint'

type M = number[][]
const by = (m: M, c: number[]) => m.map((row) => row.reduce((sum, v, i) => sum + v * c[i], 0))
// the matrices of the filter effects specification
const sepia: M = [[0.393, 0.769, 0.189], [0.349, 0.686, 0.168], [0.272, 0.534, 0.131]]
const saturate = (s: number): M => [[0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s], [0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s]]
const turn = (deg: number): M => {
  const c = Math.cos((deg * Math.PI) / 180), s = Math.sin((deg * Math.PI) / 180)
  return [[0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928], [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283], [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072]]
}

describe('coloured glass', () => {
  it('turns grey into exactly the colour that was asked for, without a step that is cut off', () => {
    for (const tint of [...Object.keys(TINTS), '#0000ff', '#00ff00', '#00b3a4', '#fff', '#777777', 'rgb(255 105 180)', 'rgb(12, 34, 56)'] as GlassTint[]) {
      const colour = readColour(tint), f = colouring(colour, 0.7)
      for (const grey of [0.3, 0.7]) {
        const steps = [[grey, grey, grey].map((v) => v * f.dim)]
        for (const m of [sepia, turn(f.turn), saturate(f.strength)]) steps.push(by(m, steps.at(-1)!))
        expect(Math.max(...steps.flat()), tint).toBeLessThan(1.02)
        expect(Math.min(...steps.flat()), tint).toBeGreaterThan(-0.02)
        steps.at(-1)!.forEach((v, i) => expect(v * f.light, tint).toBeCloseTo(grey * colour[i], 1.6))
      }
    }
  })
  it('reads hex and rgb', () => {
    expect(readColour('#f00')).toEqual([1, 0, 0])
    expect(readColour('rgb(0, 255, 0)')).toEqual([0, 1, 0])
    expect(readColour('rgb(0% 0% 100% / 50%)')).toEqual([0, 0, 1])
  })
})
