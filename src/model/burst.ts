/*
 * The number an iPhone gives all photos of one series (held down shutter): in Apple's own part of a photo's
 * data, which the reader for the rest leaves alone. The files stay as they are, the photos are one stack (stacks.ts).
 *
 * That part: "Apple iOS\0", two bytes, "MM", then a list of 12 bytes each: what it is, its kind, how
 * long, where. Places count from its beginning.
 */

const HEAD = 'Apple iOS\0'
const BURST = 0x000b, WORDS = 2

export function burstOf(note: Uint8Array): string | undefined {
  if (note.length < 18 || HEAD.split('').some((c, i) => note[i] !== c.charCodeAt(0))) return
  const view = new DataView(note.buffer, note.byteOffset, note.byteLength), n = view.getUint16(14)
  for (let i = 0, at = 16; i < n && at + 12 <= note.length; i++, at += 12) {
    if (view.getUint16(at) !== BURST || view.getUint16(at + 2) !== WORDS) continue
    const long = view.getUint32(at + 4), from = long > 4 ? view.getUint32(at + 8) : at + 8
    if (long > 100 || from + long > note.length) return
    return String.fromCharCode(...note.subarray(from, from + long)).split('\0')[0].trim() || undefined
  }
}
