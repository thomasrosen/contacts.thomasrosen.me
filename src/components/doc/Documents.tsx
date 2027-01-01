import { number, tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import { BookUser, Building, CalendarDays, ChefHat, ChevronDown, ChevronRight, Files as FilesIcon, Lightbulb, Loader, MapPin, MessageSquareText, Star, StickyNote, Users, Checklist } from '@/components/icons'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ComponentType, type CSSProperties, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useHere } from '@/hooks/useHere'
import type { PresenceState } from '@/hooks/useY'
import { LABEL_H, rowAt, stopsOf } from '@/lib/floating'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { whenText } from '@/model/events'
import { GRID_DEFAULTS, kindsChanged, partsChanged, sameSort, SHOWN_PARTS, type GridLook, type GridView, type ShownPart } from '@/model/gridViews'
import { dueText } from '@/model/tasks'
import { idsIn, liveFacts } from '@/model/facts'
import { filterActive, inPile, pictureIn, pileIn, type Filter } from '@/model/filter'
import { useDuplicateCount } from '@/model/inboxHere'
import { displayName, getThing, kindOf, liveThings, personSubInfo, resolveWho, seedExample } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { getRoots, KIND } from '@/model/schema'
import { partsText, placeTitle } from '@/model/places'
import { dayText } from '@/i18n/when'
import { PART_NAMES, useFiles, useParts, type Entry } from '../everything'
import { DOC_KINDS, docKind, hasPicture, type DocKind, type Media } from '@/model/media'
import { mediaOf } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { scopeOf, type Heap } from '@/model/piles'
import { GRID_GROUPS, GRID_SORTS, type GridGroup, type GridSort } from '@/model/gridOrder'
import { beginning } from '@/model/longText'
import { searchTexts, textNow } from '@/model/mediaText'
import { forgetScroll, GRID_SCROLL, lookNow, setLook, useKeptScroll, useLook, useUi } from '@/state/ui'
import { DropFrame } from '../DropFrame'
import { FloatingLabel, FloatingLabels } from '../FloatingLabel'
import { LetterIndex } from '../LetterIndex'
import { dragEnd, dragKind, dragOver, hasFiles, isVCard, useDragOver } from '../fileDrag'
import { ChoiceRow } from '../calendar/setting-row'
import { Segmented } from '../calendar/segmented'
import { OptionGroup, PickBadge, ViewOptions } from '../ViewOptions'
import { setReveal, showPhoto, tileOf } from '../photo/open'
import { StackRows, useStackChanges, useStacked } from '../photo/Stacks'
import { UploadRing } from '../photo/Steps'
import { askWhere, asksAreas, useDropFor } from '../ScreenDrop'
import { useFileSigns } from '../AreaPicker'
import { AreaSign } from '../AreaSign'
import { underStyle } from '../lying'
import { addDocuments, newGuide, pickDocuments, unhide } from './add'
import { DuplicatesRow } from '../Duplicates'
import { HereRow } from '../HereRow'
import { PresenceDots } from '../PresenceDots'
import { docFacts } from './DocThumb'
import { openFact } from '../facts/open'
import { FactStart } from '../facts/FactStart'
import { useFactsAsked } from '../facts/asked'
import { useNewFact } from '../facts/parts'
import { HelpButton } from '../Help'
import { Measured } from '../Measured'
import { noCallout } from '../PersonActions'
import { pickAll, useAllPicks } from '../picks'
import { DROP, FactLine, GridRow, isWords, ROW } from './GridRow'
import { isFile, KINDS, picksOf, useGridParts, type GridPart, type Tile } from './gridParts'
import { RecipeTile } from './RecipeTile'
import { EventTile, FactTile, FileTile, PersonTile, PlaceTile, TaskTile, TileDefs, TopicTile } from './FileTile'

/** Opens a document; found by its text: where the words are. */
export function openDocument(m: Media, query = '') {
  const part = query ? searchTexts(query).get(m.id) : undefined, at = part === undefined ? undefined : textNow(m.id)?.parts[part]
  useUi.getState().set({ docSpot: at ? { media: m.id, words: query, page: at.page, start: at.start } : null })
  showPhoto(m.id, { list: [m.id] })
}

/** The width of the grid on a phone, in px: there `across` tiles stand side by side. */
const PHONE = 358
/** How many stand next to each other in a width: more on a wider screen, but less than it is wider, so that tiles are larger there. */
export const columnsIn = (w: number, across: number) => Math.max(across, Math.round(across * (w / PHONE) ** 0.8))
const GAP = 20
/** Tiles narrower than this have smaller words below them, in px. */
const DENSE = 120
/** the name in up to two lines, what is below it in up to two, and room: below large tiles and below small ones */
const WORDS = 118, WORDS_DENSE = 88
/** The sizes to choose from, by how many fit on a phone. */
const SIZES = [4, 3, 2, 1] as const

/** Where a label stands: in a list a letter in the middle above the pictures, words where they begin. */
const labelPlace = (list: boolean) => (text: string) => (!list ? '' : [...text].length === 1 ? 'ml-[13px]' : 'ml-2')

/** A row: how much there is at all, what the view has at its top to write something down, that there are duplicates, a heading with how many there are below it, a small label in the list, or tiles side by side (`of`: what they stand under; `under`: the label of the first one, where it has no row of its own). */
type Line = { title: string } | { start: true } | { doubles: number } | { /** one's own location is missing; true: it may not be known */ where: boolean } | { head: GridPart } | { mark: string } | { tiles: Tile[]; under?: string; of: string }
const HEAD = 60
/** How high the rows are that say so themselves (Measured.tsx), by what they show and how wide it is: kept, so that one comes back to the same place. */
const tall = new Map<string, number>()
/** The fact of a line of the list. */
const factOf = (line: Line) => ('tiles' in line && line.tiles.length === 1 && line.tiles[0].part === 'fact' && !line.tiles[0].heap ? line.tiles[0].fact : undefined)
/** What a line of the list shows the first words of (GridRow.tsx), so it is as high as they need: a fact, a note, a text. */
function wordsOf(line: Line): { id: string; text: string; named: boolean } | undefined {
  const fact = factOf(line)
  if (fact) return { id: fact.id, text: fact.text, named: false }
  const [x] = 'tiles' in line && line.tiles.length === 1 ? line.tiles : [], m = x && !x.heap && isFile(x) ? mediaOf(x.id) : undefined
  return m && isWords(m) ? { id: m.id, text: beginning(textNow(m.id)?.parts ?? [], 400), named: true } : undefined
}
/** So many need to be under a heading for smaller labels between them. */
const FEW = 12

/** What each view is called, and what it says while there is nothing in it. */
const ABOUT: Record<GridView, { title: string; icon: ComponentType; empty?: string; hint?: string; /** a help of its own */ help?: string }> = {
  contacts: { title: tr('views.address-book'), icon: BookUser },
  files: { title: tr('common.files'), icon: FilesIcon },
  notes: { title: tr('common.notes'), icon: StickyNote, empty: tr('notes.empty') },
  recipes: { title: tr('views.recipes'), icon: ChefHat, empty: tr('recipes.empty'), hint: tr('recipes.empty-hint') },
  facts: { title: tr('common.facts'), icon: MessageSquareText, empty: tr('facts.empty'), help: 'facts' },
}

/**
 * Address book, files, notes, recipes and facts: what there is as a list with a line for each (GridRow.tsx), or as tiles. People, organisations,
 * places, events, tasks, facts, things, recipes, notes and every file, by what it is, by month, by label or all in one (gridParts.ts).
 * Each `view` can show all of it, `GRID_DEFAULTS` says what it begins with and how; the search narrows all of them down.
 * What is tapped opens next to it, a photo or file big. Files can be dropped anywhere.
 */
export function Documents({ view, presence }: { view: GridView; /** what others look at */ presence: PresenceState[] }) {
  const pile = pileIn(useApp().filter)
  return <Listed key={`${view} ${pile}`} at={view} pile={pile} presence={presence} />
}
/** `at`: which view it is; `pile`: the stack that is open, '' for everything. */
function Listed({ at, pile, presence }: { at: GridView; pile: string; presence: PresenceState[] }) {
  const { doc, user, filter, view } = useApp()
  const look = useLook(at), signs = useFileSigns()
  const trash = view === 'trash'
  // everything else there is, also on a stack (`wide`): not in a stack of files
  const whole = !pile, wide = whole || !!scopeOf(pile).all
  const { select, clickThing, selection } = useApp()
  const { all, list, counts, fileKind, inside, loading } = useFiles({ pile, whole: wide, kinds: look.kinds })
  // a picture or words that are looked for have an order of their own, or few results
  const stacked = useStacked(at)[0] && !trash && !pictureIn(filter), everything = useParts(wide)
  const { found: there, n: nFacts, open: openFacts, people: answered } = useFactsAsked(at === 'facts' && whole, everything)
  const parts = useMemo(() => (pile && wide ? new Map([...there].map(([part, list]) => [part, list.filter((x) => inside?.has(x.id))])) : there), [there, pile, wide, inside])
  // like in Apple's Contacts: one's own card first, whatever it is sorted by; not in what was searched for
  const people = parts.get('person'), me = resolveWho(doc, user), narrowed = !!filter.query.trim() || filterActive(filter)
  const mine = useMemo(() => (whole && !trash && !narrowed && look.parts.includes('person') ? people?.find((x) => x.id === me) : undefined), [whole, trash, narrowed, look.parts, people, me])
  const doubles = useDuplicateCount(!!mine)
  const asList = look.as === 'list', hasStart = at === 'facts' && whole && !trash
  // what was just added can be seen, whatever the view is narrowed down to; until that is changed
  const factShow = useUi((u) => u.factShow), here = JSON.stringify([filter, factShow]), { add } = useNewFact(), [sent, setSent] = useState<{ id: string; here: string }[]>([])
  const fresh = useMemo(() => {
    const known = parts.get('fact') ?? [], all = new Map(hasStart && sent.length ? liveFacts(doc).map((f) => [f.id, f]) : [])
    return sent.flatMap((s): Entry | Entry[] => known.find((x) => x.id === s.id) ?? (s.here === here && all.has(s.id) ? { part: 'fact', id: s.id, fact: all.get(s.id)! } : []))
  }, [doc, parts, sent, here, hasStart])
  const far = look.sort.by === 'distance', own = useHere(far)
  const { shown, names, wait } = useGridParts({ whole: wide, pile, look, stacked, trash, list, parts, fileKind, mine, fresh, here: own.at })
  const busy = loading || wait || (!!pile && !inside)
  /** How much the search finds that is not shown here. */
  const unseen = [...parts].reduce((n, [part, list]) => n + (look.parts.includes(part as ShownPart) ? 0 : list.length), all.length - list.length)
  const pictures = useMemo(() => list.filter((m) => !('mime' in m) || hasPicture(m as Media)).map((m) => m.id), [list])
  const things = filter.tokens.filter((t) => t.k === 'thing').map((t) => t.id)
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null), bar = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0), [ctl, setCtl] = useState(44)
  useLayoutEffect(() => {
    const el = grid.current!, read = () => (setWidth(el.clientWidth), setCtl(bar.current!.offsetHeight))
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const { across } = look, columns = asList ? 1 : columnsIn(width, across)
  // recipes among themselves are large pictures with their name on them
  const covers = !asList && !stacked && !look.kinds.length && look.parts.join() === 'recipe'
  const gap = covers ? (across > 2 ? 8 : 12) : columns > 1 && (width - GAP * (columns - 1)) / columns < DENSE ? GAP * 0.6 : GAP
  const side = (width - gap * (columns - 1)) / columns, dense = side < DENSE, words = covers ? gap : dense ? WORDS_DENSE : WORDS, high = asList ? ROW : side + words
  /** All rows from top to bottom. */
  const { lines, /** sorted by name: under which heading which letter begins, and in which row */ marks } = useMemo(() => {
    const lines: Line[] = [], marks: { letter: string; part: string; row: number; /** it is the first in its row */ leads: boolean }[] = []
    if (whole && shown.length) {
      const n = list.length + [...parts].reduce((sum, [part, list]) => sum + (look.parts.includes(part as ShownPart) ? list.length : 0), 0)
      lines.push({ title: trash ? `${number(n)} ${tr('list.in-trash')}` : tr('list.n', { n }) })
      if (doubles) lines.push({ doubles })
    }
    if (far && !own.at && shown.length) lines.push({ where: own.denied })
    if (hasStart) lines.push({ start: true })
    for (const part of shown) {
      if (part.title) lines.push({ head: part })
      // below a heading with little under it they would only be in the way
      const labels = part.marks ?? [], said = !part.title || part.tiles.length >= FEW
      let next = 0
      for (let i = 0; i < part.tiles.length; i += columns) {
        // in a list each label has a line of its own; between tiles that would tear holes
        const row = lines.length
        if (asList && said && labels[next]?.at === i) lines.push({ mark: labels[next].label })
        for (; labels[next]?.at < i + columns; next++) if (!labels[next].wide) marks.push({ letter: labels[next].label, part: part.key, row, leads: labels[next].at === i })
        lines.push({ tiles: part.tiles.slice(i, i + columns), of: part.key, under: asList || !said ? undefined : labels.findLast((l) => l.at <= i)?.label })
      }
    }
    return { lines, marks }
  }, [shown, columns, asList, whole, trash, doubles, parts, list, look.parts, hasStart, far, own.at, own.denied])
  const tallKey = (line: Line) => ('head' in line ? `head:${line.head.title} ${line.head.n}` : 'start' in line ? 'start' : asList ? (wordsOf(line)?.id ?? '') : '')
  const heightOf = (line: Line) => {
    if ('title' in line) return HEAD
    // a long name takes several lines
    if ('head' in line) return tall.get(`${tallKey(line)} ${width}`) ?? HEAD
    if ('mark' in line) return LABEL_H
    if ('doubles' in line || 'where' in line) return ROW
    const key = tallKey(line)
    // until it was there once it is guessed by its words
    if (!key) return high
    const words = wordsOf(line), known = tall.get(`${key} ${width}`)
    if (known !== undefined || !words) return known ?? 80
    const room = Math.max(200, width > 704 ? width * 0.5 : width - 90)
    return 36 + 24 * ((words.named ? 1 : 0) + Math.min(4, words.text.split('\n').reduce((n, l) => n + Math.ceil((l.length * 8) / room), 0)))
  }
  const [grown, setGrown] = useState(0), moved = useRef(0)
  const onHeight = (i: number, h: number) => {
    const before = heightOf(lines[i]), key = `${tallKey(lines[i])} ${width}`
    const known = tall.has(key)
    if (tall.get(key) === h) return
    tall.set(key, h)
    if (before === h) return
    // what is above the top pushes nothing around that is seen; what only comes in there neither
    if (starts[i] + (known ? before : 0) < box.current!.scrollTop) moved.current += h - before
    setGrown((n) => n + 1)
  }
  // what is being written does not go away while one looks around
  const kept = useMemo(() => lines.flatMap((line, i) => ('start' in line ? [i] : [])), [lines])
  // there can be tens of thousands: only the rows to be seen are there
  const rows = useVirtualizer({ count: width ? lines.length : 0, getScrollElement: () => box.current, estimateSize: (i) => heightOf(lines[i]), overscan: asList ? 8 : 3, rangeExtractor: (range) => [...new Set([...kept, ...defaultRangeExtractor(range)])].sort((a, b) => a - b) })
  const { starts, lanes } = useMemo(() => {
    let y = 0
    const starts = lines.map((line) => (y += heightOf(line)) - heightOf(line))
    const { heads, marks } = stopsOf(lines.map((line, i) => ({ start: starts[i], ...('head' in line ? { head: line.head.title, folded: line.head.folded } : 'mark' in line ? line : 'tiles' in line ? { under: line.under } : {}) })))
    return { starts, lanes: [marks, heads] }
  }, [lines, high, width, grown]) // eslint-disable-line react-hooks/exhaustive-deps
  useLayoutEffect(() => {
    rows.measure()
    if (moved.current) box.current!.scrollTop += moved.current
    moved.current = 0
  }, [rows, starts])
  // the first heading stands beside the buttons
  const beside = !!lines[0] && ('head' in lines[0] || 'title' in lines[0])
  // the labels float in the middle of the row of buttons: how far below the top of the list that is
  const lead = beside ? HEAD - 28 - LABEL_H / 2 : -(ctl / 2 + LABEL_H / 2 + 20)
  /** The row behind the floating labels. */
  const [top, setTop] = useState(-1), [held, setHeld] = useState(false)
  // the last letters can't reach the top: the one that was picked counts until something scrolls
  const [chosen, setChosen] = useState({ mark: marks[0], top: -2 })
  // else the letter of the first tile in the row at the top, under a heading the first one there
  const current = (chosen.top === top ? marks.find((m) => m.part === chosen.mark?.part && m.letter === chosen.mark.letter) : undefined) ?? (lines[top] && 'head' in lines[top] ? marks.find((m) => m.row > top) : undefined) ?? marks.findLast((m) => m.row < top || (m.row === top && m.leads)) ?? marks[0]
  // each heading has an alphabet of its own: the letters are those of the one that is seen
  const letters = marks.filter((m) => m.part === current?.part), jumps = letters.length > 1 && rows.getTotalSize() > (rows.scrollRect?.height ?? 0)
  const jump = (i: number) => {
    const el = box.current!
    el.scrollTop = starts[letters[i].row] - lead
    const top = rowAt(starts, el.scrollTop + lead)
    setTop(top)
    setChosen({ mark: letters[i], top })
  }
  useKeptScroll(box, GRID_SCROLL[at], pile)
  /** There is nothing to list. */
  const bare = !lines.some((l) => 'tiles' in l || 'head' in l)
  // all of it can be chosen, also what is scrolled out of sight; nothing in the trash
  useAllPicks(box, () => (trash ? [] : lines.flatMap((l) => ('tiles' in l ? l.tiles : [])).flatMap((x) => (x.mine ? [] : picksOf(x)))))
  // a picture that was paged to flies back to its own place
  const seen = useRef({ lines, rows })
  useEffect(() => {
    seen.current = { lines, rows }
  })
  useEffect(() => {
    setReveal((id) => {
      if (tileOf(id)) return
      const { lines, rows } = seen.current, i = lines.findIndex((l) => 'tiles' in l && l.tiles.some((x) => (x.heap?.list ?? [x]).some((e) => isFile(e) && e.id === id)))
      if (i >= 0) rows.scrollToIndex(i, { align: 'center' })
    })
    return () => setReveal(null)
  }, [])
  /** It is what the panel next to the grid shows. */
  const isOpen = (x: Tile) => !x.heap && (x.part === 'person' || x.part === 'org' ? selection.kind === 'things' && selection.ids.includes(x.id) : (x.part === 'place' || x.part === 'event' || x.part === 'task' || x.part === 'topic') && selection.kind === x.part && selection.id === x.id)
  const openIt = (x: Tile, e: { metaKey: boolean; ctrlKey: boolean; currentTarget: HTMLElement }) => {
    if (x.heap) return openStack(at, filter, x.heap.pile.id)
    if (x.part === 'person' || x.part === 'org') return clickThing(x.id, e.metaKey || e.ctrlKey)
    if (x.part === 'place' || x.part === 'event' || x.part === 'task' || x.part === 'topic') return select({ kind: x.part, id: x.id })
    if (x.part === 'fact') return openFact(doc, user, x.fact)
    const m = mediaOf(x.id)
    if (!m) return
    if (hasPicture(m)) showPhoto(m.id, { list: pictures.includes(m.id) ? pictures : [m.id], from: e.currentTarget.querySelector<HTMLElement>('[data-media]') ?? undefined })
    else openDocument(m, query)
  }
  const changed = partsChanged(at, look) + kindsChanged(at, look) > 0
  const nobody = at === 'contacts' && whole && !trash && !lines.length && !liveThings(doc).some(([, t]) => [KIND.person, KIND.org].includes(kindOf(t) as 'person'))
  const zone = useId(), over = useDragOver(zone)
  const onDrag = (e: DragEvent) => {
    // contacts are imported (ScreenDrop)
    if (!hasFiles(e.dataTransfer) || dragKind(e.dataTransfer) === 'vcard' || !e.currentTarget.contains(e.target as Node)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, 'other')
  }
  return (
    <div
      className="absolute inset-0 bg-(--ground)"
      onDragEnter={onDrag}
      onDragOver={onDrag}
      onDrop={(e) => {
        if (!hasFiles(e.dataTransfer) || [...e.dataTransfer.files].some(isVCard)) return
        e.preventDefault()
        e.stopPropagation()
        dragEnd()
        // where there are areas to choose from it asks first, else it is uploaded right away
        if (asksAreas(doc)) return askWhere([...e.dataTransfer.files], things, { as: 'files' })
        void addDocuments([...e.dataTransfer.files], user, things).then((ids) => {
          unhide(ids)
          // where they are not shown one is led to them
          const { kinds } = lookNow(at)
          if (ids.some((id) => !kinds.includes(docKind(mediaOf(id)!)))) useUi.getState().go({ view: 'files' })
        })
      }}
    >
      <h1 className="sr-only">{ABOUT[at].title}</h1>
      <TileDefs />
      <div ref={box} className={cn('h-full overflow-y-auto overscroll-contain', jumps && '[scrollbar-width:none]', 'pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]')}>
        <div className="mx-auto max-w-[90rem] px-1">
          {/* stays while the tiles scroll below it (counted from the padding above); next to the first heading if there is one */}
          <div ref={bar} className={cn('pointer-events-none sticky -top-2 z-10 -mt-2 -mr-1 flex h-(--ctl) items-center justify-end gap-2 [&>*]:pointer-events-auto', !beside && 'mb-5')} style={beside ? { marginBottom: `calc(var(--ctl) / -2 - ${HEAD - 28}px)` } : undefined}>
            <div className="mr-auto flex min-w-0 gap-1.5">
              <FloatingLabels box={box} lanes={lanes} starts={starts} lead={lead} still={held} onRow={setTop} className={labelPlace(asList)} />
            </div>
            <KindFilter view={at} parts={wide ? new Map(SHOWN_PARTS.map((p) => [p, parts.get(p)?.length ?? 0])) : undefined} files={counts} />
            <KindOptions view={at} groups={whole} stacks={!trash && !pictureIn(filter)} />
          </div>
          {/* room for the letters, also while all fits: else its width would change how high it is */}
          <div ref={grid} className={cn('group/grid @container/grid relative', marks.length > 1 && 'mr-3')} data-dense={dense || undefined} style={{ height: rows.getTotalSize() }}>
            {rows.getVirtualItems().map((row) => {
              const line = lines[row.index]
              if (!line) return null
              if ('where' in line) return <div key="where" className="absolute inset-x-0 top-0" style={{ transform: `translateY(${row.start}px)`, height: ROW }}><HereRow denied={line.where} onRetry={own.retry} /></div>
              if ('title' in line || 'doubles' in line)
                return (
                  <div key={'title' in line ? 'title' : 'doubles'} className="absolute inset-x-0 top-0 flex items-end" style={{ transform: `translateY(${row.start}px)`, height: 'title' in line ? HEAD : ROW }}>
                    {'title' in line ? <><h2 className="truncate pb-3 text-2xl font-bold tracking-tight tabular-nums">{line.title}</h2>{ABOUT[at].help && <span className="ml-2 pb-3.5"><HelpButton id={ABOUT[at].help} size="sm" /></span>}</> : <DuplicatesRow n={line.doubles} />}
                  </div>
                )
              // from the top on, the one on glass stands for it
              if ('mark' in line) return row.index > top && <FloatingLabel key={`mark:${row.index}`} plain text={line.mark} className={cn('absolute top-0 left-0', labelPlace(true)(line.mark))} style={{ transform: `translateY(${row.start}px)` }} />
              if ('head' in line)
                return (
                  <Measured width={width} key={line.head.key} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${row.start}px)` }} onHeight={(h) => onHeight(row.index, h)}>
                    <button
                      className="flex min-h-(--head) w-full items-end gap-2 pt-4 pb-3 text-left"
                      style={{ '--head': `${HEAD}px` } as CSSProperties}
                      aria-expanded={!line.head.folded}
                      onClick={() => setLook(at, { folded: line.head.folded ? look.folded.filter((p) => p !== line.head.key) : [...look.folded, line.head.key] }, false)}
                    >
                      <h2 className="min-w-0 text-2xl font-bold tracking-tight wrap-anywhere">{line.head.title}</h2>
                      <span className="pb-0.5 text-base text-muted-foreground tabular-nums">{number(line.head.n)}</span>
                      {line.head.folded ? <ChevronRight className="mb-1 size-5 shrink-0 text-muted-foreground" /> : <ChevronDown className="mb-1 size-5 shrink-0 text-muted-foreground" />}
                    </button>
                  </Measured>
                )
              const fact = asList ? factOf(line) : undefined
              if ('start' in line || fact)
                return (
                  <Measured width={width} key={fact && 'of' in line ? `fact:${fact.id}:${line.of === 'fresh' ? '' : line.of}` : 'start'} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${row.start}px)` }} onHeight={(h) => onHeight(row.index, h)}>
                    {fact ? (
                      <FactLine fact={fact} />
                    ) : (
                      <FactStart
                        n={nFacts}
                        open={openFacts}
                        people={answered}
                        onAdd={(draft) => {
                          setSent([{ id: add(draft), here }, ...sent])
                        }}
                      />
                    )}
                  </Measured>
                )
              if (asList) {
                const [x] = line.tiles, m = isFile(x) ? mediaOf(x.id) : undefined
                const entry = <GridRow x={x} open={isOpen(x)} onOpen={(e) => openIt(x, e)} name={x.heap && names.get(x.heap.pile.id)} signs={m && signs?.(m)} presence={presence} />
                if (wordsOf(line)) return <Measured width={width} key={`words:${x.id}:${line.of}`} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${row.start}px)` }} onHeight={(h) => onHeight(row.index, h)}>{entry}</Measured>
                return (
                  <div key={`${x.part}:${x.heap?.pile.id ?? x.id}:${row.index}`} className="absolute inset-x-0 top-0" style={{ transform: `translateY(${row.start}px)`, height: ROW }}>
                    {entry}
                  </div>
                )
              }
              return (
                <div key={row.key} className="absolute inset-x-0 top-0 grid" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: gap }}>
                  {line.tiles.map((x) => {
                    if (x.heap) return <Stack key={x.heap.pile.id} at={at} x={x} heap={x.heap} side={side} name={names.get(x.heap.pile.id)!} />
                    if (x.part === 'person' || x.part === 'org') {
                      return <WhoTile key={(x.mine ? 'mine:' : '') + x.id} x={x} side={side} open={isOpen(x)} onOpen={(e) => openIt(x, e)} presence={presence} />
                    }
                    if (x.part === 'place') return <ThingButton key={x.id} pick={x.id} tile={<PlaceTile place={x.place} />} name={placeTitle(x.place)} facts={x.place.name ? [partsText(x.place.parts).replace(/\s*\n\s*/g, ', ')].filter(Boolean) : []} open={isOpen(x)} onClick={(e) => openIt(x, e)} />
                    if (x.part === 'event') return <ThingButton key={x.id} pick={x.id} tile={<EventTile event={x.event} />} name={x.event.title || tr('common.event')} facts={[whenText(x.event)].filter(Boolean)} open={isOpen(x)} onClick={(e) => openIt(x, e)} />
                    if (x.part === 'task') return <ThingButton key={x.id} pick={x.id} tile={<TaskTile task={x.task} />} name={x.task.title || tr('common.task')} facts={[dueText(x.task)].filter(Boolean)} open={isOpen(x)} onClick={(e) => openIt(x, e)} />
                    if (x.part === 'topic') return <ThingButton key={x.id} pick={x.id} tile={<TopicTile />} name={x.topic.name} facts={x.topic.facts ? [tr('topics.n-facts', { n: x.topic.facts })] : []} open={isOpen(x)} onClick={(e) => openIt(x, e)} />
                    if (x.part === 'fact') {
                      const about = [...new Set(idsIn(x.fact))].map((id) => displayName(getThing(doc, id))).filter(Boolean)
                      return <ThingButton key={x.id} pick={x.id} tile={<FactTile fact={x.fact} />} name={about.slice(0, 2).join(', ') || tr('common.fact')} facts={[dayText(x.fact.at)]} onClick={(e) => openIt(x, e)} />
                    }
                    const m = mediaOf(x.id)
                    // its entry comes in a moment
                    if (!m) return <span key={x.id} className="m-[4%] aspect-square rounded-md bg-foreground/[0.06]" />
                    if (covers) return <RecipeTile key={m.id} m={m} onOpen={(e) => openIt(x, e)} />
                    return (
                      <button key={m.id} data-pick={m.deletedAt ? undefined : filePick(m.id)} className={tileClass} onClick={(e) => openIt(x, e)}>
                        <span className="relative block">
                          <FileTile m={m} />
                          <UploadRing id={m.id} className="absolute top-2 right-2" />
                          {signs && <AreaSign colors={signs(m)} className="absolute top-2 left-2" />}
                        </span>
                        <TileName name={docTitle(m)} facts={docFacts(m)} />
                      </button>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
        {bare && busy && <Loader className="mx-auto mt-16 size-7 animate-spin text-muted-foreground" />}
        {bare && !busy && (
          <Empty fill={!lines.length} icon={ABOUT[at].icon} title={trash ? tr('common.trash-empty') : nobody ? tr('common.contacts-empty') : hasStart && nFacts && factShow === 'open' ? tr('factPages.all-linked') : narrowed || changed ? tr('common.no-results') : ABOUT[at].empty} text={trash || narrowed || changed ? undefined : ABOUT[at].hint} className="pr-(--pane-r) pl-(--pane-l)">
            {(narrowed || trash) && unseen > 0 && (
              <Button variant="secondary" className="h-11 rounded-full px-5 text-base" onClick={() => setLook(at, { parts: [...SHOWN_PARTS], kinds: [...DOC_KINDS] })}>
                {tr('everything.show-all')}
              </Button>
            )}
            {nobody && !narrowed && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => seedExample(doc, user)}>
                {tr('list.create-examples')}
              </Button>
            )}
            {at === 'recipes' && !trash && !narrowed && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void newGuide('recipe', user)}>
                {tr('recipes.add')}
              </Button>
            )}
            {at === 'files' && !trash && !all.length && !narrowed && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void pickDocuments(user, things)}>
                {tr('documents.file-add')}
              </Button>
            )}
          </Empty>
        )}
      </div>
      {jumps && <LetterIndex className="absolute top-[calc(var(--toolbar-top)+var(--ctl)+0.5rem)] right-[calc(var(--pane-r)+var(--safe-r))] bottom-[calc(var(--edge-b)+4.5rem)] z-20" letters={letters.map((m) => m.letter)} active={letters.indexOf(current!)} onPick={jump} onHeld={setHeld} />}
      <DropFrame label={over ? tr('common.drop-here') : ''} icon={<FilesIcon />} className="z-30" />
    </div>
  )
}

/** What the sizes are called, by how much larger they are than the usual one. */
const SIZE_NAMES: Record<string, string> = { '-2': tr('everything.very-compact'), '-1': tr('everything.compact'), 0: tr('everything.default'), 1: tr('everything.large'), 2: tr('everything.very-large') }
/** How large tiles are, to choose from a menu; `usual`: how many stand side by side at first. */
function SizeRow({ across, usual, onChange }: { across: number; usual: number; onChange: (across: (typeof SIZES)[number]) => void }) {
  return <ChoiceRow label={tr('everything.size')} value={String(across)} options={SIZES.map((n) => ({ value: String(n), label: SIZE_NAMES[usual - n] }))} onChange={(n) => onChange(Number(n) as (typeof SIZES)[number])} />
}
/** The way something is sorted. */
const DirectionRow = ({ desc, onChange }: { desc: boolean; onChange: (desc: boolean) => void }) => (
  <ChoiceRow label={tr('recipes.direction')} value={desc ? 'desc' : 'asc'} options={[{ value: 'asc', label: tr('common.ascending') }, { value: 'desc', label: tr('common.descending') }]} onChange={(v) => onChange(v === 'desc')} />
)

const GRID_SORT_NAMES: Record<GridSort['by'], string> = { relevant: tr('sort.relevance'), name: tr('common.name'), familyName: tr('common.last-name'), kind: tr('common.type'), date: tr('common.date'), distance: tr('everything.distance'), updated: tr('common.changed'), created: tr('common.added') }
const GRID_GROUP_NAMES: Record<GridGroup, string> = { none: tr('everything.group-none'), kind: tr('common.type'), date: tr('common.date'), label: tr('thing.category'), place: tr('common.place') }
/** What the tiles are sorted by; `groups`: also what they are grouped by. */
function GridRows({ view, look: { sort, by: group }, groups }: { view: GridView; look: GridLook; groups?: boolean }) {
  return (
    <OptionGroup>
      {/* each starts the way one expects: A before Z, but the most relevant and the newest first */}
      <ChoiceRow label={tr('everything.sort-by')} value={sort.by} options={GRID_SORTS.map((value) => ({ value, label: GRID_SORT_NAMES[value] }))} onChange={(by) => by !== sort.by && setLook(view, { sort: { by, desc: ['relevant', 'date', 'updated', 'created'].includes(by) } })} />
      <DirectionRow desc={sort.desc} onChange={(desc) => setLook(view, { sort: { ...sort, desc } })} />
      {groups && <ChoiceRow label={tr('everything.group-by')} value={group} options={GRID_GROUPS.map((value) => ({ value, label: GRID_GROUP_NAMES[value] }))} onChange={(by) => setLook(view, { by })} />}
    </OptionGroup>
  )
}

const LAYOUTS: { value: 'tiles' | 'list'; label: string }[] = [{ value: 'list', label: tr('common.list') }, { value: 'tiles', label: tr('everything.tiles') }]
const PART_ICONS: Record<ShownPart, ReactNode> = { person: <Users />, org: <Building />, place: <MapPin />, event: <CalendarDays />, task: <Checklist />, fact: <MessageSquareText />, topic: <Lightbulb />, recipe: <ChefHat />, note: <StickyNote /> }

/** Without what is in it already, else with it, in the order of all. */
const toggled = <T,>(all: readonly T[], on: T[], x: T) => all.filter((y) => (y === x ? !on.includes(y) : on.includes(y)))

/**
 * What a view shows: a badge for each part that is there and for each kind of file, to switch it on or off. `parts`:
 * how many there are of each, none where there are only files; `files`: the same for the kinds of files.
 */
export function KindFilter({ view, parts, files }: { view: GridView; parts?: Map<ShownPart, number>; files: Map<DocKind, number> }) {
  const look = useLook(view), usual = GRID_DEFAULTS[view]
  // what there is none of is only there to be switched back
  const offered = <T,>(n: number | undefined, on: T[], usual: T[], x: T) => !!n || on.includes(x) !== usual.includes(x)
  const some = SHOWN_PARTS.filter((p) => parts && offered(parts.get(p), look.parts, usual.parts, p)), kinds = KINDS.filter(({ kind }) => offered(files.get(kind), look.kinds, usual.kinds, kind))
  if (!some.length && !kinds.length) return null
  return (
    <ViewOptions show help="views" changed={[parts ? partsChanged(view, look) : 0, kindsChanged(view, look)]} onReset={() => setLook(view, { ...(parts ? { parts: usual.parts } : {}), kinds: usual.kinds })}>
      {some.length > 0 && (
        <OptionGroup badges>
          {some.map((p) => (
            <PickBadge key={p} icon={PART_ICONS[p]} label={PART_NAMES[p]} n={parts!.get(p) ?? 0} on={look.parts.includes(p)} onClick={() => setLook(view, { parts: toggled(SHOWN_PARTS, look.parts, p) })} />
          ))}
        </OptionGroup>
      )}
      {kinds.length > 0 && (
        <OptionGroup title={some.length ? tr('common.files') : undefined} badges>
          {kinds.map(({ kind, label }) => (
            <PickBadge key={kind} label={label} n={files.get(kind) ?? 0} on={look.kinds.includes(kind)} onClick={() => setLook(view, { kinds: toggled(DOC_KINDS, look.kinds, kind) })} />
          ))}
        </OptionGroup>
      )}
    </ViewOptions>
  )
}

/**
 * How a view shows it: whether it has tiles or lines, how large the tiles are,
 * what they are sorted and with `groups` grouped by and, with `stacks`, whether all lies on stacks.
 */
export function KindOptions({ view, groups, stacks }: { view: GridView; groups?: boolean; stacks?: boolean }) {
  const look = useLook(view), usual = GRID_DEFAULTS[view]
  // what is grouped by date or label has its stacks made by that
  const own = groups && (look.by === 'date' || look.by === 'label'), piles = useStackChanges(view, own)
  const reset = () => {
    setLook(view, { across: usual.across, as: usual.as, sort: usual.sort, ...(groups ? { by: usual.by } : {}) })
    if (stacks) piles.reset()
  }
  return (
    <ViewOptions help="views" changed={[look.as !== usual.as, look.across !== usual.across, !sameSort(look.sort, usual.sort), !!groups && look.by !== usual.by, ...(stacks ? piles.changed : [])]} onReset={reset}>
      <Segmented label={tr('common.view-label')} value={look.as} options={LAYOUTS} onChange={(as) => setLook(view, { as })} />
      <GridRows view={view} look={look} groups={groups} />
      {/* a line has one height */}
      {look.as === 'tiles' && (
        <OptionGroup>
          <SizeRow across={look.across} usual={usual.across} onChange={(across) => setLook(view, { across }, false)} />
        </OptionGroup>
      )}
      {stacks && (
        <OptionGroup help="stacks" title={tr('viewOptions.layout')}>
          <StackRows grid={view} own={own} />
        </OptionGroup>
      )}
    </ViewOptions>
  )
}

/** A tile with its name; chosen it has a line around both. */
const tileClass = 'min-w-0 self-start rounded-xl text-left [--pick-gap:4px]'
/** Something that is no file: its tile and its name, to open it next to the grid. */
function ThingButton({ pick, tile, name, facts, open, onClick }: { /** its id, to choose it by */ pick: string; tile: ReactNode; name: string; facts: string[]; open?: boolean; onClick: (e: MouseEvent<HTMLElement>) => void }) {
  return (
    <button data-pick={pick} className={tileClass} onClick={onClick}>
      {tile}
      <TileName name={name} facts={facts} open={open} />
    </button>
  )
}

/** A person or an organisation: takes files that are dropped on it. Its menu is the one of all (PersonMenus), as in a line (GridRow.tsx). */
function WhoTile({ x, side, open, onOpen, presence }: { x: Tile & { part: 'person' | 'org' }; side: number; open: boolean; onOpen: (e: MouseEvent<HTMLElement>) => void; presence: PresenceState[] }) {
  const { doc } = useApp(), { over, drop } = useDropFor(x.id)
  const sub = x.mine ? tr('list.my-card') : x.part === 'org' ? orgSubInfo(doc, x.id, x.t) : personSubInfo(doc, x.id, x.t)
  return (
    <button {...drop} data-pick={x.id} className={cn(tileClass, noCallout, over && DROP)} onClick={onOpen}>
      <span className="relative block">
        <PersonTile thing={x.t} side={side} />
        <span className="absolute top-2 right-2"><PresenceDots who={presence.filter((s) => s.focus === x.id)} /></span>
      </span>
      <TileName name={x.name} facts={[sub].filter(Boolean)} open={open} star={getRoots(doc).core.has(x.id)} />
    </button>
  )
}

/** The name under a tile, and what else there is to say in the line below it. */
function TileName({ name, facts, open, star }: { name: string; facts: string[]; /** it is one of the most important */ star?: boolean; /** it is what the panel shows */ open?: boolean }) {
  return (
    <>
      <span className="mt-2.5 line-clamp-2 text-center text-base leading-5 font-medium break-words group-data-dense/grid:mt-1.5 group-data-dense/grid:text-sm group-data-dense/grid:leading-4">{open ? <span className="rounded-md bg-blue-600 box-decoration-clone px-1.5 py-0.5 text-white">{name}</span> : name}{star && <Star filled className="ml-1 inline size-3 align-baseline text-amber-400" />}</span>
      {/* what does not fit goes to the next line as a whole. The dot is painted on the space between: at the end of a line that has no width, so the dot is gone too */}
      <span className="block text-center text-sm text-muted-foreground group-data-dense/grid:text-xs">
        {facts.map((fact, i) => (
          <Fragment key={fact}>
            {i > 0 && <span className="bg-[radial-gradient(circle,currentColor_0.7px,transparent_1.2px)] [word-spacing:0.5em]"> </span>}
            <span className="inline-block max-w-full truncate align-bottom">{fact}</span>
          </Fragment>
        ))}
      </span>
    </>
  )
}

function openStack(at: GridView, filter: Filter, id: string) {
  forgetScroll(id)
  useUi.getState().go({ view: at, filter: inPile(filter, id) })
}

/** What stands for something in the grid, without its name. */
function Drawing({ x, side }: { x: Tile; side: number }) {
  if (x.part === 'person' || x.part === 'org') return <PersonTile thing={x.t} side={side} />
  if (x.part === 'place') return <PlaceTile place={x.place} />
  if (x.part === 'event') return <EventTile event={x.event} />
  if (x.part === 'task') return <TaskTile task={x.task} />
  if (x.part === 'topic') return <TopicTile />
  if (x.part === 'fact') return <FactTile fact={x.fact} />
  const m = mediaOf(x.id)
  // its entry comes in a moment
  return m ? <FileTile m={m} /> : <span className="block aspect-square w-full rounded-md bg-foreground/[0.06]" />
}
/** What lies on each other, the best one on top; a tap opens the stack. */
function Stack({ at, x, heap: { pile, list }, side, name: { title, sub } }: { at: GridView; x: Tile; heap: Heap<Tile>; side: number; name: { title: string; sub: string } }) {
  const { filter } = useApp(), n = list.length, here = new Map(list.map((e) => [e.id, e]))
  const under = [...new Set([...pile.cover.filter((id) => here.has(id)), ...list.slice(0, 3).map((e) => e.id)])].filter((id) => id !== x.id).slice(0, 2)
  return (
    <button {...pickAll(picksOf(x))} className={cn('file-stack', tileClass)} title={[title, sub, tr('everything.stack-n', { n })].filter(Boolean).join(' · ')} data-pile={pile.id} onClick={() => openStack(at, filter, pile.id)}>
      <span className="relative block">
        {under.map((id, i) => (
          // looks out from under the one on top
          <span key={id} aria-hidden className="is-under absolute inset-0 block scale-[0.86]" style={underStyle(x.id, i) as CSSProperties}>
            <Drawing x={here.get(id)!} side={side} />
          </span>
        )).reverse()}
        <span className="relative block scale-[0.86]"><Drawing x={x} side={side} /></span>
        <span className="map-count top-[2%]! right-[2%]!">{number(n)}</span>
      </span>
      <TileName name={title} facts={sub ? sub.split(' · ') : []} />
    </button>
  )
}
