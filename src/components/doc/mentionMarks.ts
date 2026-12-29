import { type EditorState, type Range, StateEffect } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import type { MentionSign } from '@/model/writtenText'
import type { MarkLook } from '../facts/marks'
import { mentionsOf } from './perText'
import { shownSigns, showSigns } from './signs'

/*
 * Mentions while a text is written: `@{ID}` is a chip, one letter for the cursor; of `@{ID|words}`
 * only the words are to be seen and can be written in like all others (signs.ts sees to it that both
 * sides stay together). When all signs are shown, they are too.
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
    return false
  }
}
const HIDDEN = Decoration.replace({})
/** Signs that are shown are paler than the words. */
export const SIGN = Decoration.mark({ class: 'md-sign opacity-45 font-normal not-italic' })

function marks(state: EditorState, look: (m: MentionSign) => Look, file: (m: MentionSign) => WidgetType | undefined): DecorationSet {
  const out: Range<Decoration>[] = [], text = state.doc.toString(), all = state.field(shownSigns, false)
  for (const m of mentionsOf(state.doc)) {
    const l = look(m)
    if (all) {
      out.push(SIGN.range(m.from, m.start), SIGN.range(m.end, m.to))
      continue
    }
    const widget = m.shown && !state.sliceDoc(m.from, m.to).includes('\n') && file(m)
    if (widget) out.push(Decoration.replace({ widget }).range(m.from, m.to))
    else if (m.words === undefined) out.push(Decoration.replace({ widget: new Chip(l) }).range(m.from, m.to))
    else {
      out.push(HIDDEN.range(m.from, m.start), HIDDEN.range(m.end, m.to))
      if (m.end > m.start) out.push(Decoration.mark({ class: l.className, attributes: { ...l.data, title: l.title, style: styled(l.style), 'data-mention': l.ids[0] ?? '' } }).range(m.start, m.end))
      for (let i = m.start; i < m.end; i++) if (text[i] === '\\') out.push(HIDDEN.range(i, ++i))
    }
  }
  return Decoration.set(out, true)
}

/** The mention a place in the text belongs to. */
export const mentionAt = (state: EditorState, from: number, to = from) => mentionsOf(state.doc).find((m) => m.from < to + (from === to ? 1 : 0) && m.to > from)

export function mentionMarks(look: (m: MentionSign) => Look, file: (m: MentionSign) => WidgetType | undefined) {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        this.decorations = marks(view.state, look, file)
      }
      update(u: ViewUpdate) {
        if (u.docChanged || u.transactions.some((t) => t.effects.some((e) => e.is(redrawMentions) || e.is(showSigns)))) this.decorations = marks(u.state, look, file)
      }
    },
    {
      decorations: (v) => v.decorations,
      // the hidden signs and the chips are one step for the cursor
      provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.decorations.update({ filter: (_, __, d) => !d.spec.class }) ?? Decoration.none),
    },
  )
  return plugin
}
