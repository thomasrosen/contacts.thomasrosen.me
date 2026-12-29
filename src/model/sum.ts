/*
 * The checksum (SHA-256, hex) of a file. The browser can only make it of something that is in
 * memory as a whole, and a video has hundreds of megabytes: a larger one is read piece by piece.
 */

/** up to this at once: much faster, and not much memory */
const AT_ONCE = 16_000_000
/** so small that the page can draw in between (about 10 ms) */
const PIECE = 2_000_000

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, '0')).join('')

export async function sumOf(file: Blob, atOnce = AT_ONCE): Promise<string> {
  if (file.size <= atOnce) return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', await file.arrayBuffer())))
  const { sha256 } = await import('@noble/hashes/sha2.js'), sum = sha256.create()
  for (let at = 0; at < file.size; at += PIECE) sum.update(new Uint8Array(await file.slice(at, at + PIECE).arrayBuffer()))
  return hex(sum.digest())
}
