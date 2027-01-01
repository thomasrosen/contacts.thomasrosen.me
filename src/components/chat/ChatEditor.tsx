import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { useEffect, useImperativeHandle, useRef } from 'react'
import { touch, type MarkLook } from '../facts/marks'

export type EditorMark = { from: number; to: number; look: MarkLook }
export type EditorHandle = { replace: (from: number, to: number, words: string) => void }
type Props = {
  ref: React.Ref<EditorHandle>
  initial: string
  marks: EditorMark[]
  autoFocus: boolean
  /** what it is, to screen readers */
  label: string
  /** pictures that were pasted; what else is pasted is text */
  onFiles: (files: File[]) => void
  onChange: (text: string) => void
  onEnter: () => void
}

const setMarks = StateEffect.define<EditorMark[]>()
const marksField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let next = set.map(tr.changes)
    for (const e of tr.effects)
      if (e.is(setMarks))
        next = Decoration.set(
          e.value
            .filter((m) => m.to <= tr.newDoc.length && m.to > m.from)
            .map(({ from, to, look }) => Decoration.mark({ class: look.className, attributes: { ...look.data, title: look.title, style: Object.entries(look.style).map(([k, v]) => `${k}:${v}`).join(';') } }).range(from, to)),
          true,
        )
    return next
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** Looks like the words around it. */
const theme = EditorView.theme({
  '&': { background: 'transparent', overflow: 'visible' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
})

/** The words of a message while they are written, with whoever is recognised in them marked. Loaded on demand (CodeMirror). Every other text is written in TextEditor.tsx. */
export function ChatEditor({ ref, initial, marks, autoFocus, label, ...on }: Props) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView>(null)
  const calls = useRef(on)
  useEffect(() => {
    calls.current = on
  })
  const first = useRef({ initial, autoFocus, label })
  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: first.current.initial,
        extensions: [
          history(),
          keymap.of([
            // where there is no Shift key, Enter is for a new line; the button is right there
            ...(touch() ? [] : [{ key: 'Enter', run: () => (calls.current.onEnter(), true) }]),
            { key: 'Mod-Enter', run: () => (calls.current.onEnter(), true) },
            { key: 'Escape', run: () => true },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': first.current.label, autocapitalize: 'sentences', spellcheck: 'true' }),
          marksField,
          theme,
          EditorView.domEventHandlers({
            paste: (e) => {
              const files = [...(e.clipboardData?.files ?? [])]
              if (!files.length) return false
              calls.current.onFiles(files)
              return true
            },
            // its own way out, not that of what is around it
            keydown: (e) => void (e.key === 'Escape' && e.stopPropagation()),
          }),
          EditorView.updateListener.of((u) => u.docChanged && calls.current.onChange(u.state.doc.toString())),
        ],
      }),
    })
    view.current = v
    if (first.current.autoFocus) {
      v.focus()
      v.dispatch({ selection: { anchor: v.state.doc.length } })
    }
    return () => v.destroy()
  }, [])
  const drawn = JSON.stringify(marks)
  useEffect(() => {
    view.current?.dispatch({ effects: setMarks.of(marks) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn])
  useImperativeHandle(ref, () => ({
    replace: (from, to, words) => view.current?.dispatch({ changes: { from, to, insert: words }, selection: { anchor: from + words.length } }),
  }))
  return <div ref={host} />
}
