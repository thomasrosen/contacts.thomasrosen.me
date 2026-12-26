import { tr } from '@/i18n'
import { markdown } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorState, Prec, type Range } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { Bold, Heading, Italic, List } from '@/components/icons'
import { useEffect, useRef, useState } from 'react'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import * as Y from 'yjs'
import { cn } from '@/lib/utils'
import { noteMarkdown } from '@/model/markdown'
import type { Media } from '@/model/media'
import { mediaFile } from '@/model/mediaStore'
import { openText } from '@/model/mediaText'
import { decode } from '@/model/table'
import { floatSurface } from '../MainViewSwitch'
import { toggleMark } from '../NoteEditor'
import { Loading } from './DocumentPage'

/*
 * A text to write in, as plain as possible: headings, bold, italic and lists look like it, their
 * Markdown signs only show where the cursor is. In a transcript `[1:12 Anna]` is a pill: who
 * speaks from there on; a tap plays it.
 */

const SPEAKER = /^\[(\d+(?::\d\d){1,2})(?: ([^\]\n]+))?\]/
const COLORS = ['bg-blue-500', 'bg-orange-500', 'bg-emerald-600', 'bg-fuchsia-500', 'bg-amber-600', 'bg-violet-500']
export const secondsOf = (t: string) => t.split(':').reduce((n, x) => n * 60 + Number(x), 0)

class Pill extends WidgetType {
  time: string
  who: string
  color: string
  constructor(time: string, who: string, color: string) {
    super()
    this.time = time
    this.who = who
    this.color = color
  }
  eq(o: Pill) {
    return o.time === this.time && o.who === this.who && o.color === this.color
  }
  toDOM() {
    const el = document.createElement('button')
    el.dataset.play = this.time
    el.className = `mr-1.5 rounded-full px-2 py-0.5 align-[1px] text-xs font-medium text-white ${this.color}`
    el.textContent = [this.who, this.time].filter(Boolean).join(' · ')
    return el
  }
  ignoreEvent() {
    return true
  }
}

function looks(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [], { state } = view
  // the signs of what the cursor is in stay visible
  const inside = (from: number, to: number) => view.hasFocus && state.selection.ranges.some((r) => r.from <= to && r.to >= from)
  const speakers = new Map<string, number>()
  for (let i = 1; i <= state.doc.lines; i++) {
    const line = state.doc.line(i), m = SPEAKER.exec(line.text)
    if (!m) continue
    const who = m[2] ?? ''
    if (!speakers.has(who)) speakers.set(who, speakers.size)
    if (!inside(line.from, line.from + m[0].length)) out.push(Decoration.replace({ widget: new Pill(m[1], who, who ? COLORS[speakers.get(who)! % COLORS.length] : 'bg-neutral-500') }).range(line.from, line.from + m[0].length))
  }
  for (const { from, to } of view.visibleRanges)
    syntaxTree(state).iterate({
      from,
      to,
      enter: (n) => {
        const heading = /^ATXHeading(\d)/.exec(n.name)
        if (heading) out.push(Decoration.line({ class: heading[1] === '1' ? 'text-2xl font-bold leading-snug' : 'text-lg font-semibold leading-snug' }).range(state.doc.lineAt(n.from).from))
        else if (n.name === 'StrongEmphasis') out.push(Decoration.mark({ class: 'font-semibold' }).range(n.from, n.to))
        else if (n.name === 'Emphasis') out.push(Decoration.mark({ class: 'italic' }).range(n.from, n.to))
        else if (n.name === 'ListItem') out.push(Decoration.line({ class: 'pl-5! -indent-4' }).range(state.doc.lineAt(n.from).from))
        else if (n.name === 'HeaderMark' || n.name === 'EmphasisMark') {
          const p = n.node.parent!
          const end = n.name === 'HeaderMark' && state.sliceDoc(n.to, n.to + 1) === ' ' ? n.to + 1 : n.to
          out.push(inside(p.from, p.to) ? Decoration.mark({ class: 'opacity-30' }).range(n.from, n.to) : Decoration.replace({}).range(n.from, end))
        }
      },
    })
  return Decoration.set(out, true)
}
const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = looks(view)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.focusChanged || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = looks(u.view)
    }
  },
  { decorations: (v) => v.decorations },
)
const theme = EditorView.theme({
  '&': { background: 'transparent', fontSize: 'inherit' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', minHeight: '12rem', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'var(--muted-foreground)', opacity: 0.6 },
})

/** Puts a sign before every marked line, or takes it away. */
const linePrefix = (sign: string) => (view: EditorView) => {
  const { state } = view, { from, to } = state.selection.main
  const lines = []
  for (let i = state.doc.lineAt(from).number; i <= state.doc.lineAt(to).number; i++) lines.push(state.doc.line(i))
  const on = lines.every((l) => l.text.startsWith(sign))
  view.dispatch({ changes: lines.map((l) => (on ? { from: l.from, to: l.from + sign.length } : { from: l.from, insert: sign })), userEvent: 'input' })
  return true
}
const TOOLS = [
  { label: tr('textEditor.heading'), icon: Heading, run: linePrefix('# ') },
  { label: tr('textEditor.bold'), icon: Bold, run: toggleMark('**') },
  { label: tr('textEditor.italic'), icon: Italic, run: toggleMark('_') },
  { label: tr('common.list'), icon: List, run: linePrefix('- ') },
]

/** `seed`: what the text begins with. `onPlay`: a pill was tapped. `bind`: gives a function that writes a line at the end. */
export function TextEditor({ id, seed, placeholder, onPlay, stamp }: { id: string; seed?: () => Promise<string>; placeholder: string; onPlay?: (seconds: number) => void; /** the time a new pill gets */ stamp?: () => string }) {
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null)
  const [ready, setReady] = useState(false)
  const start = useRef(seed)
  useEffect(() => {
    let on = true, close = () => {}
    void openText(id, start.current).then((o) => {
      if (!on) return o.close()
      const undoManager = new Y.UndoManager(o.text)
      const v = (view.current = new EditorView({
        parent: host.current!,
        state: EditorState.create({
          doc: o.text.toString(),
          extensions: [
            Prec.high(keymap.of([{ key: 'Mod-b', run: toggleMark('**') }, { key: 'Mod-i', run: toggleMark('_') }, ...yUndoManagerKeymap])),
            yCollab(o.text, null, { undoManager }),
            markdown({ extensions: noteMarkdown }),
            plugin,
            EditorView.lineWrapping,
            EditorView.contentAttributes.of({ 'aria-label': placeholder, spellcheck: 'true', autocapitalize: 'sentences' }),
            placeholderExt(placeholder),
            theme,
          ],
        }),
      }))
      if (!o.text.length) v.focus()
      setReady(true)
      close = () => {
        v.destroy()
        view.current = null
        undoManager.destroy()
        o.close()
      }
    })
    return () => {
      on = false
      close()
    }
  }, [id, placeholder])
  return (
    <div className="mx-auto max-w-3xl">
      <div className="sticky top-0 z-10 mb-3 flex justify-center">
        <div className={cn('flex rounded-full p-0.5', floatSurface)}>
          {TOOLS.map((t) => (
            <button key={t.label} className="flex size-10 items-center justify-center rounded-full hover:bg-sidebar-accent [&_svg]:size-4.5" title={t.label} aria-label={t.label} onPointerDown={(e) => e.preventDefault()} onClick={() => view.current && t.run(view.current) && view.current.focus()}>
              <t.icon />
            </button>
          ))}
          {stamp && (
            <button
              className="h-10 rounded-full px-3 text-sm font-medium hover:bg-sidebar-accent"
              title={tr('textEditor.time-insert')}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                const v = view.current
                if (!v) return
                const line = v.state.doc.lineAt(v.state.selection.main.head), insert = `${line.text ? '\n' : ''}[${stamp()}] `, at = line.text ? line.to : line.from
                v.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent: 'input' })
                v.focus()
              }}
            >
              {tr('textEditor.time')}
            </button>
          )}
        </div>
      </div>
      {!ready && <Loading />}
      <div
        ref={host}
        data-doc-text
        className={cn('rounded-2xl bg-background p-6 text-base leading-relaxed shadow-xs sm:p-10', !ready && 'hidden')}
        onClick={(e) => {
          const t = (e.target as HTMLElement).closest<HTMLElement>('[data-play]')?.dataset.play
          if (t) onPlay?.(secondsOf(t))
        }}
      />
    </div>
  )
}

export function TextView({ m }: { m: Media }) {
  return <TextEditor id={m.id} placeholder={tr('common.text')} seed={async () => decode(new Uint8Array(await (await mediaFile(m)).arrayBuffer())).replace(/^\uFEFF/, '')} />
}
