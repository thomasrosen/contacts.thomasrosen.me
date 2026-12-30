import type * as Y from 'yjs'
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
/** A sentence with mentions as it is read, and what they settle. Whoever is gone is only a word. */
export function readSource(doc: Y.Doc, source: string, file?: FindFile): Draft {
  const raw = source.replace(MARK, ''), found: { from: number; to: number; ids: string[] }[] = []
  let text = '', at = 0
  for (const m of mentionsIn(raw)) {
    const ids = m.ids.flatMap((id) => linkedNow(doc, id) || (file?.(id) ? mediaPage(id) : [])), words = m.words ?? m.ids.map((id) => linkedName(doc, id, file)).filter(Boolean).join(', ')
    text += raw.slice(at, m.from)
    if (ids.length && words) found.push({ from: text.length, to: text.length + words.length, ids })
    text += words
    at = m.to
  }
  return found.reduce((d, m) => linkWords(d, m, m.ids), newDraft(text + raw.slice(at)))
}

/** Where a letter stands after a change; `side`: whether something begins (1) or ends (-1) there. */
function mover(was: string, now: string) {
  const c = changeOf(was, now), by = c.insert.length - (c.to - c.from)
  return (p: number, side: -1 | 1) => (side === 1 ? (p >= c.to ? p + by : Math.min(p, c.from)) : p <= c.from ? p : p >= c.to ? p + by : c.from)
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
  const settled = next.fixed.map((s) => ({ ...s, ...(f.links.some((l) => l.many && l.words === next.text.slice(s.from, s.to)) ? { many: true } : {}) }))
  const d = trimmed({ text: next.text, fixed: settled, skip: off.filter((s) => !settled.some((x) => x.from < s.to && x.to > s.from)), on })
  const same = (a: Draft, b: Draft) => JSON.stringify(a.fixed.map((s) => [s.from, s.to, s.ids])) === JSON.stringify(b.fixed.map((s) => [s.from, s.to, s.ids]))
  if (d.text !== f.text) {
    // read first, see createFact
    const read = readDraft(doc, f.by, d, f)
    doc.transact(() => {
      setVal(doc, user, f.t, 'text', d.text)
      applyReading(doc, user, f.id, read, 'rules')
    })
  } else if (!same(before, next) || factPages(doc, f).join() !== [...pages].sort().join()) saveFact(doc, user, f, { ...d, fixed: [...d.fixed, ...old.fixed.filter((s) => ![...d.fixed, ...d.skip].some((x) => x.from < s.to && x.to > s.from))] })
  return val(f.t, 'text') === d.text
}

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
