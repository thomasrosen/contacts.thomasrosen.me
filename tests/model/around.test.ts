import { describe, expect, it } from 'vitest'
import { fitsIn, roomOf, seeded, spotsAround, type Room } from '../../src/model/around'

const ROOM: Room = { face: 128, ring: 18, gap: 14, above: 96, below: 76, text: 240, half: 640, loose: 28 }
const SIZES = [68, 68, 68, 68, 68, 46, 46, 68, 46, 68, 46, 46, 46, 46, 46, 46, 46, 46]

describe('what stands around the picture of a page', () => {
  it('is at the same places every time, and elsewhere for somebody else', () => {
    expect(spotsAround('k7Rm2xP', SIZES, ROOM)).toEqual(spotsAround('k7Rm2xP', SIZES, ROOM))
    expect(spotsAround('k7Rm2xP', SIZES, ROOM)).not.toEqual(spotsAround('p3Xw9Lq', SIZES, ROOM))
    expect(seeded('a')()).toBe(seeded('a')())
  })

  it('has a place for all of them, none on another', () => {
    for (const seed of ['k7Rm2xP', 'p3Xw9Lq', 'a', 'b', 'c']) {
      const spots = spotsAround(seed, SIZES, ROOM)
      expect(spots).toHaveLength(SIZES.length)
      for (const [i, a] of spots.entries())
        for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual((a.size + b.size) / 2 + ROOM.gap)
    }
  })

  it('leaves the picture free all around, and the name with everything below it', () => {
    const r = ROOM.face / 2
    for (const seed of ['k7Rm2xP', 'p3Xw9Lq', 'a', 'b', 'c'])
      for (const s of spotsAround(seed, SIZES, ROOM)) {
        expect(Math.hypot(s.x, s.y)).toBeGreaterThanOrEqual(r + ROOM.ring + s.size / 2)
        // beside the name, or above it
        if (Math.abs(s.x) < ROOM.text) expect(s.y + s.size / 2).toBeLessThanOrEqual(r)
        expect(s.y + s.size / 2).toBeLessThanOrEqual(r + ROOM.below)
        expect(s.size / 2 - s.y).toBeLessThanOrEqual(r + ROOM.above)
      }
  })

  it('keeps the first ones where they are when the page gets narrow, and drops those further out', () => {
    const spots = spotsAround('k7Rm2xP', SIZES, ROOM)
    const wide = spots.filter((s) => fitsIn(s, 1100)), narrow = spots.filter((s) => fitsIn(s, 600))
    expect(wide).toHaveLength(SIZES.length)
    expect(narrow.length).toBeGreaterThan(4)
    expect(narrow.length).toBeLessThan(wide.length)
    expect(spots.slice(0, 4).every((s) => narrow.includes(s))).toBe(true)
    expect(roomOf(narrow, ROOM.face).above).toBeLessThanOrEqual(ROOM.above)
  })

  it('stands beside and above the picture only where the page is tight', () => {
    const tight: Room = { face: 128, ring: 12, gap: 11, above: 88, below: 0, text: 240, half: 182, loose: 12 }
    const spots = spotsAround('k7Rm2xP', SIZES.slice(0, 12).map((s) => (s > 50 ? 50 : 36)), tight)
    expect(spots.length).toBeGreaterThanOrEqual(8)
    for (const s of spots) expect(s.y + s.size / 2).toBeLessThanOrEqual(64)
    expect(spots.every((s) => fitsIn(s, 390))).toBe(true)
  })
})
