import { syntaxTree } from '@codemirror/language'
import { EditorSelection, type EditorState } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { Bold, Heading, Heading2, Italic, List, ListOrdered, Quote, Type, type IconType } from '@/components/icons'
import { tr } from '@/i18n'

/** What can be done with the text one writes in: signs of Markdown that are put in and taken away. */

/** number of `c` characters right before / after a position */
const runBefore = (s: EditorState, pos: number, c: string) => {
  let n = 0
  while (pos - n > 0 && s.sliceDoc(pos - n - 1, pos - n) === c) n++
  return n
}
const runAfter = (s: EditorState, pos: number, c: string) => {
  let n = 0
  while (pos + n < s.doc.length && s.sliceDoc(pos + n, pos + n + 1) === c) n++
  return n
}

/** ⌘B / ⌘I: wrap the selection in `**` (bold) / `_` (italic), or unwrap it if it already is */
export function toggleMark(m: '**' | '_') {
  const len = m.length
  const c = m[0]
  return (view: EditorView) => {
    const s = view.state
    view.dispatch(
      s.changeByRange((range) => {
        let { from, to } = range
        // markers must touch the text: leave surrounding spaces outside
        const text = s.sliceDoc(from, to)
        from += text.length - text.trimStart().length
        to -= text.length - text.trimEnd().length
        if (to < from) to = from
        const inner = s.sliceDoc(from, to)
        // markers right outside the selection: remove them
        if (runBefore(s, from, c) >= len && runAfter(s, to, c) >= len)
          return {
            changes: [
              { from: from - len, to: from },
              { from: to, to: to + len },
            ],
            range: EditorSelection.range(from - len, to - len),
          }
        // selection includes the markers: remove them
        if (inner.length >= 2 * len + 1 && runAfter(s, from, c) >= len && runBefore(s, to, c) >= len)
          return {
            changes: [
              { from, to: from + len },
              { from: to - len, to },
            ],
            range: EditorSelection.range(from, to - 2 * len),
          }
        return {
          changes: [
            { from, insert: m },
            { from: to, insert: m },
          ],
          range: EditorSelection.range(from + len, to + len),
        }
      }),
      { scrollIntoView: true, userEvent: 'input' },
    )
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
export const WORD_TOOLS: Tool[] = [{ key: 'bold', label: tr('textEditor.bold'), icon: Bold, run: toggleMark('**') }, { key: 'italic', label: tr('textEditor.italic'), icon: Italic, run: toggleMark('_') }, ...list]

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
