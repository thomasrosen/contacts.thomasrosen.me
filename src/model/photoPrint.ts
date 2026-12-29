/*
 * The fingerprint of a picture (`props.dhash`): on a grid of 17 × 16 grey fields, for each whether the next
 * one is darker. The same picture gives nearly the same bits, whatever its size, format, light or colours
 * are; what is on it doesn't matter, that is what `seen.print` is for (photoLookRun.ts). It is made of the
 * smallest preview, so every device gets the same. Compared in stacks.ts.
 */

export const W = 17, H = 16
/** Two fields differ if one is that much brighter (of 255), */
const EDGE = 3
/** and with fewer of them a picture has nothing one could tell it by: fog, a black photo, an empty page. */
const EDGES = 0.2

/** What stands there instead. */
export const NO_PRINT = '-'

/** Of 17 × 16 pixels (RGBA). */
export function printOf(px: ArrayLike<number>): string {
  const grey = Array.from({ length: W * H }, (_, i) => px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114)
  const bytes = new Uint8Array((W - 1) * H / 8)
  let edges = 0, n = 0
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W - 1; x++, n++) {
      const off = grey[y * W + x] - grey[y * W + x + 1]
      if (Math.abs(off) >= EDGE) edges++
      if (off > 0) bytes[n >> 3] |= 1 << (n & 7)
    }
  return edges < EDGES * n ? NO_PRINT : btoa(String.fromCharCode(...bytes))
}
