/*
 * Cutting a square out of a picture that is there as pixels, without a canvas: a server has none.
 */

export type Pixels = { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }
/** where a profile picture ends (see src/model/photos.ts) */
const MOST = 512

/** The square, turned clockwise, at most 512 px. Every new pixel is the average of those it is made of. */
export function cutPixels({ width: w, height: h, data }: Pixels, { x, y, side }: { x: number; y: number; side: number }, turn = 0): Pixels {
  const size = Math.max(1, Math.round(Math.min(MOST, side))), step = side / size
  const out = new Uint8ClampedArray(size * size * 4)
  const range = (from: number, end: number): [number, number] => {
    const a = Math.min(end - 1, Math.max(0, Math.round(from)))
    return [a, Math.min(end, Math.max(a + 1, Math.round(from + step)))]
  }
  for (let row = 0; row < size; row++)
    for (let col = 0; col < size; col++) {
      // where this one is in the picture before it was turned
      const [c, r] = turn === 90 ? [row, size - 1 - col] : turn === 180 ? [size - 1 - col, size - 1 - row] : turn === 270 ? [size - 1 - row, col] : [col, row]
      const [x0, x1] = range(x + c * step, w), [y0, y1] = range(y + r * step, h), n = (x1 - x0) * (y1 - y0)
      const sum = [0, 0, 0, 0]
      for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) for (let k = 0; k < 4; k++) sum[k] += data[(py * w + px) * 4 + k]
      for (let k = 0; k < 4; k++) out[(row * size + col) * 4 + k] = sum[k] / n
    }
  return { width: size, height: size, data: out }
}
