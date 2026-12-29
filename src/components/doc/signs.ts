import { insertNewlineContinueMarkup } from '@codemirror/lang-markdown'
import { language, syntaxTree } from '@codemirror/language'
import { NodeType, Tree } from '@lezer/common'
import { type ChangeSpec, EditorSelection, EditorState, Prec, type Range, StateEffect, StateField, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, keymap, WidgetType } from '@codemirror/view'
import { frontEnd } from '@/model/guide'
import { mentionsOf } from './perText'

/*
 * A text is written as it looks when it is read: the signs of Markdown are there, but not to be
 * seen (`shownSigns` shows them all). So nobody can take care of them, and this does:
 *
 * - Signs around words (`**bold**`, `[words](address)`, `@{ID|words}`) come and go together. If only
 *   one side of bold or italic words was deleted, it is put back around what is left of them.
 * - Signs before a line (`# `, `> `, `- `) are never behind the cursor; Backspace takes them away first.
 * - Return in the middle of bold words makes two bold pieces.
 */

export const showSigns = StateEffect.define<boolean>()
/** Whether every sign can be seen, just as the text is kept. */
export const shownSigns = StateField.define<boolean>({ create: () => false, update: (now, t) => t.effects.reduce((v, e) => (e.is(showSigns) ? e.value : v), now) })

/** Words with signs on both sides: from … start, end … to. `keep`: what is left of the words keeps them. */
export type Pair = { from: number; start: number; end: number; to: number; keep?: boolean; /** what kind of signs */ is?: 'strong' | 'em'; href?: string; /** a space was just typed at the end of the words, where Markdown allows none */ loose?: boolean }
/** What stands before a line; `shown`: what is to be seen of it. */
export type Before = { from: number; to: number; shown?: 'bullet' | 'number' }
export type Signs = { pairs: Pair[]; before: Before[]; rules: { from: number; to: number }[] }

const LOOSE = [['strong', '**', /\*\*[^\s*][^*\n]*\s+$/], ['em', '_', /(?<![\p{L}\p{N}_])_[^\s_][^_\n]*\s+$/u]] as const
/** So much around a place is read when all that is before it has not been yet. */
const AROUND = 20_000
const near = new WeakMap<object, { from: number; to: number; tree: Tree }>()
/** What is Markdown between two places. In a very long text one may be there long before the parser is: then that piece is read on its own. */
export function treeAt(state: EditorState, from: number, to: number): Tree {
  const tree = syntaxTree(state), { doc } = state, parser = state.facet(language)?.parser
  if (!parser || tree.length >= to || doc.length < 10 * AROUND) return tree
  const known = near.get(doc)
  if (known && known.from <= from && known.to >= to) return known.tree
  // from the end of a paragraph on
  let line = doc.lineAt(Math.max(0, from - AROUND))
  while (line.from > 0 && line.to < from && line.text.trim()) line = doc.line(line.number + 1)
  const start = Math.min(line.from, from), end = Math.min(doc.length, to + AROUND)
  const own = new Tree(NodeType.none, [parser.parse(doc.sliceString(start, end))], [start], doc.length)
  near.set(doc, { from: start, to: end, tree: own })
  return own
}
/** The signs between two places, whole lines at least. */
export function signsIn(state: EditorState, a: number, b = a): Signs {
  const out: Signs = { pairs: [], before: [], rules: [] }, { doc } = state
  const from = doc.lineAt(a).from, to = doc.lineAt(b).to, space = (at: number) => (doc.sliceString(at, at + 1) === ' ' ? at + 1 : at)
  treeAt(state, from, to).iterate({
    from,
    to,
    enter: (n) => {
      if (n.name === 'StrongEmphasis' || n.name === 'Emphasis') {
        const { firstChild: x, lastChild: y } = n.node
        if (x && y && x.to <= y.from) out.pairs.push({ from: n.from, start: x.to, end: y.from, to: n.to, keep: true, is: n.name === 'Emphasis' ? 'em' : 'strong' })
      } else if (n.name === 'Link' || n.name === 'Image') {
        const [open, close] = n.node.getChildren('LinkMark'), url = n.node.getChild('URL')
        if (url && close && open.to < close.from) out.pairs.push({ from: n.from, start: open.to, end: close.from, to: n.to, href: doc.sliceString(url.from, url.to) })
      } else if (n.name === 'Autolink') {
        const url = n.node.getChild('URL')
        if (url) out.pairs.push({ from: n.from, start: url.from, end: url.to, to: n.to })
      } else if (n.name === 'Escape') out.pairs.push({ from: n.from, start: n.from + 1, end: n.to, to: n.to })
      // the first line of what a recipe says about itself is none
      else if (n.name === 'HorizontalRule') (n.from || !frontEnd(doc.sliceString(0, Math.min(doc.length, 5000)))) && out.rules.push({ from: n.from, to: n.to })
      else if (n.name === 'HeaderMark') {
        if (space(n.to) > n.to && n.node.parent?.from === n.from) out.before.push({ from: n.from, to: space(n.to) })
      } else if (n.name === 'QuoteMark') out.before.push({ from: n.from, to: space(n.to) })
      else if (n.name === 'ListMark' && space(n.to) > n.to) out.before.push({ from: n.from, to: space(n.to), shown: n.to - n.from > 1 ? 'number' : 'bullet' })
    },
  })
  const { main } = state.selection
  // a table has no such signs
  if (syntaxTree(state).length && main.empty && main.head >= from && main.head <= to) {
    const line = doc.lineAt(main.head), left = line.text.slice(0, main.head - line.from), right = line.text.slice(main.head - line.from)
    for (const [is, sign, words] of LOOSE) {
      const m = right.startsWith(sign) ? words.exec(left) : null, start = line.from + (m?.index ?? 0) + sign.length
      // not those of other words before and after
      if (m && !out.pairs.some((p) => p.from === main.head || p.to === start)) out.pairs.push({ from: line.from + m.index, start, end: main.head, to: main.head + sign.length, keep: true, is, loose: true })
    }
  }
  const text = doc.sliceString(from, to)
  // the words of a mention may go over lines before and after these
  const all = text.includes('@{') || text.includes('}') ? mentionsOf(doc) : []
  for (const m of all) if (m.words !== undefined && !m.shown && m.from <= to && m.to >= from) out.pairs.push({ from: m.from, start: m.start, end: m.end, to: m.to })
  return out
}
/** The same place, but all of whatever would be cut in two there. */
export function uncut(pairs: Pair[], a: number, b: number): [number, number] {
  for (let p; (p = pairs.find((x) => x.from < b && x.to > a && (a > x.start || b < x.end) && (a < x.start || b > x.end))); ) [a, b] = [Math.min(a, p.from), Math.max(b, p.to)]
  return [a, b]
}
/** Where the words of a line begin. */
export function wordsFrom(state: EditorState, at: number) {
  let { from } = state.doc.lineAt(at)
  const line = from
  for (const b of signsIn(state, at).before) if (b.from >= line && b.from <= state.doc.lineAt(at).to && !state.sliceDoc(from, b.from).trim()) from = b.to
  return from
}

const hidden = Decoration.replace({})
class Bullet extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const el = document.createElement('span')
    el.textContent = '•\u00a0'
    el.className = 'inline-block w-4 indent-0'
    return el
  }
  ignoreEvent() {
    return false
  }
}
class Rule extends WidgetType {
  eq() {
    return true
  }
  toDOM() {
    const el = document.createElement('span')
    el.className = 'inline-block h-px w-full bg-foreground/25 align-middle'
    return el
  }
  ignoreEvent() {
    return false
  }
}
const bullet = Decoration.replace({ widget: new Bullet() }), rule = Decoration.replace({ widget: new Rule() })
/** What hides the signs. */
export function hiding(state: EditorState, from: number, to: number): Range<Decoration>[] {
  const { pairs, before, rules } = signsIn(state, from, to), { main } = state.selection
  // an address on a line of its own can't be hidden
  const hide = (a: number, b: number) => (b > a && b <= state.doc.lineAt(a).to ? [hidden.range(a, b)] : [])
  return [
    ...pairs.flatMap((p) => [...hide(p.from, p.start), ...hide(p.end, p.to)]),
    ...before.flatMap((b) => (b.shown === 'number' ? [] : [(b.shown ? bullet : hidden).range(b.from, b.to)])),
    ...rules.filter((r) => main.head < r.from || main.head > r.to).map((r) => rule.range(r.from, r.to)),
  ]
}

const quiet = (state: EditorState) => !state.field(shownSigns, false)

export const LETTER = /[\p{L}\p{N}]/u
/** Puts right what a change did to signs nobody could see. */
function mend(tr: Transaction): { changes: ChangeSpec } | null {
  let a = Infinity, b = 0
  tr.changes.iterChangedRanges((from, to) => ((a = Math.min(a, from)), (b = Math.max(b, to))))
  if (a === Infinity) return null
  const hit = (x: number, y: number) => {
    let is = false
    if (y > x) tr.changes.iterChangedRanges((from, to) => (is ||= from < y && to > x))
    return is
  }
  const now = tr.newDoc, changes: ChangeSpec[] = [], was = tr.startState.doc, { head } = tr.newSelection.main
  const letter = (at: number) => at >= 0 && LETTER.test(now.sliceString(at, at + 1))
  for (const p of signsIn(tr.startState, a, b).pairs) {
    const before = hit(p.from, p.start), after = hit(p.end, p.to)
    if (before && after) continue
    // the signs that are still there, and the words between them
    const open = { from: tr.changes.mapPos(p.from, 1), to: tr.changes.mapPos(p.start, before ? 1 : -1) }, close = { from: tr.changes.mapPos(p.end, after ? -1 : 1), to: tr.changes.mapPos(p.to, -1) }
    if (before) open.from = open.to
    if (after) close.to = close.from
    const words = now.sliceString(open.to, close.from), empty = p.end > p.start && !words.trim()
    if (empty || ((before || after) && !p.keep)) {
      changes.push(...[open, close].filter((x) => x.to > x.from))
      continue
    }
    if (!p.keep || !words) continue
    // no space between a sign and its word, else it is none; at the end only as long as somebody writes there
    const lead = /^\s*/.exec(words)![0], trail = !after && head === close.from ? '' : /\s*$/.exec(words)![0]
    let [x, y] = [was.sliceString(p.from, p.start), was.sliceString(p.end, p.to)]
    // beside a letter an underscore is none either, but a star is
    const star = x === '_' && ((!lead && letter(open.from - 1)) || (!trail && letter(close.to)))
    if (star) x = y = '*'
    if (before || lead || star) changes.push({ from: open.from, to: open.to + lead.length, insert: lead + x })
    if (after || trail || star) changes.push({ from: close.from - trail.length, to: close.to, insert: y + trail })
  }
  return changes.length ? { changes } : null
}
/** The space at the end of bold words goes behind them, as soon as nobody goes on writing there. */
const settled = (state: EditorState): ChangeSpec[] =>
  signsIn(state, state.selection.main.head).pairs.flatMap((p) => {
    if (!p.loose) return []
    const words = state.sliceDoc(p.start, p.end), gap = words.slice(words.trimEnd().length)
    return [{ from: p.end - gap.length, to: p.end }, { from: p.to, insert: gap }]
  })

const filter = EditorState.transactionFilter.of((tr) => {
  if (!quiet(tr.startState)) return tr
  if (tr.docChanged) {
    const more = tr.isUserEvent('delete') || tr.isUserEvent('input') ? mend(tr) : null
    return more ? [tr, { ...more, sequential: true }] : tr
  }
  const { selection } = tr
  if (!selection) return tr
  const { main } = selection, gap = main.head === tr.startState.selection.main.head ? [] : settled(tr.startState)
  const at = main.empty && selection.ranges.length === 1 ? Math.max(main.head, wordsFrom(tr.startState, main.head)) : main.head
  if (!gap.length && at === main.head) return tr
  return [tr, ...(at === main.head ? [] : [{ selection: EditorSelection.cursor(at) }]), ...(gap.length ? [{ changes: gap, sequential: true }] : [])]
})

const letter = (s: string, last: boolean) => [...new Intl.Segmenter().segment(s)].at(last ? -1 : 0)?.segment ?? ''
/** What is one letter for the cursor and ends or begins there: a chip, the bubble of a note. */
const whole = (view: EditorView, at: number, side: 'from' | 'to') => {
  let hit: { from: number; to: number } | null = null
  for (const set of view.state.facet(EditorView.atomicRanges)) set(view).between(at, at, (from, to) => void (to > from && (side === 'from' ? from : to) === at && (hit = { from, to })))
  return hit as { from: number; to: number } | null
}
/** Backspace: the signs before the line go first; signs around words are passed over. */
const back = (view: EditorView) => {
  const { state } = view, { main } = state.selection
  if (!main.empty || !quiet(state)) return false
  const { pairs, before } = signsIn(state, main.head), first = before.find((b) => b.to === main.head)
  if (first) return view.dispatch({ changes: { from: first.from, to: first.to }, userEvent: 'delete.backward' }), true
  let at = main.head
  for (let p; (p = pairs.find((x) => (x.to === at && x.end < at) || (x.start === at && x.from < at))); ) at = p.to === at && p.end < at ? p.end : p.from
  const one = whole(view, at, 'to')
  if (at === main.head && !one) return false
  const line = state.doc.lineAt(at), last = one ? at - one.from : at === line.from ? Math.min(1, at) : letter(state.sliceDoc(line.from, at), true).length
  view.dispatch({ changes: { from: at - last, to: at }, selection: EditorSelection.cursor(at - last), scrollIntoView: true, userEvent: 'delete.backward' })
  return true
}
/** Delete: the same the other way; the next line comes without what stands before it. */
const del = (view: EditorView) => {
  const { state } = view, { main } = state.selection
  if (!main.empty || !quiet(state)) return false
  const { pairs } = signsIn(state, main.head)
  let at = main.head
  for (let p; (p = pairs.find((x) => (x.from === at && x.start > at) || (x.end === at && x.to > at))); ) at = p.from === at && p.start > at ? p.start : p.to
  const line = state.doc.lineAt(at), next = whole(view, at, 'from')?.to ?? (at === line.to ? (at < state.doc.length ? wordsFrom(state, at + 1) : at) : at + letter(state.sliceDoc(at, line.to), false).length)
  if (at === main.head && next <= at + 1) return false
  view.dispatch({ changes: { from: at, to: next }, userEvent: 'delete.forward' })
  return true
}
/** Return: bold words go on being bold in the next line, and nothing empty stays behind. */
const enter = (view: EditorView) => {
  const { state } = view, { main } = state.selection
  if (!main.empty || !quiet(state)) return false
  const pairs = signsIn(state, main.head).pairs.filter((p) => p.keep), gap = settled(state)
  if (!pairs.some((p) => p.start <= main.head && p.end >= main.head)) return false
  // at the end or the beginning of the words: out of them first
  let at = main.head
  for (let p; (p = pairs.find((x) => x.end === at || x.start === at)); ) at = p.end === at ? p.to : p.from
  const around = pairs.filter((p) => p.start < at && p.end > at)
  if (around.length) {
    const open = around.map((p) => state.sliceDoc(p.from, p.start)).join(''), close = [...around].reverse().map((p) => state.sliceDoc(p.end, p.to)).join('')
    // no space beside a sign, else it is none
    const from = at - /\s*$/.exec(state.sliceDoc(around.at(-1)!.start, at))![0].length, to = at + /^\s*/.exec(state.sliceDoc(at, around.at(-1)!.end))![0].length
    view.dispatch({ changes: { from, to, insert: close + open }, selection: { anchor: from + close.length } })
  } else view.dispatch({ changes: gap, selection: { anchor: at } })
  return insertNewlineContinueMarkup(view) || (view.dispatch(view.state.replaceSelection('\n'), { scrollIntoView: true, userEvent: 'input' }), true)
}
/** From the first letter of a line to the end of the one before. */
const left = (view: EditorView) => {
  const { state } = view, { main } = state.selection, line = state.doc.lineAt(main.head)
  if (!main.empty || !quiet(state) || main.head === line.from || main.head !== wordsFrom(state, main.head) || line.number === 1) return false
  view.dispatch({ selection: EditorSelection.cursor(line.from - 1), scrollIntoView: true, userEvent: 'select' })
  return true
}

/** Nobody writes any more: what was only allowed while writing is put right. */
const leave = EditorView.domEventHandlers({
  blur: (_, view) => {
    setTimeout(() => {
      const changes = view.dom.isConnected && !view.hasFocus && quiet(view.state) ? settled(view.state) : []
      if (changes.length) view.dispatch({ changes })
    })
  },
})
export const signs = [
  shownSigns,
  filter,
  leave,
  Prec.high(keymap.of([{ key: 'Backspace', run: back }, { key: 'Delete', run: del }, { key: 'Enter', run: enter }, ...['ArrowLeft', 'Alt-ArrowLeft', 'Ctrl-ArrowLeft'].map((key) => ({ key, run: left }))])),
]
