import { expect, test } from 'vitest'
import { detail } from '@/model/headCheck'

const picture = (grey: (x: number, y: number) => number) => Uint8ClampedArray.from({ length: 64 * 64 * 4 }, (_, i) => grey(Math.floor(i / 4) % 64, Math.floor(i / 256)))

test('a blur has no detail, something with edges has', () => {
  expect(detail(picture(() => 90))).toBe(0)
  // one side lighter than the other, and nothing else
  expect(detail(picture((x) => 60 + x * 2))).toBeLessThan(0.18)
  expect(detail(picture((x, y) => (Math.floor(x / 3) + Math.floor(y / 3)) % 2 ? 60 : 160))).toBeGreaterThan(0.5)
})
test('noise in the dark is none', () => {
  expect(detail(picture((x, y) => 8 + ((x * 7 + y * 13) % 2)))).toBeLessThan(0.18)
})
