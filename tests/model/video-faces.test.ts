import { describe, expect, test } from 'vitest'
import { nearlySame } from '@/model/video'
import { onePerPerson, type Sighting } from '@/model/videoFaces'

/** Prints: how much two of them are alike is the angle between them. */
const print = (degrees: number) => Float32Array.of(Math.cos((degrees / 180) * Math.PI), Math.sin((degrees / 180) * Math.PI))
const seen = (at: number, degrees: number, q: number): Sighting => ({ face: { t: 'circle', x: 50, y: 50, r: 10, at }, print: print(degrees), q })
const when = (people: Sighting[]) => people.map((p) => p.face.at).sort((a, b) => a! - b!)

describe('who is in a video', () => {
  test('everybody once, where they are seen best', () => {
    expect(when(onePerPerson([[seen(0, 0, 20)], [seen(1, 10, 90)], [seen(2, 90, 50), seen(2, 5, 40)]]))).toEqual([1, 2])
  })
  test('two faces on one picture are two people, however much alike', () => {
    expect(onePerPerson([[seen(0, 0, 50), seen(0, 3, 50)]])).toHaveLength(2)
    expect(onePerPerson([[seen(0, 0, 50), seen(0, 3, 50)], [seen(1, 0, 50), seen(1, 3, 50)]])).toHaveLength(2)
  })
  test('two halves of one person come together when a later picture fits both', () => {
    expect(when(onePerPerson([[seen(0, 0, 10)], [seen(1, 100, 30)], [seen(2, 50, 20)]]))).toEqual([1])
  })
  test('nobody', () => {
    expect(onePerPerson([])).toEqual([])
  })
})

describe('pictures that are nearly the same', () => {
  const picture = (v: number, change: [number, number][] = []) => {
    const p = new Uint8ClampedArray(32 * 32 * 4).fill(v)
    for (const [i, to] of change) p.fill(to, i * 4, i * 4 + 4)
    return p
  }
  test('a little noise is no new picture', () => {
    expect(nearlySame(picture(100), picture(101, [[5, 108]]))).toBe(true)
  })
  test('something small that is new, or other light, is one', () => {
    expect(nearlySame(picture(100), picture(100, [[5, 160]]))).toBe(false)
    expect(nearlySame(picture(100), picture(110))).toBe(false)
  })
})
