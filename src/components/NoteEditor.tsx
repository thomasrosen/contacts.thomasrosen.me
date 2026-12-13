import { markdown } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, Prec, type Range } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { useEffect, useRef } from 'react'
import { yCollab, ySyncAnnotation, yUndoManagerKeymap } from 'y-codemirror.next'
import * as Y from 'yjs'
import { useApp } from '@/context'
import { enterField, leaveField } from '@/hooks/useFieldPresence'

/**
 * A note: plain text in a Y.Text, edited by several people at once (merged character by
 * character), with everyone's cursor and name shown. Markdown is stored as typed; only bold and
 * italic are displayed, their `*` markers stay visible (dimmed) and editable.
 */
export function NoteEditor({
  ytext,
  field,
  placeholder,
  autoFocusEnd,
  onBeforeLocalEdit,
}: {
  ytext: Y.Text
  /** id of this field for "who is where" (the prop id) */
  field: string
  placeholder?: string
  autoFocusEnd?: boolean
  /** called before a local edit is applied, with the text before it (history snapshot) */
  onBeforeLocalEdit?: (previous: string) => void
}) {
  const { provider } = useApp()
  const host = useRef<HTMLDivElement>(null)
  const beforeEdit = useRef(onBeforeLocalEdit)
  useEffect(() => {
    beforeEdit.current = onBeforeLocalEdit
  })
  const autoFocus = useRef(autoFocusEnd)

  useEffect(() => {
    const aw = provider.awareness
    const undoManager = new Y.UndoManager(ytext)
    const view = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: ytext.toString(),
        extensions: [
          Prec.high(keymap.of([...markKeymap, ...yUndoManagerKeymap])),
          yCollab(ytext, aw, { undoManager }),
          markdown({ addKeymap: false, extensions: { remove: UNUSED_MARKDOWN } }),
          emphasis,
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': placeholder ?? 'Notiz' }),
          placeholder ? placeholderExt(placeholder) : [],
          theme,
          EditorView.updateListener.of((u: ViewUpdate) => {
            if (u.docChanged && !u.transactions.some((tr) => tr.annotation(ySyncAnnotation))) beforeEdit.current?.(u.startState.doc.toString())
            if (u.focusChanged) {
              if (u.view.hasFocus) enterField(aw, field)
              else {
                leaveField(aw, field)
                // y-codemirror keeps the last cursor after leaving the editor: remove it
                if (aw.getLocalState()?.cursor) aw.setLocalStateField('cursor', null)
              }
            }
          }),
        ],
      }),
    })
    if (autoFocus.current) {
      view.focus()
      view.dispatch({ selection: { anchor: view.state.doc.length } })
    }
    return () => {
      if (view.hasFocus) {
        leaveField(aw, field)
        aw.setLocalStateField('cursor', null)
      }
      view.destroy()
      undoManager.destroy()
    }
  }, [ytext, provider, field, placeholder])

  return <div ref={host} className="min-w-0 flex-1" />
}

/** block syntax that would hide bold/italic in a plain note (indented or fenced code, HTML) */
const UNUSED_MARKDOWN = ['IndentedCode', 'FencedCode', 'HTMLBlock', 'HTMLTag', 'InlineCode', 'LinkReference']

const bold = Decoration.mark({ class: 'cm-md-strong' })
const italic = Decoration.mark({ class: 'cm-md-em' })
const mark = Decoration.mark({ class: 'cm-md-mark' })

function emphasisDecorations(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = []
  const tree = syntaxTree(view.state)
  for (const { from, to } of view.visibleRanges)
    tree.iterate({
      from,
      to,
      enter: (n) => {
        if (n.name === 'StrongEmphasis') out.push(bold.range(n.from, n.to))
        else if (n.name === 'Emphasis') out.push(italic.range(n.from, n.to))
        else if (n.name === 'EmphasisMark') out.push(mark.range(n.from, n.to))
      },
    })
  return Decoration.set(out, true)
}

/** bold and italic only; nothing else of Markdown is styled */
const emphasis = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = emphasisDecorations(view)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = emphasisDecorations(u.view)
    }
  },
  { decorations: (v) => v.decorations },
)

/** number of `*` right before / after a position */
const starsBefore = (s: EditorState, pos: number) => {
  let n = 0
  while (pos - n > 0 && s.sliceDoc(pos - n - 1, pos - n) === '*') n++
  return n
}
const starsAfter = (s: EditorState, pos: number) => {
  let n = 0
  while (pos + n < s.doc.length && s.sliceDoc(pos + n, pos + n + 1) === '*') n++
  return n
}
/** does a run of n stars contain this marker (`*` italic, `**` bold; `***` is both) */
const has = (n: number, len: number) => (len === 1 ? n === 1 || n >= 3 : n >= 2)

/** ⌘B / ⌘I: wrap the selection in `**` / `*`, or unwrap it if it already is */
function toggleMark(m: '**' | '*') {
  const len = m.length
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
        if (has(starsBefore(s, from), len) && has(starsAfter(s, to), len))
          return {
            changes: [
              { from: from - len, to: from },
              { from: to, to: to + len },
            ],
            range: EditorSelection.range(from - len, to - len),
          }
        // selection includes the markers: remove them
        const lead = starsAfter(s, from)
        const trail = starsBefore(s, to)
        if (inner.length >= 2 * len + 1 && has(Math.min(lead, inner.length), len) && has(trail, len))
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

const markKeymap = [
  { key: 'Mod-b', run: toggleMark('**') },
  { key: 'Mod-i', run: toggleMark('*') },
]

const theme = EditorView.theme({
  '&': { fontSize: '0.875rem', lineHeight: '1.25rem', background: 'transparent', overflow: 'visible' },
  '&.cm-focused': { outline: 'none' },
  // names of others above their cursor may stick out above the first line
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0.5rem 0', minHeight: '3rem', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'var(--muted-foreground)', opacity: 0.6 },
  '.cm-md-strong': { fontWeight: '600' },
  '.cm-md-em': { fontStyle: 'italic' },
  // the markers stay upright, so `*` don't lean into the neighbouring word
  '.cm-md-mark': { opacity: 0.6, fontStyle: 'normal', fontWeight: 'normal' },
  // others' cursors: always show who it is, in the app's font
  '.cm-ySelectionCaret': { borderLeftWidth: '2px', borderRightWidth: '0', marginRight: '0' },
  '.cm-ySelectionCaretDot': { display: 'none' },
  '.cm-ySelectionInfo': {
    opacity: 1,
    top: '-1.35em',
    left: '-2px',
    fontFamily: 'inherit',
    fontSize: '10px',
    fontWeight: '600',
    lineHeight: '1.4',
    padding: '0 4px',
    borderRadius: '4px 4px 4px 0',
    maxWidth: '12em',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    pointerEvents: 'none',
  },
})
