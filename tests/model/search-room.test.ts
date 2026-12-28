import { expect, it } from 'vitest'
import { roomAbove } from '@/hooks/useSearchPlace'

// measured on an iPhone: 875 high, 62 of it status bar, the bar ends 34 above the bottom
it('What is found reaches from the bar to the status bar, with and without the keyboard', () => {
  const top = 62 + 8
  expect(roomAbove({ frame: { top: 0, bottom: 875 }, bottom: 841, lift: 0, row: 48, safeTop: 62 })).toBe(841 - 48 - 8 - top)
  // iOS pushed the app up by 370 for the keyboard
  expect(roomAbove({ frame: { top: -370, bottom: 505 }, bottom: 471, lift: 0, row: 48, safeTop: 62, seen: 505 })).toBe(471 - 48 - 8 - top)
  // or did not, and the bar was lifted
  expect(roomAbove({ frame: { top: 0, bottom: 875 }, bottom: 841, lift: -344, row: 48, safeTop: 62, seen: 505 })).toBe(505 - 8 - 48 - 8 - top)
})
