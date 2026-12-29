import { expect, test } from 'vitest'
import { sumOf } from '@/model/sum'

test('a file read piece by piece has the same checksum as one read at once', async () => {
  // ends in the middle of a piece
  const file = new Blob([Uint8Array.from({ length: 5_000_123 }, (_, i) => (i * 31) % 251)])
  expect(await sumOf(file, 1000)).toBe(await sumOf(file))
})
