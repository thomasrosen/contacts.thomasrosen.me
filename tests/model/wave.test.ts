import { expect, it } from 'vitest'
import { barsOf } from '@/model/wave'

it('draws a sound as bars, the loudest one full, and silence as nothing', () => {
  const sound = new Float32Array(400).map((_, i) => (i < 200 ? 0 : i < 300 ? 0.1 : -0.2))
  expect(barsOf(sound, 4)).toEqual([0, 0, 50, 100])
  expect(barsOf(new Float32Array(10), 4)).toEqual([0, 0, 0, 0])
})
