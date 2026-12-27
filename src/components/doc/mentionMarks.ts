import { EditorSelection, EditorState, Prec, type Range, StateEffect } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { mentionsIn, type MentionSign } from '@/model/writtenText'
import type { MarkLook } from '../facts/marks'

/*
 * Mentions while a text is written: `@{ID}` is a chip, one letter for the cursor; of `@{ID|words}`
 * only the words are to be seen and can be written in like all others.
 */

type Look = MarkLook & { ids: string[]; words: string }
/** Pictures or names have come. */
export const redrawMentions = StateEffect.define<null>()
const styled = (style: Record<string, string>) => Object.entries(style).map(([k, v]) => `${k}:${v}`).join(';')

class Chip extends WidgetType {
  look: Look
  key: string
  constructor(look: Look) {
    super()
    this.look = look
    this.key = JSON.stringify(look)
  }
  eq(o: Chip) {
    return o.key === this.key
  }
  toDOM() {
    const el = document.createElement('span'), { className, title, data, style, words, ids } = this.look
    el.className = className
    el.title = title
    el.textContent = words
    el.setAttribute('role', 'link')
    el.dataset.mention = ids[0] ?? ''
    for (const [k, v] of Object.entries(data)) el.setAttribute(k, v)
    el.style.cssText = styled(style)
    return el
  }
  ignoreEvent() {
    return true
  }
}
const HIDDEN = Decoration.replace({})

function marks(state: EditorState, look: (m: MentionSign) => Look): DecorationSet {
  const out: Range<Decoration>[] = [], text = state.doc.toString()
  for (const m of mentionsIn(text)) {
    const l = look(m)
    if (m.words === undefined) out.push(Decoration.replace({ widget: new Chip(l) }).range(m.from, m.to))
    else {
      out.push(HIDDEN.range(m.from, m.start), HIDDEN.range(m.end, m.to))
      if (m.end > m.start) out.push(Decoration.mark({ class: l.className, attributes: { ...l.data, title: l.title, style: styled(l.style), 'data-mention': l.ids[0] ?? '' } }).range(m.start, m.end))
      for (let i = m.start; i < m.end; i++) if (text[i] === '\\') out.push(HIDDEN.range(i, ++i))
    }
  }
  return Decoration.set(out, true)
}

/** The mention a place in the text belongs to. */
export const mentionAt = (state: EditorState, from: number, to = from) => mentionsIn(state.doc.toString()).find((m) => m.from < to + (from === to ? 1 : 0) && m.to > from)

/** What is before and after the words goes together: when one is deleted the words stay, and nothing else. */
const together = EditorState.transactionFilter.of((tr) => {
  if (!tr.docChanged || !(tr.isUserEvent('delete') || tr.isUserEvent('input'))) return tr
  const hit = (a: number, b: number) => {
    let is = false
    tr.changes.iterChangedRanges((from, to) => (is ||= from < b && to > a))
    return is
  }
  const more: { from: number; to: number }[] = []
  for (const m of mentionsIn(tr.startState.doc.toString())) {
    if (m.words === undefined) continue
    const before = hit(m.from, m.start), after = hit(m.end, m.to), empty = m.end > m.start && tr.changes.mapPos(m.start, -1) === tr.changes.mapPos(m.end, 1)
    if (before === after && !(empty && !before)) continue
    for (const [gone, a, b] of [[before, m.from, m.start], [after, m.end, m.to]] as const) if (!gone) more.push({ from: tr.changes.mapPos(a, 1), to: tr.changes.mapPos(b, -1) })
  }
  return more.length ? [tr, { changes: more.filter((c) => c.to > c.from), sequential: true }] : tr
})
/** Right behind the words, Backspace takes their last letter. */
const back = (view: EditorView) => {
  const { main } = view.state.selection, m = main.empty ? mentionsIn(view.state.doc.toString()).find((x) => x.to === main.head && x.words) : undefined
  if (!m) return false
  const last = /(?:\\)?(?:[\uD800-\uDBFF][\uDC00-\uDFFF]|[^])$/.exec(view.state.sliceDoc(m.start, m.end))![0].length
  view.dispatch({ changes: { from: m.end - last, to: m.end }, selection: EditorSelection.cursor(m.end - last), userEvent: 'delete.backward' })
  return true
}

export function mentionMarks(look: (m: MentionSign) => Look) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = marks(view.state, look)
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.transactions.some((t) => t.effects.some((e) => e.is(redrawMentions)))) this.decorations = marks(u.state, look)
      }
    },
    {
      decorations: (v) => v.decorations,
      // the hidden signs and the chips are one step for the cursor
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.decorations.update({ filter: (_, __, d) => !d.spec.class }) ?? Decoration.none),
    },
  )
  return [plugin, together, Prec.highest(keymap.of([{ key: 'Backspace', run: back }]))]
}
