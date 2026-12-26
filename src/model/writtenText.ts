import * as Y from 'yjs'
import { docKind, type TextPart } from './media'

/*
 * Texts and simple tables (Markdown, plain text, CSV) are not kept as files: what they say stands
 * in the database as a text people edit together, with its earlier versions (worker/mediaText.ts).
 * Shared by the app and the server.
 */

/** the shared type inside such a document */
export const FIELD = 'text'
/** Longer ones stay files: a row of the database takes 2 MB. */
export const MAX_WRITTEN = 1_000_000

/** Whether what a file says can be kept as text. */
export const isPlain = (m: { name: string; mime: string }) => docKind(m) === 'text' || /\.(csv|tsv|tab)$/i.test(m.name) || (docKind(m) === 'table' && /^text\/(csv|tab-separated-values)/.test(m.mime))

/** The text of a file: UTF-8, UTF-16 with its mark, else what old Windows programs write. */
export function decode(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes)
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder('utf-16be').decode(bytes)
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes)
  } catch {
    return new TextDecoder('windows-1252').decode(bytes)
  }
}

/** Always the same number for the same file: whoever puts the same beginning into it makes the same change. */
const seedClient = (id: string) => parseInt(id.replace(/-/g, '').slice(0, 8), 16) >>> 1
export function seedUpdate(id: string, text: string) {
  const doc = new Y.Doc()
  doc.clientID = seedClient(id)
  doc.getText(FIELD).insert(0, text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'))
  const update = Y.encodeStateAsUpdate(doc)
  doc.destroy()
  return update
}
export function textIn(state: Uint8Array) {
  const doc = new Y.Doc()
  Y.applyUpdate(doc, state)
  const text = doc.getText(FIELD).toString()
  doc.destroy()
  return text
}

const two = (n: number) => String(n).padStart(2, '0')
/** "1:12", "1:02:03": how a second is written in a transcript. */
export function stampText(seconds: number) {
  const s = Math.max(0, Math.floor(seconds)), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}
/** A transcript as people read and write it: `[1:12 Anna] ...`, a paragraph for everybody who speaks. */
export function transcriptText(parts: TextPart[]) {
  const lines: TextPart[] = []
  for (const p of parts) {
    const last = lines.at(-1)
    // a new paragraph when somebody else speaks, or after a while
    if (last && last.speaker === p.speaker && (p.start === undefined || (last.start !== undefined && p.start - last.start < 60))) last.text += ` ${p.text.trim()}`
    else lines.push({ ...p, text: p.text.trim() })
  }
  return lines.map((l) => (l.start !== undefined ? `[${[stampText(l.start), l.speaker].filter(Boolean).join(' ')}] ${l.text}` : l.speaker ? `**${l.speaker}:** ${l.text}` : l.text)).join('\n\n')
}

/** An earlier text of a file, as it was until somebody else or somebody later went on with it. */
export type TextVersion = { n: number; at: number; by: string; text: string }

/*
 * A note inside a text stands somewhere else (comments.ts); in the text there is only a small sign
 * with its id: `%{c|a1b2c3}`. It moves along whatever is done with the text, also by another program
 * or an AI. Where the text leaves the app, what the note says stands in the sign too:
 * `%{c|a1b2c3|Says who?}`, with `\` before `}` and `\`, and `\n` for a new line. Until PR 221 the
 * sign was `<!--a1b2c3-->`; that is still understood.
 */
export const MARK = /(?:%\{c\||<!--)([a-z0-9]{6})(?:(?:\|((?:\\[^]|[^\\}])*))?\}|-->)/g
export const markText = (mark: string) => `%{c|${mark}}`
/** Without the sign of one note. */
export const withoutMark = (text: string, mark: string) => text.replace(MARK, (sign, id: string) => (id === mark ? '' : sign))
/** Where the sign of a note stands. */
export const findMark = (text: string, mark: string) => [...text.matchAll(MARK)].find((m) => m[1] === mark)
/** As it leaves the app: what each note says stands in its sign. */
export const marksOut = (text: string, says: (mark: string) => string | undefined) =>
  text.replace(MARK, (_, mark: string) => {
    const said = says(mark)
    return said ? `%{c|${mark}|${said.replace(/[\\}]/g, '\\$&').replace(/\n/g, '\\n')}}` : markText(mark)
  })
/** As it comes back: the signs alone, and what the notes in them said. */
export function marksIn(text: string) {
  const notes: { mark: string; text: string }[] = []
  const plain = text.replace(MARK, (_, mark: string, said?: string) => {
    if (said?.trim()) notes.push({ mark, text: said.replace(/\\([^])/g, (_, c: string) => (c === 'n' ? '\n' : c)) })
    return markText(mark)
  })
  return { text: plain, notes }
}
export const newMark = () => [...crypto.getRandomValues(new Uint8Array(6))].map((n) => 'abcdefghijkmnpqrstuvwxyz23456789'[n & 31]).join('')
export const withoutMarks = (text: string) => text.replace(MARK, '')

/** What has to be replaced so that one text becomes another; everything around it stays, and with it the cursors there. */
export function changeOf(was: string, now: string) {
  let from = 0, end = 0
  const most = Math.min(was.length, now.length)
  while (from < most && was[from] === now[from]) from++
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end++
  // not into the middle of an emoji
  if (from && /[\uD800-\uDBFF]/.test(was[from - 1])) from--
  if (end && /[\uDC00-\uDFFF]/.test(was[was.length - end])) end--
  return { from, to: was.length - end, insert: now.slice(from, now.length - end) }
}
/** The text with its signs for comments, changed to what somebody wrote who does not see them. */
export function keepMarks(raw: string, next: string) {
  const { from, to, insert } = changeOf(withoutMarks(raw), next)
  /** where a letter stands with the signs; `after`: also behind those standing there */
  const place = (n: number, after: boolean) => {
    let at = 0, left = n
    for (const m of raw.matchAll(MARK)) {
      if (m.index - at > left || (m.index - at === left && !after)) break
      left -= m.index - at
      at = m.index + m[0].length
    }
    return at + left
  }
  const a = place(from, true), b = Math.max(a, place(to, false))
  return raw.slice(0, a) + insert + raw.slice(b)
}
