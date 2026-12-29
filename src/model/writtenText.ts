import * as Y from 'yjs'
import { isShortId } from './ids'
import { docKind, isCode, type TextPart } from './media'

/*
 * Texts and simple tables (Markdown, plain text, CSV) are not kept as files: what they say stands
 * in the database as a text people edit together, with its earlier versions (src/server/mediaText.ts).
 * Shared by the app and the server.
 */

/** the shared type inside such a document */
export const FIELD = 'text'
/** Longer ones stay files: a row of the database takes 2 MB. */
export const MAX_WRITTEN = 1_000_000

/** Whether what a file says can be kept as text. JSON, YAML and the like stay the files they are, unless they are said to be plain text. */
export const isPlain = (m: { name: string; mime: string }) => (docKind(m) === 'text' && (!isCode(m) || /^text\/plain/.test(m.mime))) || /\.(csv|tsv|tab)$/i.test(m.name) || (docKind(m) === 'table' && /^text\/(csv|tab-separated-values)/.test(m.mime))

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

/** What a file says, up to so many bytes (`cut`: there is more); null: it is no text. */
export function readPlain(bytes: Uint8Array, most = Infinity): { text: string; cut: boolean } | null {
  const cut = bytes.length > most, wide = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)
  if (cut) {
    let end = most
    // not in the middle of a letter
    if (wide) end -= end % 2
    else while (end > 0 && (bytes[end] & 0xc0) === 0x80) end--
    bytes = bytes.subarray(0, end)
  }
  if (!wide) {
    let odd = 0
    for (const b of bytes) {
      if (!b) return null
      if (b < 9 || (b > 13 && b < 32 && b !== 27)) odd++
    }
    if (odd * 200 > bytes.length) return null
  }
  return { text: decode(bytes), cut }
}

/** Always the same number for the same file: whoever puts the same beginning into it makes the same change. */
function seedClient(id: string) {
  // this must never change: devices with an older text would write its beginning a second time
  if (!isShortId(id)) return parseInt(id.replace(/-/g, '').slice(0, 8), 16) >>> 1
  let n = 0x811c9dc5
  for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 0x01000193)
  return n >>> 1
}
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
/** The second somebody typed as "1:12", "1:02:03" or "72"; undefined if it is none. */
export function stampSeconds(typed: string) {
  const parts = typed.trim().split(':')
  if (parts.length > 3 || !parts.every((p, i) => (i ? /^[0-5]?\d$/ : /^\d{1,6}$/).test(p))) return undefined
  return parts.reduce((s, p) => s * 60 + Number(p), 0)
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

/*
 * Whoever or whatever is mentioned in a text stands in it as `@{ID}`, or as `@{ID|words}` where
 * words of the text mean them; the words may go over several lines. Words that mean several people:
 * `@{ID,ID|her parents}`. With `\` before `|`, `}`, `,` and `\` where they belong to an ID or the words.
 * IDs are those of the address book and of files, places like `adr:locality\|DE\|Köln`, dates like
 * `date:…`. The same everywhere: in notes, documents and facts. By hand it can be written too.
 */
export const MENTION = /@\{((?:\\[^]|[^\\|}\n])+)(?:\|((?:\\[^]|[^\\}])*))?\}/g
const plainly = (s: string) => s.replace(/\\([^])/g, '$1')
const escaped = (s: string, what: RegExp) => s.replace(what, '\\$&')
export const mentionText = (ids: string[], words?: string) => `@{${ids.map((id) => escaped(id, /[\\|},]/g)).join(',')}${words === undefined ? '' : `|${escaped(words, /[\\|}]/g)}`}}`
export type MentionSign = { from: number; to: number; ids: string[]; /** as it reads; missing: only who is meant */ words?: string; /** where the words stand */ start: number; end: number }
/** Everybody and everything mentioned in a text. */
export function mentionsIn(text: string): MentionSign[] {
  return [...text.matchAll(MENTION)].map((m) => {
    const from = m.index, to = from + m[0].length, end = to - 1
    return { from, to, ids: (m[1].match(/(?:\\[^]|[^\\,])+/g) ?? []).map((x) => plainly(x).trim()).filter(Boolean), ...(m[2] === undefined ? {} : { words: plainly(m[2]) }), start: m[2] === undefined ? end : end - m[2].length, end }
  })
}
type Named = (id: string) => string
let named: Named = () => ''
/** What somebody or something mentioned is called now. */
export const nameMentions = (f: Named) => void (named = f)

/** What of a text is only a sign, and what is read there instead. `pair`: the same for all signs around and in the words of one mention. */
type Sign = { from: number; to: number; shown: string; pair?: number; opens?: boolean }
function signsIn(raw: string, name: Named): Sign[] {
  const out: Sign[] = []
  for (const m of raw.matchAll(MARK)) out.push({ from: m.index, to: m.index + m[0].length, shown: '' })
  mentionsIn(raw).forEach((m, pair) => {
    if (m.words === undefined) return void out.push({ from: m.from, to: m.to, shown: m.ids.map(name).filter(Boolean).join(', ') })
    out.push({ from: m.from, to: m.start, shown: '', pair, opens: true }, { from: m.end, to: m.to, shown: '', pair })
    for (let i = m.start; i < m.end; i++) if (raw[i] === '\\') out.push({ from: i, to: i + 2, shown: raw[++i], pair })
  })
  return out.sort((a, b) => a.from - b.from)
}
/** As it is read: without signs of notes, and with the names or words of whoever is mentioned. */
export function withoutMarks(text: string, name = named) {
  let out = '', at = 0
  for (const s of signsIn(text, name)) {
    // a note can't stand inside a mention, but somebody may have written it there
    if (s.from < at) continue
    out += text.slice(at, s.from) + s.shown
    at = s.to
  }
  return out + text.slice(at)
}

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
/** The text with its signs, changed to what somebody wrote who only sees it as it is read. */
export function keepMarks(raw: string, next: string, name = named): string {
  // changes in several lines are done one after the other, so that what is between them keeps its signs
  const was = withoutMarks(raw, name).split('\n'), now = next.split('\n'), lines = was.flatMap((l, i) => (l === now[i] ? [] : [i]))
  if (was.length === now.length && lines.length > 1) return lines.reduce((r, i) => keepMarks(r, was.map((l, j) => (j <= i ? now[j] : l)).join('\n'), name), raw)
  const change = changeOf(withoutMarks(raw, name), next), signs = signsIn(raw, name)
  let { insert } = change
  /** where a letter stands with the signs; `last`: behind those standing there. Cuts through a name: that is only text now. */
  const place = (n: number, last: boolean) => {
    let at = 0, left = n
    for (const s of signs) {
      if (s.from < at) continue
      const gap = s.from - at
      if (gap > left || (gap === left && (!last || s.shown || (s.opens && change.from === change.to)))) break
      left -= gap
      if (s.shown.length > left) {
        insert = last ? s.shown.slice(0, left) + insert : insert + s.shown.slice(left)
        return last ? s.from : s.to
      }
      left -= s.shown.length
      at = s.to
    }
    return at + left
  }
  const a = place(change.from, true), b = Math.max(a, place(change.to, false))
  const inside = mentionsIn(raw).find((m) => m.words !== undefined && a >= m.start && b <= m.end)
  if (inside) {
    // nothing is left of its words
    if (!insert && a === inside.start && b === inside.end) return raw.slice(0, inside.from) + raw.slice(inside.to)
    return raw.slice(0, a) + escaped(insert, /[\\|}]/g) + raw.slice(b)
  }
  // one end of a mention is gone: the other goes too, and nothing needs a backslash any more
  const gone = (s: Sign) => s.from >= a && s.to <= b
  const loose = signs.filter((s) => s.pair !== undefined && !gone(s) && signs.some((x) => x.pair === s.pair && !x.shown && gone(x)))
  let out = '', at = 0
  for (const s of [...loose, { from: a, to: b, shown: insert }].sort((x, y) => x.from - y.from)) {
    out += raw.slice(at, s.from) + s.shown
    at = Math.max(at, s.to)
  }
  return out + raw.slice(at)
}
/** Puts a mention in the place of words, as they are read (`@An`). */
export const putMention = (raw: string, from: number, to: number, ids: string[], words?: string) => {
  const shown = withoutMarks(raw)
  return keepMarks(raw, `${shown.slice(0, from)}\uE000${shown.slice(to)}`).replace('\uE000', () => mentionText(ids, words))
}
