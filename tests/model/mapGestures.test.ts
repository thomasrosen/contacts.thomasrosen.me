import { expect, test } from 'vitest'
import { isMouseWheel } from '@/components/mapGestures'

const wheel = (deltaY: number, wheelDeltaY?: number, more: Partial<{ deltaX: number; deltaMode: number }> = {}) => ({ deltaX: 0, deltaY, deltaMode: 0, wheelDeltaY, ...more })

test('Ein Mausrad ist keines, wenn zwei Finger auf dem Trackpad scrollen', () => {
  // Mac, Windows, Windows with a scaled screen, Firefox
  for (const e of [wheel(4.000244140625, -12), wheel(-40.00244140625, 120), wheel(100, -120), wheel(66.666, -120), wheel(3, undefined, { deltaMode: 1 })]) expect(isMouseWheel(e)).toBe(true)
  for (const e of [wheel(1, -3), wheel(40, -120), wheel(-80, 240), wheel(0, 0, { deltaX: 7 }), wheel(40, -120, { deltaX: 3 })]) expect(isMouseWheel(e)).toBe(false)
})
