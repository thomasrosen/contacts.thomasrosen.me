import { tr } from '@/i18n'
import { selectAll } from '@codemirror/commands'
import { markdown } from '@codemirror/lang-markdown'
import { language, syntaxTree } from '@codemirror/language'
import { EditorSelection, EditorState, Prec, type Range, StateEffect, StateField } from '@codemirror/state'
import { Decoration, type DecorationSet, EditorView, keymap, placeholder as placeholderExt, ViewPlugin, type ViewUpdate, WidgetType } from '@codemirror/view'
import { AddComment, AtSign, Check, Clock, ImagePlus, Link, Markdown } from '@/components/icons'
import { Fragment, useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react'
import { yCollab, yUndoManagerKeymap } from 'y-codemirror.next'
import type { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { enterField, leaveField } from '@/hooks/useFieldPresence'
import { cn } from '@/lib/utils'
import { addressOf, noteMarkdown } from '@/model/markdown'
import { areasOfFile, type Media } from '@/model/media'
import { mediaFile } from '@/model/mediaPictures'
import { meant, TYPED } from '@/model/mentions'
import { mayPatch, mediaOf } from '@/model/mediaStore'
import { openText } from '@/model/mediaText'
import { fold } from '@/model/text'
import { secondsOf } from '@/model/transcript'
import { decode, findMark, MARK, markText, mentionText, newMark, withoutMarks, type MentionSign } from '@/model/writtenText'
import { findWords } from '@/model/documents'
import { getThing } from '@/model/ops'
import { frontEnd } from '@/model/guide'
import type { Language } from '@/model/codeInks'
import { useUi } from '@/state/ui'
import { findLinks } from '../facts/LinkPicker'
import { usePics, type TextMark } from '../facts/marks'
import { goDay, useOpenLinked } from '../facts/open'
import { mentionLook } from '../Mention'
import { dragEnd } from '../fileDrag'
import { addFiles } from '../pickPhotos'
import { PostIt } from '../PostIt'
import { Loading } from './DocumentPage'
import { BarButton, EditorBar } from './EditorBar'
import { codeMarks } from './codeMarks'
import { mentionAt, mentionMarks, redrawMentions, SIGN } from './mentionMarks'
import { MediaPicker } from './MediaPicker'
import { MentionPicker, written } from './MentionPicker'
import { firstHit, hits, mentionsOf, saidOf } from './perText'
import { shownFile } from './shownFile'
import { hiding, showSigns, shownSigns, signs, signsIn, treeAt, uncut } from './signs'
import { toggleSigns, useWriting } from './writing'
import { LINE_TOOLS, stylesAt, toggleMark, WORD_TOOLS } from './textTools'

/*
 * The editor of every text. It looks the same while it is read and while it is written: headings,
 * bold, italic, lists and quotes without the signs of Markdown (signs.ts); "Zeichen zeigen" shows
 * them all while writing. Several people write at once and see each other's cursors. Links open as
 * long as nobody is writing; "Fertig" ends that. In a transcript
 * the time before each entry plays it (src/model/transcript.ts). Where a comment belongs to a spot
 * there is a small yellow bubble. Tables, JSON, code and the like (`raw`) show every letter as it is.
 */

/** a transcript: what its entries begin with is more than a list */
const spoken = StateField.define<boolean>({ create: () => false, update: (v) => v })
const COLORS = ['text-blue-600 dark:text-blue-400', 'text-orange-600 dark:text-orange-400', 'text-emerald-700 dark:text-emerald-400', 'text-fuchsia-600 dark:text-fuchsia-400', 'text-amber-700 dark:text-amber-400', 'text-violet-600 dark:text-violet-400']
const LINES: Record<string, string> = { 1: 'text-2xl font-bold leading-snug', 2: 'text-xl font-semibold leading-snug', 3: 'text-lg font-semibold leading-snug' }

const LINK = 'text-link [.cm-editor:not(.cm-focused)_&]:cursor-pointer'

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
function looks(view: EditorView): DecorationSet {
  const out: Range<Decoration>[] = [], { state } = view, all = state.field(shownSigns)
  const speakers = new Map<string, number>()
  const isSpoken = state.field(spoken)
  // a log begins its lines with times too
  for (const { name = '', at, who, time, old } of state.facet(language) ? saidOf(state.doc) : []) {
    // in any other text it is only a list
    if (!old && !isSpoken) continue
    if (!speakers.has(name)) speakers.set(name, speakers.size)
    const from = at?.[0] ?? who![0], to = who?.[1] ?? at![1]
    if (to < view.viewport.from || from > view.viewport.to) continue
    const look = cn('font-semibold tabular-nums', name ? COLORS[speakers.get(name)! % COLORS.length] : 'text-muted-foreground')
    if (at) out.push(Decoration.mark({ class: `${look} cursor-pointer`, attributes: { 'data-play': time! } }).range(...at))
    if (who) out.push(Decoration.mark({ class: look }).range(...who))
  }
  // what a recipe says about itself stands at its top
  const front = isSpoken ? 0 : frontEnd(state.sliceDoc(0, Math.min(state.doc.length, 5000)))
  for (let at = 0; at < front; at = state.doc.lineAt(at).to + 1) out.push(Decoration.line({ class: `bg-foreground/5 px-3! text-sm text-muted-foreground ${at === 0 ? 'rounded-t-xl pt-2!' : state.doc.lineAt(at).to + 1 >= front ? 'rounded-b-xl pb-2!' : ''}` }).range(at))
  const words = state.field(searched)
  for (const { from, to } of view.visibleRanges) {
    const text = state.sliceDoc(from, to)
    for (const [a, b] of hits(text, words)) out.push(Decoration.mark({ class: 'text-hit rounded-[3px] bg-yellow-300/60 dark:bg-yellow-500/40' }).range(from + a, from + b))
    // a file as it is: what looks like one of the app's signs is none
    if (state.readOnly && !state.facet(language)) continue
    for (const m of text.matchAll(MARK)) out.push((all ? SIGN : Decoration.replace({ widget: new Mark(m[1]) })).range(from + m.index, from + m.index + m[0].length))
    treeAt(state, from, to).iterate({
      from,
      to,
      enter: (n) => {
        // none of it is Markdown
        if (n.to <= front) return n.name === 'Document' ? undefined : false
        const heading = /^ATXHeading(\d)/.exec(n.name)
        if (heading) out.push(Decoration.line({ class: LINES[heading[1]] ?? 'font-semibold' }).range(state.doc.lineAt(n.from).from))
        else if (n.name === 'StrongEmphasis') out.push(Decoration.mark({ class: 'font-semibold' }).range(n.from, n.to))
        else if (n.name === 'Emphasis') out.push(Decoration.mark({ class: 'italic' }).range(n.from, n.to))
        else if (n.name === 'Blockquote') for (let at = n.from; at <= n.to; at = state.doc.lineAt(at).to + 1) out.push(Decoration.line({ class: 'border-l-3 border-foreground/20 pl-3!' }).range(state.doc.lineAt(at).from))
        else if (n.name === 'ListItem') out.push(Decoration.line({ class: 'pl-5! -indent-4' }).range(state.doc.lineAt(n.from).from))
        else if (n.name === 'URL' && n.node.parent?.name !== 'Link' && n.node.parent?.name !== 'Image') out.push(Decoration.mark({ class: LINK, attributes: { 'data-href': state.sliceDoc(n.from, n.to) } }).range(n.from, n.to))
        else if (all && ['HeaderMark', 'EmphasisMark', 'ListMark', 'QuoteMark', 'LinkMark', 'URL', 'LinkTitle', 'HorizontalRule'].includes(n.name)) out.push(SIGN.range(n.from, n.to))
      },
    })
    if (!all) out.push(...hiding(state, from, to))
    for (const p of signsIn(state, from, to).pairs) {
      if (p.href) out.push(Decoration.mark({ class: LINK, attributes: { 'data-href': p.href } }).range(p.start, p.end))
      if (p.loose && !all) out.push(Decoration.mark({ class: p.is === 'em' ? 'italic' : 'font-semibold' }).range(p.start, p.end))
    }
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
      if (u.docChanged || u.viewportChanged || u.selectionSet || u.startState.field(shownSigns) !== u.state.field(shownSigns) || u.startState.field(searched) !== u.state.field(searched) || syntaxTree(u.startState) !== syntaxTree(u.state)) this.decorations = looks(u.view)
    }
  },
  {
    decorations: (v) => v.decorations,
    // what can't be seen or is a picture is one letter for the cursor
    provide: (p) => EditorView.atomicRanges.of((view) => view.plugin(p)?.decorations.update({ filter: (_, __, d) => !d.spec.class }) ?? Decoration.none),
  },
)
/** What the page around it reads in the text (facts/FactDocument.tsx). */
const setOwn = StateEffect.define<TextMark[]>()
const own = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update: (now, t) =>
    t.effects.reduce(
      (set, e) =>
        e.is(setOwn)
          ? Decoration.set(
              e.value
                .filter((m) => m.to <= t.newDoc.length && m.to > m.from)
                .flatMap(({ from, to, look, sign, asked, day, ids }) => [
                  ...(sign ? [Decoration.mark({ class: 'fact-no', attributes: { 'data-no': sign } }).range(from, to)] : []),
                  ...(look ? [Decoration.mark({ class: look.className, attributes: { ...look.data, title: look.title, style: Object.entries(look.style).map(([k, v]) => `${k}:${v}`).join(';'), ...(asked ? { 'data-ask': String(from) } : day ? { 'data-when': day } : ids[0] ? { 'data-mention': ids[0] } : {}) } }).range(from, to)] : []),
                ]),
              true,
            )
          : set,
      now.map(t.changes),
    ),
  provide: (f) => EditorView.decorations.from(f),
})
const PRESSED = '[data-href],[data-play],[data-mark],[data-mention],[data-ask],[data-when]'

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

/** What is being linked: a name typed after an @, or words with whom they mean so far. */
type Pick = { from: number; to: number; typed?: string; words?: string; ids?: string[]; many?: boolean; /** what the page around it reads there */ own?: TextMark }

export type TextHandle = {
  /** Says in the text whom words mean; nobody: they are only words again. */
  link: (at: { from: number; to: number }, ids: string[], words: string) => void
}

export type TextEditorProps = {
  id: string
  /** what the text begins with, where only a file says it */
  seed?: () => Promise<string>
  placeholder: string
  /** what is said in a recording or video, with the times */
  transcript?: boolean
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
  /** no Markdown: a table, JSON, code */
  raw?: boolean
  /** a file that is only looked at: this is what it says */
  fixed?: string
  /** colours for JSON, YAML, code … */
  language?: Language
  ref?: Ref<TextHandle>
  /** what the page around it reads in the text, to be seen in it */
  marks?: TextMark[]
  /** what it says, at first and after every change; `own`: made on this page */
  onText?: (text: string, own: boolean) => void
  /** whom or what words were linked with, or that nobody is meant by what was read there */
  onLinked?: (nobody?: TextMark) => void
  /** somebody or something was added for it */
  onMade?: (id: string) => void
  /** who is probably meant by words, the most likely first */
  likelyFor?: (words: string) => string[]
}

/** It can be marked and copied (all of it, not the page around it), but nothing changes it, and no keyboard comes up. */
const STILL = [EditorState.readOnly.of(true), EditorState.changeFilter.of(() => false), EditorView.editable.of(false), EditorView.contentAttributes.of({ tabindex: '0' }), keymap.of([{ key: 'Mod-a', run: selectAll }])]
/** In longer ones only the letters as they are are looked for, no other ways to write them. */
const LONG = 500_000

export function TextEditor({ id, seed, placeholder, transcript, onPlay, stamp, onMark, plain, note, autoFocus, raw, fixed, language: inks, ref, marks, onText, onLinked, onMade, likelyFor }: TextEditorProps) {
  const { doc, user, provider, filter } = useApp()
  const host = useRef<HTMLDivElement>(null), view = useRef<EditorView | null>(null)
  const [ready, setReady] = useState(false), [on, setOn] = useState(''), [writing, setWriting] = useState(false)
  const [pick, setPick] = useState<Pick | null>(null), [choosing, setChoosing] = useState(false)
  // in areas where whoever looks only reads, it is shown as the others write it, and not written in
  const start = useRef({ seed, autoFocus, raw, fixed, transcript, inks, locked: ((m) => !!m && !mayPatch(m))(mediaOf(id)) })
  // who is mentioned: names and pictures as they are now
  const openLinked = useOpenLinked(), [mentioned, setMentioned] = useState('')
  const pic = usePics(doc, mentioned.split('\n').map((x) => ({ words: '', at: 0, ids: [meant(doc, x)], guess: false, many: false })))
  const look = useRef((m: MentionSign) => mentionLook(doc, m.ids, m.words, pic))
  const addShown = useRef((_: File[]): void => {})
  const picking = useRef(pick), first = useRef((): boolean => false), said = useRef(onText)
  useEffect(() => {
    said.current = onText
    look.current = (m) => mentionLook(doc, m.ids, m.words, pic)
    picking.current = pick
    // a file put into a text lies where the text lies
    addShown.current = (files) => void addFiles(files, user, [], ((m) => m && areasOfFile(m))(mediaOf(id))).then(insertFiles)
    first.current = () => {
      const [id] = pick?.typed ? findLinks(doc, user, pick.typed, 1) : []
      if (id) take([id], true)
      return !!id
    }
  })
  // drawn again with every render: what did not change stays as it is
  useDocVersion(doc, { throttleMs: 500 })
  // ⌘A also when nobody writes in it (Picking.tsx): all of it, not only the lines that are drawn
  useEffect(() => {
    const el = host.current!, all = (e: Event) => {
      const v = view.current
      if (!v) return
      e.preventDefault()
      v.focus()
      v.dispatch({ selection: { anchor: 0, head: v.state.doc.length } })
    }
    el.addEventListener('mark-all', all)
    return () => el.removeEventListener('mark-all', all)
  }, [])
  useEffect(() => {
    if (mentioned) view.current?.dispatch({ effects: redrawMentions.of(null) })
  })
  useEffect(() => {
    let alive = true, close = () => {}
    const { fixed } = start.current, still = fixed !== undefined
    void (still ? Promise.resolve(null) : openText(id, start.current.seed)).then((o) => {
      if (!alive) return o?.close()
      const tell = (_: unknown, t: Y.Transaction) => said.current?.(o!.text.toString(), t.origin !== 'server')
      o?.text.observe(tell)
      if (o) said.current?.(o.text.toString(), false)
      const undoManager = o && new Y.UndoManager(o.text), text = o ? o.text.toString() : fixed!, aw = provider.awareness, field = `text:${id}`
      const leave = () => {
        leaveField(aw, field)
        if (aw.getLocalState()?.textCursor) aw.setLocalStateField('textCursor', null)
      }
      const v = (view.current = new EditorView({
        parent: host.current!,
        state: EditorState.create({
          doc: text,
          extensions: [
            o ? [Prec.high(keymap.of([{ key: 'Mod-b', run: toggleMark('strong') }, { key: 'Mod-i', run: toggleMark('em') }, ...yUndoManagerKeymap])), yCollab(o.text, cursorsIn(aw, id), { undoManager: undoManager! })] : STILL,
            o && start.current.locked ? [EditorState.readOnly.of(true), EditorView.editable.of(false)] : [],
            signs,
            start.current.raw ? [] : markdown({ extensions: noteMarkdown }),
            own,
            searched,
            spoken.init(() => !!start.current.transcript),
            plugin,
            start.current.inks ? codeMarks(start.current.inks) : [],
            // in a file as it is, what looks like one of the app's signs is none
            still && start.current.raw ? [] : mentionMarks((m) => look.current(m), shownFile),
            Prec.highest(keymap.of([{ key: 'Enter', run: () => first.current() }, { key: 'Mod-Enter', run: (v) => !still && (v.contentDOM.blur(), true) }, { key: 'Escape', run: () => !!picking.current && (setPick(null), true) }])),
            // pictures that are dropped or pasted go into the library, and are shown here
            still || start.current.raw
              ? []
              : EditorView.domEventHandlers({
                  drop: (e, v) => {
                    const files = [...(e.dataTransfer?.files ?? [])]
                    if (!files.length) return false
                    e.preventDefault()
                    dragEnd()
                    v.dispatch({ selection: { anchor: v.posAtCoords({ x: e.clientX, y: e.clientY }, false) } })
                    addShown.current(files)
                    return true
                  },
                  paste: (e) => {
                    const files = [...(e.clipboardData?.files ?? [])]
                    // words copied from other programs bring a picture of themselves along
                    if (!files.length || e.clipboardData?.getData('text/plain')) return false
                    e.preventDefault()
                    addShown.current(files)
                    return true
                  },
                }),
            EditorView.lineWrapping,
            // nothing may put other quotes or capitals into JSON
            EditorView.contentAttributes.of({ 'aria-label': placeholder, ...(start.current.raw ? { spellcheck: 'false', autocapitalize: 'off', autocorrect: 'off' } : { spellcheck: 'true', autocapitalize: 'sentences' }) }),
            placeholderExt(placeholder),
            theme,
            EditorView.updateListener.of((u) => {
              if (still) return
              if (u.docChanged) setMentioned(mentionsOf(u.state.doc).flatMap((m) => m.ids).join('\n'))
              if (u.docChanged || u.selectionSet || u.focusChanged) setOn(u.view.hasFocus ? `${stylesAt(u.state)}${u.state.selection.main.empty ? '' : ' marked'}${mentionAt(u.state, u.state.selection.main.from, u.state.selection.main.to) ? ' mention' : ''}` : '')
              if (u.docChanged || u.selectionSet) {
                const { main } = u.state.selection, line = u.state.doc.lineAt(main.head)
                const typed = main.empty && !start.current.raw && u.docChanged && u.transactions.some((t) => t.isUserEvent('input') || t.isUserEvent('delete')) ? TYPED.exec(line.text.slice(0, main.head - line.from))?.[1] : undefined
                setPick((was) => (typed !== undefined ? { from: main.head - typed.length - 1, to: main.head, typed } : was?.typed !== undefined ? null : was))
              }
              if (!u.focusChanged) return
              setWriting(u.view.hasFocus)
              if (u.view.hasFocus) enterField(aw, field)
              else leave()
            }),
          ],
        }),
      }))
      if (!still && (start.current.autoFocus ?? !text.length)) {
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
      if (!still || !start.current.raw) setMentioned(mentionsOf(v.state.doc).flatMap((m) => m.ids).join('\n'))
      setReady(true)
      close = () => {
        if (v.hasFocus) leave()
        v.destroy()
        view.current = null
        undoManager?.destroy()
        o?.text.unobserve(tell)
        o?.close()
      }
    })
    return () => {
      alive = false
      close()
    }
  }, [id, placeholder, provider])

  // a tap beside or below the text puts the cursor to the nearest place in it
  useEffect(() => {
    const page = host.current?.closest<HTMLElement>('[data-doc-scroll]')
    if (!page) return
    const beside = (e: MouseEvent) => {
      const v = view.current, at = e.target as HTMLElement
      return v && page.contains(at) && !at.closest('.cm-content,button,a,input,textarea,[role=button],[role=slider],[data-post-it],[role=dialog]') && getSelection()?.isCollapsed !== false ? v : null
    }
    // what is being written in keeps the cursor
    const down = (e: MouseEvent) => void (beside(e)?.hasFocus && e.preventDefault())
    const click = (e: MouseEvent) => {
      const v = beside(e)
      if (!v) return
      const box = v.contentDOM.getBoundingClientRect(), within = (n: number, a: number, b: number) => Math.min(Math.max(n, a + 1), b - 1)
      v.dispatch({ selection: { anchor: v.posAtCoords({ x: within(e.clientX, box.left, box.right), y: within(e.clientY, box.top, box.bottom) }, false) }, userEvent: 'select' })
      v.focus()
    }
    page.addEventListener('mousedown', down)
    page.addEventListener('click', click)
    return () => {
      page.removeEventListener('mousedown', down)
      page.removeEventListener('click', click)
    }
  }, [])

  // the page around it ends the writing, and shows all signs
  const reading = useWriting((w) => w.reading === id), busy = writing || !!pick || reading, allSigns = useWriting((w) => w.signs)
  useEffect(() => {
    if (!busy) return
    useWriting.setState({ id, raw: !!raw, done: () => (setPick(null), view.current?.contentDOM.blur()) })
    return () => useWriting.setState((w) => (w.id === id ? { id: '' } : w))
  }, [busy, id, raw])
  useEffect(() => {
    const v = view.current, all = busy && allSigns && !raw
    if (ready && v && v.state.field(shownSigns) !== all) v.dispatch({ effects: showSigns.of(all) })
  }, [busy, allSigns, raw, ready])

  const drawn = JSON.stringify(marks ?? [])
  useEffect(() => {
    if (ready) view.current?.dispatch({ effects: setOwn.of(JSON.parse(drawn) as TextMark[]) })
  }, [drawn, ready])

  // what is typed into the search field is looked for in the open text too
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  useEffect(() => {
    const v = view.current
    if (!ready || !v) return
    const words = fold(query).split(/\s+/).filter((w) => w.length > 1), first = firstHit(v.state.doc, words)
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
      const { doc } = v.state, all = fold(spot.words), some = doc.length > LONG ? (firstHit(doc, [all]) ?? firstHit(doc, all.split(/\s+/).filter(Boolean))) : undefined
      const hit = doc.length > LONG ? some && { from: some[0], to: some[1] } : findWords(doc.toString(), spot.words)
      if (hit) v.dispatch({ effects: [search.of([fold(v.state.sliceDoc(hit.from, hit.to))]), EditorView.scrollIntoView(hit.from, { y: 'center' })] })
    }
  }, [ready, spot])

  /** the signs of notes that stood between the words go behind them */
  const notesIn = (v: EditorView, from: number, to: number) => [...v.state.sliceDoc(from, to).matchAll(MARK)].map((m) => m[0]).join('')
  const signOf = (ids: string[], words?: string) => (ids.length ? mentionText(ids.map(written), words) : (words ?? ''))
  useImperativeHandle(ref, () => ({
    link: ({ from, to }, ids, words) => {
      const v = view.current
      if (v) v.dispatch({ changes: { from, to, insert: signOf(ids, words) + notesIn(v, from, to) }, userEvent: 'link' })
    },
  }))
  const take = (ids: string[], done: boolean) => {
    const v = view.current
    if (!v || !pick) return
    const sign = signOf(ids, pick.words), { from, to } = pick, wrote = writing || !pick.own
    const notes = pick.typed === undefined ? notesIn(v, from, to) : '', space = pick.typed !== undefined && !/^\s/.test(v.state.sliceDoc(to, to + 1)) ? ' ' : ''
    v.dispatch({ changes: { from, to, insert: sign + notes + space }, selection: { anchor: from + sign.length + (pick.typed !== undefined ? 1 : 0) }, userEvent: 'link' })
    onLinked?.()
    if (!done) return setPick({ ...pick, to: from + sign.length, ids })
    setPick(null)
    // whoever only answers who is meant does not write
    if (wrote) v.focus()
  }
  const asking = (m: TextMark): Pick => ({ from: m.from, to: m.to, words: m.words, ids: m.asked && m.look ? [] : m.ids, many: m.many, own: m })
  /** Words that are marked, or the mention the cursor stands in; else an @ is typed. */
  const link = (v: EditorView) => {
    const { from, to, empty } = v.state.selection.main, there = mentionAt(v.state, from, to)
    if (there) return setPick({ from: there.from, to: there.to, words: there.words, ids: there.ids.flatMap((x) => meant(doc, x) || []) })
    const read = marks?.find((m) => m.look && !m.day && m.from < to + (empty ? 1 : 0) && m.to > from)
    if (read) return setPick(asking(read))
    const text = v.state.sliceDoc(from, to), a = from + text.length - text.trimStart().length, b = to - (text.length - text.trimEnd().length)
    if (!empty && b > a) {
      const [x, y] = uncut(signsIn(v.state, a, b).pairs, a, b)
      return setPick({ from: x, to: y, words: withoutMarks(v.state.sliceDoc(x, y)) })
    }
    const before = v.state.sliceDoc(Math.max(0, to - 1), to), insert = /\S/.test(before) ? ' @' : '@'
    v.dispatch({ changes: { from: to, insert }, selection: { anchor: to + insert.length }, userEvent: 'input' })
  }
  const unlink = () => {
    const v = view.current
    if (!v || !pick) return
    const m = mentionAt(v.state, pick.from, pick.to)
    if (m) v.dispatch({ changes: { from: m.from, to: m.to, insert: m.words ?? '' }, userEvent: 'link' })
    onLinked?.(m ? undefined : pick.own)
    setPick(null)
    if (writing || !pick.own) v.focus()
  }
  const has = (key: string) => on.split(' ').includes(key), marked = has('marked')
  const run = (f: (v: EditorView) => unknown) => () => {
    const v = view.current
    if (!v) return
    f(v)
    v.focus()
  }
  const insertTime = (v: EditorView) => {
    const line = v.state.doc.lineAt(v.state.selection.main.head), insert = `${line.text ? '\n' : ''}- ${stamp!()} `, at = line.text ? line.to : line.from
    v.dispatch({ changes: { from: at, insert }, selection: { anchor: at + insert.length }, userEvent: 'input' })
  }
  /** Files are shown on lines of their own; below an entry of a list they belong to that. */
  const insertFiles = (ids: string[]) => {
    const v = view.current
    setChoosing(false)
    if (!v || !ids.length) return
    const line = v.state.doc.lineAt(Math.max(v.state.selection.main.head, frontEnd(v.state.doc.toString()))), room = /^\s*(?:(?:[-*+]|\d+[.)])\s+)?/.exec(line.text)![0].replace(/\S/g, ' ')
    const shown = ids.map((id) => `!${mentionText([id])}`), insert = line.text.trim() ? shown.map((s) => `\n${room}${s}`).join('') : shown.join('\n')
    v.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length }, scrollIntoView: true, userEvent: 'link' })
    v.focus()
  }
  const insertNote = (v: EditorView) => {
    const mark = newMark(), at = v.state.selection.main.to
    v.dispatch({ changes: { from: at, insert: markText(mark) }, selection: EditorSelection.cursor(at + markText(mark).length), scrollIntoView: true, userEvent: 'input' })
    requestAnimationFrame(() => onMark!(mark, (host.current?.querySelector(`[data-mark="${mark}"]`) ?? host.current!).getBoundingClientRect(), true))
  }
  // small it is a yellow sheet; what fills the screen has no edges (DocumentPage)
  const Paper = note && plain ? PostIt : Fragment
  return (
    <div className="mx-auto max-w-3xl">
      {!ready && <Loading />}
      <Paper>
        <div
          ref={host}
          data-doc-text
          className={cn('leading-relaxed', raw ? 'font-mono text-sm' : 'text-base', fixed !== undefined && 'select-text', plain ? cn('px-3 py-2 [--text-min:3rem]', note && 'pb-5') : 'px-3 py-4 sm:px-8 sm:py-6', !ready && 'hidden')}
          onMouseDownCapture={(e) => {
            const at = (e.target as HTMLElement).closest<HTMLElement>(PRESSED)
            // these are pressed, not written in
            if (at && (!writing || at.dataset.mark || at.dataset.ask || e.metaKey || e.ctrlKey)) (e.preventDefault(), e.stopPropagation())
          }}
          onClick={(e) => {
            const at = (e.target as HTMLElement).closest<HTMLElement>(PRESSED)
            if (!at) return
            const { href, play, mark, mention, ask, when } = at.dataset
            if (mark) return onMark?.(mark, at.getBoundingClientRect(), false)
            const open = ask && marks?.find((m) => m.asked && m.from === Number(ask))
            if (open) return setPick(asking(open))
            if (writing && !e.metaKey && !e.ctrlKey) return
            if (when) return goDay(when)
            if (mention) return view.current?.contentDOM.blur(), openLinked(mention)
            if (play) onPlay?.(secondsOf(play))
            if (href && addressOf(href)) window.open(addressOf(href), '_blank', 'noopener')
          }}
        />
      </Paper>
      {pick && (
        <MentionPicker
          key={pick.typed === undefined ? pick.from : 'typed'}
          typed={pick.typed}
          words={pick.words}
          ids={pick.ids}
          many={pick.many}
          likelyFor={likelyFor}
          people={[...new Set([...mentioned.split('\n').map((x) => meant(doc, x)), ...(marks?.flatMap((m) => (m.asked ? [] : m.ids)) ?? [])])].filter((x) => getThing(doc, x))}
          onCreate={onMade}
          at={() => {
            const v = view.current, a = v?.coordsAtPos(Math.min(pick.from, v.state.doc.length), 1), b = v?.coordsAtPos(Math.min(pick.to, v.state.doc.length), -1)
            return a && b ? new DOMRect(a.left, a.top, a.top === b.top ? Math.max(1, b.right - a.left) : 1, b.bottom - a.top) : (host.current?.getBoundingClientRect() ?? new DOMRect())
          }}
          onChange={take}
          onRemove={pick.ids?.length || pick.own ? unlink : undefined}
          onClose={() => setPick(null)}
        />
      )}
      {choosing && <MediaPicker areas={((m) => m && areasOfFile(m))(mediaOf(id))} onPick={insertFiles} onClose={() => setChoosing(false)} />}
      {writing && !pick && !(raw && marked) && (!raw || onMark || plain) && (
        <EditorBar view={view} over={host}>
          {!raw &&
            (marked ? WORD_TOOLS : LINE_TOOLS).map((t) => (
              <BarButton key={t.key} label={t.label} on={has(t.key)} onClick={run(t.run)}>
                <t.icon />
              </BarButton>
            ))}
          {!raw && (
            <BarButton label={tr('common.connect')} on={has('mention')} onClick={run(link)}>
              {marked ? <Link /> : <AtSign />}
            </BarButton>
          )}
          {!raw && !marked && (
            <BarButton label={tr('mediaPicker.add')} onClick={() => setChoosing(true)}>
              <ImagePlus />
            </BarButton>
          )}
          {stamp && !marked && (
            <BarButton label={tr('textEditor.time-insert')} onClick={run(insertTime)}>
              <Clock />
            </BarButton>
          )}
          {onMark && !marked && (
            <BarButton label={tr('notes.add')} className="text-comment" onClick={run(insertNote)}>
              <AddComment />
            </BarButton>
          )}
          {plain && (
            <>
              {!raw && (
                <BarButton label={tr('textEditor.signs')} on={allSigns} onClick={run(toggleSigns)}>
                  <Markdown />
                </BarButton>
              )}
              <BarButton label={tr('common.done')} onClick={() => view.current?.contentDOM.blur()}>
                <Check />
              </BarButton>
            </>
          )}
        </EditorBar>
      )}
    </div>
  )
}

export const seedOf = (m: Media) => async () => decode(new Uint8Array(await (await mediaFile(m)).arrayBuffer()))
