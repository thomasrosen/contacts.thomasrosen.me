import { tr } from '@/i18n'
import { EditorState, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap } from '@codemirror/commands'
import { useEffect, useImperativeHandle, useRef } from 'react'
import { touch, type MarkLook } from './marks'

export type EditorMark = { from: number; to: number; look: MarkLook; /** what stands before it (signOf) */ sign?: string }
export type EditorHandle = {
  /** where letters stand on the screen */
  rect: (from: number, to: number) => DOMRect
  replace: (from: number, to: number, words: string) => void
  focus: () => void
}
type Props = {
  ref: React.Ref<EditorHandle>
  initial: string
  marks: EditorMark[]
  autoFocus: boolean
  /** what it is, to screen readers; none: a fact */
  label?: string
  /** pictures that were pasted; what else is pasted is text */
  onFiles?: (files: File[]) => void
  /** `move` says where a letter is now */
  onChange: (text: string, move: (pos: number, side: -1 | 1) => number, caret: number) => void
  /** words were marked, and the finger or the mouse is up again */
  onSelect: (span: { from: number; to: number }) => void
  /** a mark was clicked */
  onMark: (at: number) => void
  /** true: it did something */
  onEnter: () => void
  onEscape: () => void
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
            .flatMap(({ from, to, look, sign }) => [...(sign ? [Decoration.mark({ class: 'fact-no', attributes: { 'data-no': sign } }).range(from, to)] : []), Decoration.mark({ class: look.className, attributes: { ...look.data, 'data-at': String(from), title: look.title, style: Object.entries(look.style).map(([k, v]) => `${k}:${v}`).join(';') } }).range(from, to)]),
          true,
        )
    return next
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** Looks exactly like the fact it is for (factTextClass), only that one can write in it. */
const theme = EditorView.theme({
  '&': { background: 'transparent', overflow: 'visible' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
})

/** The sentence of a fact while it is changed. Loaded on demand (CodeMirror). */
export function FactEditor({ ref, initial, marks, autoFocus, label = tr('common.fact'), ...on }: Props) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView>(null)
  const calls = useRef(on)
  useEffect(() => {
    calls.current = on
  })
  const first = useRef({ initial, autoFocus, label })
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined, down = false
    const tell = () => {
      clearTimeout(timer)
      if (down) return
      timer = setTimeout(() => {
        const { from, to } = v.state.selection.main, words = v.state.sliceDoc(from, to)
        const start = from + words.length - words.trimStart().length, end = to - (words.length - words.trimEnd().length)
        if (end > start && v.hasFocus) calls.current.onSelect({ from: start, to: end })
      }, 350)
    }
    const up = () => {
      if (!down) return
      down = false
      tell()
    }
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
            { key: 'Escape', run: () => (calls.current.onEscape(), true) },
            ...historyKeymap,
            ...defaultKeymap,
          ]),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': first.current.label, autocapitalize: 'sentences', spellcheck: 'true' }),
          marksField,
          theme,
          EditorView.domEventHandlers({
            pointerdown: () => {
              down = true
              clearTimeout(timer)
            },
            click: (e) => {
              const at = (e.target as HTMLElement).closest?.('[data-at]')?.getAttribute('data-at')
              if (at && v.state.selection.main.empty) calls.current.onMark(Number(at))
            },
            paste: (e) => {
              const files = [...(e.clipboardData?.files ?? [])]
              if (!files.length || !calls.current.onFiles) return false
              calls.current.onFiles(files)
              return true
            },
            // its own way out, not that of what is around it
            keydown: (e) => void (e.key === 'Escape' && e.stopPropagation()),
          }),
          EditorView.updateListener.of((u) => {
            if (u.docChanged) {
              clearTimeout(timer)
              calls.current.onChange(u.state.doc.toString(), (pos, side) => u.changes.mapPos(pos, side), u.state.selection.main.head)
            } else if (u.selectionSet) tell()
          }),
        ],
      }),
    })
    view.current = v
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
    if (first.current.autoFocus) {
      v.focus()
      v.dispatch({ selection: { anchor: v.state.doc.length } })
    }
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      v.destroy()
    }
  }, [])
  const drawn = JSON.stringify(marks)
  useEffect(() => {
    view.current?.dispatch({ effects: setMarks.of(marks) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn])
  useImperativeHandle(ref, () => ({
    rect: (from, to) => {
      const v = view.current!, a = v.coordsAtPos(from, 1), b = v.coordsAtPos(to, -1), box = v.contentDOM.getBoundingClientRect()
      if (!a || !b) return box
      // over two lines: as wide as the sentence
      return a.top === b.top ? new DOMRect(a.left, a.top, b.right - a.left, a.bottom - a.top) : new DOMRect(box.left, a.top, box.width, b.bottom - a.top)
    },
    replace: (from, to, words) => view.current?.dispatch({ changes: { from, to, insert: words }, selection: { anchor: from + words.length } }),
    focus: () => view.current?.focus(),
  }))
  return <div ref={host} />
}
