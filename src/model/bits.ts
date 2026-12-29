/* Fingerprints as they are compared: bits in numbers of 32, kept as base64. */

export function wordsOf(print: string): Uint32Array {
  const bytes = Uint8Array.from(atob(print), (c) => c.charCodeAt(0))
  return new Uint32Array(bytes.buffer, 0, bytes.length >> 2)
}
export function ones(x: number): number {
  x -= (x >>> 1) & 0x55555555
  x = (x & 0x33333333) + ((x >>> 2) & 0x33333333)
  return Math.imul((x + (x >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
}
/** In how many bits they differ. */
export function differ(a: Uint32Array, b: Uint32Array): number {
  let n = 0
  for (let i = 0; i < a.length; i++) n += ones(a[i] ^ b[i])
  return n
}
