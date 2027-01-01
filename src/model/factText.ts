import type * as Y from 'yjs'
import type { Reading } from './factRead'
import { applyReading, draftOf, linkedName, linkedNow, linkWords, mediaIn, mediaPage, moveDraft, newDraft, pagesOf, readDraft, saveFact, trimmed, type Draft, type Fact } from './facts'
import { getThing, setVal, val } from './ops'
import { changeOf, MARK, mentionsIn, mentionText } from './writtenText'

/*
 * A fact as a text like every other one: its sentence, with whom its words mean as `@{ID|words}`
 * (writtenText.ts). That is what its document says (src/server/facts.ts) and what the API takes and
 * gives. What nobody confirmed yet stands there as plain words. Also runs on the server.
 */

/** The sentence with its mentions. */
export function factSource(f: Fact): string {
  let out = '', at = 0
  for (const l of f.links) {
    if (!l.words || l.at < at || !l.ids.length || l.guess || f.text.slice(l.at, l.at + l.words.length) !== l.words) continue
    out += f.text.slice(at, l.at) + mentionText(l.ids.map((id) => mediaIn(id) || id), l.words)
    at = l.at + l.words.length
  }
  return out + f.text.slice(at)
}
/** What a fact as a whole is connected with and a document can be linked with. */
export const factPages = (doc: Y.Doc, f: Fact) => [...new Set(pagesOf(f))].filter((id) => getThing(doc, id)).sort()

type FindFile = (id: string) => { name: string; props: { title?: string } } | undefined
type Part = { from: number; to: number }
/** Where words stand in a source; `mention`: with the sign that says whom they mean. */
export type Spot = Part & { mention?: true }
/** A sentence with mentions as it is read, and what they settle. Whoever is gone is only a word. `place`: where words of it stand in the source, a mention as a whole; undefined: nowhere in one piece. */
function readWith(doc: Y.Doc, source: string, file?: FindFile): { draft: Draft; place: (words: Part) => Spot | undefined } {
  const raw = source.replace(MARK, ''), found: (Part & { ids: string[] })[] = [], pieces: (Part & { at: number; end: number; mention?: true })[] = []
  let text = '', at = 0
  const plain = (to: number) => {
    if (to > at) pieces.push({ from: text.length, to: text.length + to - at, at, end: to })
    text += raw.slice(at, to)
  }
  for (const m of mentionsIn(raw)) {
    const ids = m.ids.flatMap((id) => linkedNow(doc, id) || (file?.(id) ? mediaPage(id) : [])), words = m.words ?? m.ids.map((id) => linkedName(doc, id, file)).filter(Boolean).join(', ')
    plain(m.from)
    if (ids.length && words) found.push({ from: text.length, to: text.length + words.length, ids })
    pieces.push({ from: text.length, to: text.length + words.length, at: m.from, end: m.to, mention: true })
    text += words
    at = m.to
  }
  plain(raw.length)
  // the signs of notes are not part of the sentence
  let cut = 0
  const signs = [...source.matchAll(MARK)].map((s) => ({ at: s.index - cut, n: (cut += s[0].length, s[0].length) }))
  const back = (p: number, end: boolean) => signs.reduce((x, s) => (s.at < p || (!end && s.at === p) ? x + s.n : x), p)
  return {
    draft: found.reduce((d, m) => linkWords(d, m, m.ids), newDraft(text)),
    place: ({ from, to }) => {
      const [p, more] = pieces.filter((x) => x.from < to && x.to > from)
      if (!p || more) return undefined
      return p.mention ? { from: back(p.at, false), to: back(p.end, true), mention: true } : { from: back(p.at + from - p.from, false), to: back(p.at + to - p.from, true) }
    },
  }
}
export const readSource = (doc: Y.Doc, source: string, file?: FindFile): Draft => readWith(doc, source, file).draft

/** Where a letter stands after a change; `side`: whether something begins (1) or ends (-1) there. */
function mover(was: string, now: string) {
  const c = changeOf(was, now), by = c.insert.length - (c.to - c.from)
  return (p: number, side: -1 | 1) => (side === 1 ? (p >= c.to ? p + by : Math.min(p, c.from)) : p <= c.from ? p : p >= c.to ? p + by : c.from)
}

const meets = (a: Part, b: Part) => a.from < b.to && a.to > b.from
/** Words that meant several people still do. */
const asMany = (f: Fact, text: string, fixed: Draft['fixed']) => fixed.map((s) => ({ ...s, ...(f.links.some((l) => l.many && l.words === text.slice(s.from, s.to)) ? { many: true } : {}) }))

/** What a fact says while its document is written in: read at once, before anything of it is kept. */
export function readWritten(doc: Y.Doc, f: Fact, source: string, file?: FindFile): { text: string; reading: Reading; place: (words: Part) => Spot | undefined } {
  const { draft: now, place } = readWith(doc, source, file), old = draftOf(doc, f), moved = moveDraft(old, now.text, mover(old.text, now.text))
  const settled = asMany(f, now.text, now.fixed), free = (s: Part) => !settled.some((x) => meets(x, s))
  return { text: now.text, place, reading: readDraft(doc, f.by, { text: now.text, fixed: [...settled, ...moved.fixed.filter(free)], skip: moved.skip.filter(free), on: old.on }, f) }
}

/**
 * Takes over what somebody wrote in the document of a fact. `was`: what the document said when both
 * were the same. Words that were connected there and are not any more stay that way. False: there is
 * no sentence, so nothing was changed.
 */
export function writeSource(doc: Y.Doc, user: string, f: Fact, was: string, now: string, pages: string[], file?: FindFile): boolean {
  const before = readSource(doc, was, file), next = readSource(doc, now, file)
  if (!next.text.trim()) return false
  const old = draftOf(doc, f)
  const off = [
    ...moveDraft({ ...before, skip: before.fixed, fixed: [] }, next.text, mover(before.text, next.text)).skip,
    ...moveDraft({ ...old, fixed: [] }, next.text, mover(old.text, next.text)).skip,
  ].map(({ from, to }) => ({ from, to }))
  // what a document can't be linked with stays
  const on = [...pages, ...old.on.filter((id) => !getThing(doc, id))]
  const settled = asMany(f, next.text, next.fixed)
  const d = trimmed({ text: next.text, fixed: settled, skip: off.filter((s) => !settled.some((x) => meets(x, s))), on })
  const samePages = factPages(doc, f).join() === [...pages].sort().join(), there = (s: Part) => f.links.find((l) => l.words && meets(s, { from: l.at, to: l.at + l.words.length }))
  // the page it was written on did it already, or the server
  if (d.text === f.text && samePages && d.skip.every((s) => !there(s)) && d.fixed.every((s) => ((l) => l && !l.guess && l.at === s.from && l.ids.join() === s.ids.join())(there(s)))) return true
  const same = (a: Draft, b: Draft) => JSON.stringify(a.fixed.map((s) => [s.from, s.to, s.ids])) === JSON.stringify(b.fixed.map((s) => [s.from, s.to, s.ids]))
  if (d.text !== f.text) {
    // read first, see createFact
    const read = readDraft(doc, f.by, d, f)
    doc.transact(() => {
      setVal(doc, user, f.t, 'text', d.text)
      applyReading(doc, user, f.id, read, 'rules')
    })
  } else if (!same(before, next) || !samePages) saveFact(doc, user, f, { ...d, fixed: [...d.fixed, ...old.fixed.filter((s) => ![...d.fixed, ...d.skip].some((x) => meets(x, s)))] }, false)
  return val(f.t, 'text') === d.text
}

/** Whether a document still says the sentence of the fact, whoever its words mean. */
export const sameSentence = (doc: Y.Doc, f: Fact, source: string, file?: FindFile) => trimmed(readSource(doc, source, file)).text === f.text

/** Another sentence for a document, with the signs of notes in it still at their words. */
export function keepNoteSigns(doc: Y.Doc, was: string, source: string, file?: FindFile): string {
  const signs = [...was.matchAll(MARK)]
  if (!signs.length) return source
  const move = mover(readSource(doc, was, file).text, readSource(doc, source, file).text)
  /** where a letter of the sentence stands in the source; behind a mention, never in it */
  const place = (to: number) => {
    let at = 0, shown = 0
    for (const m of mentionsIn(source)) {
      if (shown + m.from - at >= to) break
      shown += m.from - at + (m.words ?? '').length
      at = m.to
      if (shown >= to) return at
    }
    return at + to - shown
  }
  let out = source
  // from the end on, so that those before it still stand where they stood
  for (const s of signs.reverse()) {
    const at = place(move(readSource(doc, was.slice(0, s.index), file).text.length, -1))
    out = out.slice(0, at) + s[0] + out.slice(at)
  }
  return out
}
