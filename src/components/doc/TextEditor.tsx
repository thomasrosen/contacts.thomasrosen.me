import { tr } from '@/i18n'
import { markdown } from '@codemirror/lang-markdown'
import { syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, Prec, type Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { AddComment, Bold, Heading, Italic, List, ListOrdered, type IconType } from '@/components/icons'
import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import type { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { useApp } from '@/context'
import { enterField, leaveField } from '@/hooks/useFieldPresence'
import { cn } from '@/lib/utils'
import { noteMarkdown } from '@/model/markdown'
import type { Media } from '@/model/media'
import { mediaFile } from '@/model/mediaStore'
import { openText } from '@/model/mediaText'
import { fold } from '@/model/text'
import { decode, findMark, MARK, markText, newMark } from '@/model/writtenText'
import { findWords } from '@/model/documents'
import { useUi } from '@/state/ui'
import { PostIt } from '../PostIt'
import { floatSurface } from '../MainViewSwitch'
import { Loading } from './DocumentPage'

/*
 * The editor of every text: Markdown stays as it is typed and all of it can be seen, its signs are
 * only paler; headings, bold, italic and lists look like it. Several people write at once and see
 * each other's cursors. Web addresses are links as long as nobody is writing. In a transcript
 * `[1:12 Anna]` says who speaks from there on; a tap plays it. Where a comment belongs to a spot
 * there is a small yellow bubble.
 */

const SPEAKER = /^\[(\d+(?::\d\d){1,2})(?: ([^\]\n]+))?\]/
const COLORS = ['text-blue-600 dark:text-blue-400', 'text-orange-600 dark:text-orange-400', 'text-emerald-700 dark:text-emerald-400', 'text-fuchsia-600 dark:text-fuchsia-400', 'text-amber-700 dark:text-amber-400', 'text-violet-600 dark:text-violet-400']
export const secondsOf = (t: string) => t.split(':').reduce((n, x) => n * 60 + Number(x), 0)
const SIGN = Decoration.mark({ class: 'opacity-35 font-normal not-italic' })
const LINES: Record<string, string> = { 1: 'text-2xl font-bold leading-snug', 2: 'text-xl font-semibold leading-snug', 3: 'text-lg font-semibold leading-snug' }

const BUBBLE = 'M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H7l-5 4V6a2 2 0 0 1 2-2Z'
class Mark extends WidgetType {
  mark: string
  constructor(mark: string) {
    super()
    this.mark = mark
  }
  eq(o: Mark) {
    return o.mark === this.mark
  }
  toDOM() {
    const el = document.createElement('button')
    el.dataset.mark = this.mark
    el.className = 'mx-0.5 inline-flex size-5 items-center justify-center rounded-full align-[-3px] text-comment hover:scale-110'
    el.setAttribute('aria-label', tr('common.note'))
    el.innerHTML = `<svg viewBox="0 0 24 24" class="size-4.5" fill="currentColor"><path d="${BUBBLE}"/></svg>`
    return el
  }
  ignoreEvent() {
    return true
  }
}

/** Words that are searched for. */
const search = StateEffect.define<string[]>()
const searched = StateField.define<string[]>({ create: () => [], update: (now, t) => t.effects.reduce((v, e) => (e.is(search) ? e.value : v), now) })
/** Where the words stand between two places, in letters without accents and capitals. */
function hits(text: string, words: string[]) {
  const out: [from: number, to: number][] = []
  // letters that become two when folded would shift all that follows: then only capitals are ignored
  let plain = fold(text)
  if (plain.length !== text.length) plain = text.toLowerCase()
  if (plain.length !== text.length) return out
  for (const w of words) for (let i = plain.indexOf(w); i >= 0; i = plain.indexOf(w, i + w.length)) out.push([i, i + w.length])
  return out.sort((a, b) => a[0] - b[0])
}

function looks(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [], { state } = view
  const speakers = new Map<string, number>()
  for (let i = 1; i <= state.doc.lines; i++) {
    const line = state.doc.line(i), m = SPEAKER.exec(line.text)
    if (!m) continue
    const who = m[2] ?? ''
    if (!speakers.has(who)) speakers.set(who, speakers.size)
    out.push(Decoration.mark({ class: cn('cursor-pointer font-semibold tabular-nums', who ? COLORS[speakers.get(who)! % COLORS.length] : 'text-muted-foreground'), attributes: { 'data-play': m[1] } }).range(line.from, line.from + m[0].length))
  }
  const words = state.field(searched)
  for (const { from, to } of view.visibleRanges) {
    const text = state.sliceDoc(from, to)
    for (const m of text.matchAll(MARK)) out.push(Decoration.replace({ widget: new Mark(m[1]) }).range(from + m.index, from + m.index + m[0].length))
    for (const [a, b] of hits(text, words)) out.push(Decoration.mark({ class: 'rounded-[3px] bg-yellow-300/60 dark:bg-yellow-500/40' }).range(from + a, from + b))
    syntaxTree(state).iterate({
      from,
      to,
      enter: (n) => {
        const heading = /^ATXHeading(\d)/.exec(n.name)
        if (heading) out.push(Decoration.line({ class: LINES[heading[1]] ?? 'font-semibold' }).range(state.doc.lineAt(n.from).from))
        else if (n.name === 'StrongEmphasis') out.push(Decoration.mark({ class: 'font-semibold' }).range(n.from, n.to))
        else if (n.name === 'Emphasis') out.push(Decoration.mark({ class: 'italic' }).range(n.from, n.to))
        else if (n.name === 'ListItem') out.push(Decoration.line({ class: 'pl-5! -indent-4' }).range(state.doc.lineAt(n.from).from))
        else if (n.name === 'URL') out.push(Decoration.mark({ class: 'text-blue-600 dark:text-blue-400 underline decoration-current/40 underline-offset-2 [.cm-editor:not(.cm-focused)_&]:cursor-pointer', attributes: { 'data-href': state.sliceDoc(n.from, n.to) } }).range(n.from, n.to))
        else if (['HeaderMark', 'EmphasisMark', 'ListMark', 'QuoteMark'].includes(n.name)) out.push(SIGN.range(n.from, n.to))
      },
    })
  }
  return Decoration.set(out, true)
}
const plugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    constructor(view: EditorView) {
      this.decorations = looks(view)
    }
    update(u: ViewUpdate) {
      if (u.docChanged || u.viewportChanged || u.startState.field(searched) !== u.state.field(searched) || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = looks(u.view)
    }
  },
  { decorations: (v) => v.decorations },
)
/** The sign of a comment is one letter for the cursor. */
const whole = EditorView.atomicRanges.of((view) => {
  const out: Range<Decoration>[] = []
  for (const { from, to } of view.visibleRanges) for (const m of view.state.sliceDoc(from, to).matchAll(MARK)) out.push(Decoration.mark({}).range(from + m.index, from + m.index + m[0].length))
  return Decoration.set(out)
})
const theme = EditorView.theme({
  '&': { background: 'transparent', fontSize: 'inherit', overflow: 'visible' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'inherit', lineHeight: 'inherit', overflow: 'visible' },
  '.cm-content': { padding: '0', minHeight: 'var(--text-min, 12rem)', caretColor: 'currentColor' },
  '.cm-line': { padding: '0' },
  '.cm-placeholder': { color: 'var(--muted-foreground)', opacity: 0.6 },
  // others' cursors: always show who it is, in the app's font
  '.cm-ySelectionCaret': { borderLeftWidth: '2px', borderRightWidth: '0', marginRight: '0' },
  '.cm-ySelectionCaretDot': { display: 'none' },
  '.cm-ySelectionInfo': { opacity: 1, top: '-1.35em', left: '-2px', fontFamily: 'inherit', fontSize: 'var(--text-3xs)', fontWeight: '600', lineHeight: '1.4', padding: '0 4px', borderRadius: '4px 4px 4px 0', maxWidth: '12em', overflow: 'hidden', textOverflow: 'ellipsis', pointerEvents: 'none' },
})

/** Who is where in this text: the live state of a device has one cursor, which says in which text it is. */
function cursorsIn(aw: Awareness, id: string) {
  type State = Record<string, unknown> & { textCursor?: { id: string; at: unknown } | null }
  const mine = (s: State | null) => s && { ...s, cursor: s.textCursor?.id === id ? s.textCursor.at : null }
  return {
    doc: aw.doc,
    on: aw.on.bind(aw),
    off: aw.off.bind(aw),
    getLocalState: () => mine(aw.getLocalState()),
    getStates: () => new Map([...aw.getStates()].map(([n, s]) => [n, mine(s)])),
    setLocalStateField: (key: string, v: unknown) => (key === 'cursor' ? aw.setLocalStateField('textCursor', v && { id, at: v }) : aw.setLocalStateField(key, v)),
  }
}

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

const linesOf = ({ state }: EditorView) => {
  const { from, to } = state.selection.main, lines = []
  for (let i = state.doc.lineAt(from).number; i <= state.doc.lineAt(to).number; i++) lines.push(state.doc.line(i))
  return lines
}
/** What a line begins with: a heading, a list. */
const BEGINS = /^(#{1,6} |[-*+] |\d+[.)] )?/
/** Puts a sign before every marked line instead of the one it has, or takes it away. */
const linePrefix = (sign: (n: number) => string, has: RegExp) => (view: EditorView) => {
  const lines = linesOf(view), on = lines.every((l) => has.test(l.text))
  view.dispatch({ changes: lines.map((l, n) => ({ from: l.from, to: l.from + BEGINS.exec(l.text)![0].length, insert: on ? '' : sign(n) })), userEvent: 'input' })
  return true
}
/** Text, large heading, smaller one, text again. */
const heading = (view: EditorView) => {
  const now = /^#+ /.exec(linesOf(view)[0].text)?.[0], next = now === undefined ? '# ' : now === '# ' ? '## ' : ''
  view.dispatch({ changes: linesOf(view).map((l) => ({ from: l.from, to: l.from + BEGINS.exec(l.text)![0].length, insert: next })), userEvent: 'input' })
  return true
}
type Tool = { key: string; label: string; icon: IconType; run: (view: EditorView) => boolean }
const TOOLS: Tool[][] = [
  [{ key: 'heading', label: tr('textEditor.heading'), icon: Heading, run: heading }, { key: 'bold', label: tr('textEditor.bold'), icon: Bold, run: toggleMark('**') }, { key: 'italic', label: tr('textEditor.italic'), icon: Italic, run: toggleMark('_') }],
  [{ key: 'list', label: tr('common.list'), icon: List, run: linePrefix(() => '- ', /^[-*+] /) }, { key: 'numbers', label: tr('textEditor.numbered'), icon: ListOrdered, run: linePrefix((n) => `${n + 1}. `, /^\d+[.)] /) }],
]
/** What the cursor stands in. */
function stylesAt(state: EditorState): string {
  const { head } = state.selection.main, line = state.doc.lineAt(head).text, on = new Set<string>()
  for (let n: ReturnType<ReturnType<typeof syntaxTree>['resolveInner']> | null = syntaxTree(state).resolveInner(head, -1); n; n = n.parent) {
    if (n.name === 'StrongEmphasis') on.add('bold')
    if (n.name === 'Emphasis') on.add('italic')
  }
  if (/^#+ /.test(line)) on.add('heading')
  if (/^[-*+] /.test(line)) on.add('list')
  if (/^\d+[.)] /.test(line)) on.add('numbers')
  return [...on].join(' ')
}

export type TextEditorProps = {
  id: string
  /** what the text begins with, where only a file says it */
  seed?: () => Promise<string>
  placeholder: string
  /** the time in front of somebody's words was tapped */
  onPlay?: (seconds: number) => void
  /** the time a new line of a transcript gets */
  stamp?: () => string
  /** a bubble was tapped, or a new one was put where the cursor is */
  onMark?: (mark: string, at: DOMRect, isNew: boolean) => void
  /** where there is little room: no paper around it */
  plain?: boolean
  /** written on a yellow sheet */
  note?: boolean
  autoFocus?: boolean
  /** no Markdown: a table */
  raw?: boolean
}

/** What is written on: a note is a yellow sheet, everything else as it is. */
const Paper = ({ id, note, plain, children }: { id: string; note?: boolean; plain?: boolean; children: ReactNode }) => (note ? <PostIt id={id} flat={!plain} size={plain ? undefined : '3rem'} className={plain ? 'pb-3' : undefined}>{children}</PostIt> : children)

export function TextEditor({ id, seed, placeholder, onPlay, stamp, onMark, plain, note, autoFocus, raw }: TextEditorProps) {
  const { provider, filter } = useApp()
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null)
  const [ready, setReady] = useState(false), [on, setOn] = useState(''), [writing, setWriting] = useState(false)
  const start = useRef({ seed, autoFocus, raw })
  useEffect(() => {
    let alive = true, close = () => {}
    void openText(id, start.current.seed).then((o) => {
      if (!alive) return o.close()
      const undoManager = new Y.UndoManager(o.text), aw = provider.awareness, field = `text:${id}`
      const leave = () => {
        leaveField(aw, field)
        if (aw.getLocalState()?.textCursor) aw.setLocalStateField('textCursor', null)
      }
      const v = (view.current = new EditorView({
        parent: host.current!,
        state: EditorState.create({
          doc: o.text.toString(),
          extensions: [
            Prec.high(keymap.of([{ key: 'Mod-b', run: toggleMark('**') }, { key: 'Mod-i', run: toggleMark('_') }, ...yUndoManagerKeymap])),
            yCollab(o.text, cursorsIn(aw, id), { undoManager }),
            start.current.raw ? [] : markdown({ extensions: noteMarkdown }),
            searched,
            plugin,
            whole,
            EditorView.lineWrapping,
            EditorView.contentAttributes.of({ 'aria-label': placeholder, spellcheck: 'true', autocapitalize: 'sentences' }),
            placeholderExt(placeholder),
            theme,
            EditorView.updateListener.of((u) => {
              if (u.docChanged || u.selectionSet || u.focusChanged) setOn(u.view.hasFocus ? stylesAt(u.state) : '')
              if (!u.focusChanged) return
              setWriting(u.view.hasFocus)
              if (u.view.hasFocus) enterField(aw, field)
              else leave()
            }),
          ],
        }),
      }))
      if (start.current.autoFocus ?? !o.text.length) {
        v.dispatch({ selection: { anchor: v.state.doc.length } })
        // while the page still comes in it can't be written in
        const until = performance.now() + 1500
        const enter = () => {
          if (view.current !== v || v.hasFocus) return
          v.focus()
          if (!v.hasFocus && performance.now() < until) setTimeout(enter, 60)
        }
        enter()
      }
      setReady(true)
      close = () => {
        if (v.hasFocus) leave()
        v.destroy()
        view.current = null
        undoManager.destroy()
        o.close()
      }
    })
    return () => {
      alive = false
      close()
    }
  }, [id, placeholder, provider])

  // what is typed into the search field is looked for in the open text too
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  useEffect(() => {
    const v = view.current
    if (!ready || !v) return
    const words = fold(query).split(/\s+/).filter((w) => w.length > 1), first = words.length ? hits(v.state.doc.toString(), words)[0] : undefined
    v.dispatch({ effects: [search.of(words), ...(first && !v.hasFocus ? [EditorView.scrollIntoView(first[0], { y: 'center' })] : [])] })
  }, [query, ready])

  // gone to from the list of comments
  const spot = useUi((u) => (u.docSpot?.media === id ? u.docSpot : null))
  useEffect(() => {
    const v = view.current
    if (!ready || !v || !spot) return
    const at = spot.mark ? (findMark(v.state.doc.toString(), spot.mark)?.index ?? -1) : -1
    if (at >= 0) v.dispatch({ effects: EditorView.scrollIntoView(at, { y: 'center' }) })
    else if (spot.words) {
      const hit = findWords(v.state.doc.toString(), spot.words)
      if (hit) v.dispatch({ effects: [search.of([fold(v.state.sliceDoc(hit.from, hit.to))]), EditorView.scrollIntoView(hit.from, { y: 'center' })] })
    }
  }, [ready, spot])

  const tool = 'flex size-9 items-center justify-center rounded-full transition-colors hover:bg-foreground/8 [&_svg]:size-5'
  return (
    <div className="mx-auto max-w-3xl">
      <div className={cn('sticky top-0 z-10 flex justify-center', plain ? 'mb-1' : 'mb-3')}>
        <div role="toolbar" aria-label={tr('textEditor.format')} className={cn('flex items-center rounded-full p-1', floatSurface)}>
          {!raw && TOOLS.map((group, i) => (
            <Fragment key={i}>
              {i > 0 && <span className="mx-1 h-5 w-px bg-foreground/12" />}
              {group.map((t) => (
                <button key={t.key} className={cn(tool, on.split(' ').includes(t.key) && 'bg-foreground/12')} title={t.label} aria-label={t.label} aria-pressed={on.split(' ').includes(t.key)} onPointerDown={(e) => e.preventDefault()} onClick={() => view.current && t.run(view.current) && view.current.focus()}>
                  <t.icon />
                </button>
              ))}
            </Fragment>
          ))}
          {!raw && (stamp || onMark) && <span className="mx-1 h-5 w-px bg-foreground/12" />}
          {stamp && (
            <button
              className="h-9 rounded-full px-3 text-sm font-medium hover:bg-foreground/8"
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
          {onMark && (
            <button
              className={cn(tool, 'text-comment')}
              title={tr('notes.add')}
              aria-label={tr('notes.add')}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                const v = view.current
                if (!v) return
                const mark = newMark(), at = v.state.selection.main.to
                v.dispatch({ changes: { from: at, insert: markText(mark) }, selection: EditorSelection.cursor(at + markText(mark).length), scrollIntoView: true, userEvent: 'input' })
                requestAnimationFrame(() => onMark(mark, (host.current?.querySelector(`[data-mark="${mark}"]`) ?? host.current!).getBoundingClientRect(), true))
              }}
            >
              <AddComment />
            </button>
          )}
        </div>
      </div>
      {!ready && <Loading />}
      <Paper id={id} note={note} plain={plain}>
        <div
          ref={host}
          data-doc-text
          className={cn('leading-relaxed', raw ? 'font-mono text-sm' : 'text-base', plain ? 'px-3 py-2 [--text-min:3rem]' : note ? 'min-h-[min(36rem,70vh)] p-6 pb-16 sm:p-10 sm:pb-20' : 'rounded-2xl bg-background p-6 shadow-xs sm:p-10', !ready && 'hidden')}
          onMouseDownCapture={(e) => {
            const at = (e.target as HTMLElement).closest<HTMLElement>('[data-href],[data-play],[data-mark]')
            // these are pressed, not written in
            if (at && (!writing || at.dataset.mark || e.metaKey || e.ctrlKey)) (e.preventDefault(), e.stopPropagation())
          }}
          onClick={(e) => {
            const at = (e.target as HTMLElement).closest<HTMLElement>('[data-href],[data-play],[data-mark]')
            if (!at) return
            const { href, play, mark } = at.dataset
            if (mark) return onMark?.(mark, at.getBoundingClientRect(), false)
            if (writing && !e.metaKey && !e.ctrlKey) return
            if (play) onPlay?.(secondsOf(play))
            if (href) window.open(/^[a-z][a-z0-9+.-]*:/i.test(href) ? href : href.includes('@') && !href.includes('/') ? `mailto:${href}` : `https://${href}`, '_blank', 'noopener')
          }}
        />
      </Paper>
    </div>
  )
}

export const seedOf = (m: Media) => async () => decode(new Uint8Array(await (await mediaFile(m)).arrayBuffer()))
