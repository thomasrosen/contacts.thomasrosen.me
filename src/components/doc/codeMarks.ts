import type { EditorState } from '@codemirror/state'
import { Decoration, type DecorationSet, type EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { INKS, inksIn, type Language } from '@/model/codeInks'

/** The colours of JSON, YAML, code and the like, only where the page is right now (src/model/codeInks.ts). */

/** So far before what can be seen the rules begin, to know if that is inside of a comment. */
const BEFORE = 10_000
const MARKS = Object.fromEntries(Object.entries(INKS).map(([ink, look]) => [ink, Decoration.mark({ class: look, attributes: { 'data-ink': ink } })]))

function start({ doc }: EditorState, from: number) {
  const early = Math.max(0, from - BEFORE), line = doc.lineAt(early).from
  // in a line that never ends not from its beginning
  return early - line > BEFORE ? { at: early, within: true } : { at: line, within: false }
}

export const codeMarks = (language: Language) =>
  ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = this.look(view)
      }
      look({ state, visibleRanges }: EditorView) {
        return Decoration.set(
          visibleRanges.flatMap(({ from, to }) => {
            const { at, within } = start(state, from)
            return inksIn(state.sliceDoc(at, to), language, { later: at > 0, within }).flatMap((p) => (at + p.to > from ? [MARKS[p.ink].range(Math.max(from, at + p.from), at + p.to)] : []))
          }),
          true,
        )
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.viewportChanged) this.decorations = this.look(u.view)
      }
    },
    { decorations: (v) => v.decorations },
  )
