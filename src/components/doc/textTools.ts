import { syntaxTree } from '@codemirror/language'
import { type ChangeSpec, EditorSelection, type EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { Bold, Heading, Heading2, Italic, List, ListOrdered, Quote, Type, type IconType } from '@/components/icons'
import { tr } from '@/i18n'
import { LETTER, type Pair, signsIn, uncut, wordsFrom } from './signs'

/** What can be done with the text one writes in: signs of Markdown that are put in and taken away. */

/**
 * ⌘B / ⌘I: the marked words become bold or italic, or stop being so; line by line, as Markdown wants
 * it. Whatever else has signs there (`[words](address)`) is taken as a whole, so that nothing crosses.
 */
export function toggleMark(is: 'strong' | 'em') {
  return (view: EditorView) => {
    const s = view.state, { main } = s.selection
    type Part = { a: number; b: number; pairs: Pair[]; on?: Pair }
    const parts: Part[] = []
    for (let n = s.doc.lineAt(main.from).number; !main.empty && n <= s.doc.lineAt(main.to).number; n++) {
      const line = s.doc.line(n), { pairs } = signsIn(s, line.from)
      let a = Math.max(main.from, wordsFrom(s, line.from)), b = Math.min(main.to, line.to)
      if (b <= a) continue
      const words = s.sliceDoc(a, b)
      a += words.length - words.trimStart().length
      b -= words.length - words.trimEnd().length
      if (b <= a) continue
      // signs that are marked too count as outside
      for (let p; (p = pairs.find((x) => (x.from <= a && x.start > a && x.end > a) || (x.end < b && x.to >= b && x.start < b))); ) {
        if (p.from <= a && p.start > a) a = p.start
        else b = p.end
      }
      ;[a, b] = uncut(pairs.filter((p) => p.is !== is), a, b)
      if (b > a) parts.push({ a, b, pairs, on: pairs.find((p) => p.is === is && p.start <= a && p.end >= b) })
    }
    if (!parts.length) {
      if (!main.empty) return true
      // nothing is marked: for what is typed next
      const sign = is === 'strong' ? '**' : '_'
      view.dispatch({ changes: { from: main.head, insert: sign + sign }, selection: { anchor: main.head + sign.length }, userEvent: 'format' })
      return true
    }
    const off = parts.every((p) => p.on), changes: ChangeSpec[] = []
    let from = Infinity, to = 0
    for (let { a, b, pairs, on } of parts) {
      if (off) {
        const sign = s.sliceDoc(on!.from, on!.start), before = s.sliceDoc(on!.start, a), after = s.sliceDoc(b, on!.end)
        // what is left of the words before and after keeps its signs; other signs right beside do not count as words
        const some = (x: number, y: number) => !!s.sliceDoc(x, y).trim() && !pairs.some((p) => (p.from === x && p.start >= y) || (p.end <= x && p.to === y))
        if (some(on!.start, a)) changes.push({ from: on!.start + before.trimEnd().length, insert: sign })
        else changes.push({ from: on!.from, to: on!.start })
        if (some(b, on!.end)) changes.push({ from: b + after.length - after.trimStart().length, insert: sign })
        else changes.push({ from: on!.end, to: on!.to })
      } else {
        // around all that is so already
        for (let p; (p = pairs.find((x) => x.is === is && x.from < b && x.to > a && (x.from < a || x.to > b))); ) (a = Math.min(a, p.from)), (b = Math.max(b, p.to))
        // right around other signs too, never between them and their words
        for (let p; (p = pairs.find((x) => x.is !== is && x.start === a && x.end === b && x.from < a)); ) (a = p.from), (b = p.to)
        for (const p of pairs) if (p.is === is && p.from >= a && p.to <= b) changes.push({ from: p.from, to: p.start }, { from: p.end, to: p.to })
        // inside a word only the star counts
        const sign = is === 'strong' ? '**' : LETTER.test(s.sliceDoc(Math.max(0, a - 1), a)) || LETTER.test(s.sliceDoc(b, b + 1)) ? '*' : '_'
        changes.push({ from: a, insert: sign }, { from: b, insert: sign })
      }
      from = Math.min(from, a)
      to = Math.max(to, b)
    }
    const set = s.changes(changes)
    view.dispatch({ changes: set, selection: EditorSelection.range(set.mapPos(from, 1), set.mapPos(to, -1)), scrollIntoView: true, userEvent: 'format' })
    return true
  }
}

const linesOf = ({ doc, selection }: EditorState) => {
  const { from, to } = selection.main, lines = []
  for (let i = doc.lineAt(from).number; i <= doc.lineAt(to).number; i++) lines.push(doc.line(i))
  // only the empty lines between others are left out
  return lines.length > 1 ? lines.filter((l) => l.text.trim()) : lines
}
/** What a line begins with: a heading, a list, a quote. */
const BEGINS = /^(#{1,6} |[-*+] |\d+[.)] |> ?)?/
/** Puts a sign before the line, or every marked one, instead of what stands there; or takes it away. */
const linePrefix = (sign: (n: number) => string, has: RegExp) => (view: EditorView) => {
  const lines = linesOf(view.state), on = lines.length > 0 && lines.every((l) => has.test(l.text))
  const changes = view.state.changes(lines.map((l, n) => ({ from: l.from, to: l.from + BEGINS.exec(l.text)![0].length, insert: on ? '' : sign(n) })))
  // the cursor stays behind the sign, also in a line that was empty
  view.dispatch({ changes, selection: view.state.selection.map(changes, 1), userEvent: 'input' })
  return true
}

const LINE = {
  title: /^# /,
  heading: /^#{2,6} /,
  list: /^[-*+] /,
  numbers: /^\d+[.)] /,
  quote: /^>/,
}
export type Tool = { key: string; label: string; icon: IconType; run: (view: EditorView) => boolean }
const list: Tool[] = [
  { key: 'list', label: tr('common.list'), icon: List, run: linePrefix(() => '- ', LINE.list) },
  { key: 'numbers', label: tr('textEditor.numbered'), icon: ListOrdered, run: linePrefix((n) => `${n + 1}. `, LINE.numbers) },
  { key: 'quote', label: tr('textEditor.quote'), icon: Quote, run: linePrefix(() => '> ', LINE.quote) },
]
/** With only a cursor: what the whole line is, called as in Apple's Notes. */
export const LINE_TOOLS: Tool[] = [
  { key: 'title', label: tr('common.title'), icon: Heading, run: linePrefix(() => '# ', LINE.title) },
  { key: 'heading', label: tr('textEditor.heading'), icon: Heading2, run: linePrefix(() => '## ', LINE.heading) },
  { key: 'body', label: tr('common.text'), icon: Type, run: linePrefix(() => '', /^(?!)/) },
  ...list,
]
/** With words that are marked. */
export const WORD_TOOLS: Tool[] = [{ key: 'bold', label: tr('textEditor.bold'), icon: Bold, run: toggleMark('strong') }, { key: 'italic', label: tr('textEditor.italic'), icon: Italic, run: toggleMark('em') }, ...list]

/** What the cursor stands in, or all the marked lines are. */
export function stylesAt(state: EditorState): string {
  const { from, to, empty } = state.selection.main, on = new Set<string>(), lines = linesOf(state).map((l) => l.text)
  // marked words are bold if they are from their first letter on
  for (let n: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(from, empty ? -1 : 1); n; n = n.parent) {
    if (n.to < to) continue
    if (n.name === 'StrongEmphasis') on.add('bold')
    if (n.name === 'Emphasis') on.add('italic')
  }
  for (const [key, has] of Object.entries(LINE)) if (lines.length && lines.every((l) => has.test(l))) on.add(key)
  if (!['title', 'heading', 'list', 'numbers', 'quote'].some((k) => on.has(k))) on.add('body')
  return [...on].join(' ')
}
