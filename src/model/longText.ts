/*
 * Long texts in pieces: a whole file of many megabytes is found by every word in it, but a row of
 * the database takes 2 MB, and no step should have to go through all of it at once.
 * Shared by the app and the server.
 */

/** What is read in a file is kept in pieces of about this length. */
export const PIECE = 100_000
/** So many letters of a file are searched. The server takes the same with all signs JSON puts around them. */
export const MOST_READ = 12_000_000

/** A text in pieces, best at the end of a line (that line break is left out: joined with one it is the same again), else beside a word. */
export function piecesOf(text: string, most = PIECE): string[] {
  const out: string[] = []
  let at = 0
  while (text.length - at > most) {
    const line = text.lastIndexOf('\n', at + most)
    if (line >= at) {
      out.push(text.slice(at, line))
      at = line + 1
      continue
    }
    let to = at + most
    while (to > at && /[\p{L}\p{N}\uD800-\uDFFF]/u.test(text[to])) to--
    // no end anywhere: only not in the middle of a letter
    if (to === at) to = at + most - (/[\uDC00-\uDFFF]/.test(text[at + most]) ? 1 : 0)
    out.push(text.slice(at, to))
    at = to
  }
  out.push(text.slice(at))
  return out
}

/** The first letters of what was read, without putting all of it together. */
export function beginning(parts: { text: string }[], most: number): string {
  let out = ''
  for (const p of parts) {
    if (out.length >= most) break
    out += (out && '\n') + p.text
  }
  return out.slice(0, most)
}
