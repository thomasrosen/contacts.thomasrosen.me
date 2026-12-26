/* How the numbers a model made of a photo are kept with it (photoLookRun.ts), for the search (photoMeaning.ts). */

/** Two numbers from -7 to 7 in a byte: 256 letters for a photo. */
export function packVector(v: ArrayLike<number>): string {
  let most = 0
  for (let i = 0; i < v.length; i++) most = Math.max(most, Math.abs(v[i]))
  const step = (i: number) => Math.round((v[i] / (most || 1)) * 7) + 7
  let out = ''
  for (let i = 0; i < v.length; i += 2) out += String.fromCharCode((step(i) << 4) | step(i + 1))
  return btoa(out)
}
/** As long as 1, whatever it was before. */
export function unpackVector(s: string): Float32Array {
  const bytes = atob(s), v = new Float32Array(bytes.length * 2)
  let sum = 0
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes.charCodeAt(i)
    v[i * 2] = (b >> 4) - 7
    v[i * 2 + 1] = (b & 15) - 7
    sum += v[i * 2] ** 2 + v[i * 2 + 1] ** 2
  }
  return v.map((x) => x / (Math.sqrt(sum) || 1))
}
