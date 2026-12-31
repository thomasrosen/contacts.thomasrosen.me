import { number, tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Building, CalendarDays, ChefHat, ChevronDown, ChevronRight, Files as FilesIcon, GridView, Lightbulb, Loader, MapPin, MessageSquareText, StickyNote, Users, Checklist } from '@/components/icons'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { docTitle } from '@/model/documents'
import { whenText } from '@/model/events'
import { dueText } from '@/model/tasks'
import { PARTS, type Part } from '@/model/everything'
import { idsIn } from '@/model/facts'
import { EMPTY_FILTER, inPile, pictureIn, pileIn, type Sort } from '@/model/filter'
import { displayName, getThing, personSubInfo } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { partsText, placeTitle } from '@/model/places'
import { dayText } from '@/i18n/when'
import { PART_NAMES, useFiles, useParts, type Entry } from '../everything'
import { hasPicture, type DocKind, type Media } from '@/model/media'
import type { Shown } from '@/model/mediaMany'
import { mediaOf } from '@/model/mediaStore'
import { filePick } from '@/model/picks'
import { heap, type Heap } from '@/model/piles'
import { usePile } from '@/model/stacked'
import { searchTexts, textNow } from '@/model/mediaText'
import { forgetScroll, useKeptScroll, useUi } from '@/state/ui'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { Segmented } from '../calendar/segmented'
import { ChoiceRow } from '../calendar/setting-row'
import { OptionGroup, PickBadge, ViewOptions } from '../ViewOptions'
import { setReveal, showPhoto, tileOf } from '../photo/open'
import { StackRows, StacksButton, usePileNames, useStackChanges, useStacked } from '../photo/Stacks'
import { UploadRing } from '../photo/Steps'
import { askWhere, asksAreas } from '../ScreenDrop'
import { useFileSigns } from '../AreaPicker'
import { AreaSign } from '../AreaSign'
import { pick } from '../prints'
import { addDocuments, pickDocuments, unhide } from './add'
import { docFacts } from './DocThumb'
import { FactSheet } from '../facts/FactSheet'
import { noCallout, PersonContextMenu } from '../PersonActions'
import { pickAll, useAllPicks } from '../picks'
import { EventTile, FactTile, FileTile, PersonTile, PlaceTile, TaskTile, TileDefs, TopicTile } from './FileTile'

const KINDS: { kind: DocKind; label: string }[] = [
  { kind: 'image', label: tr('common.photos') },
  { kind: 'video', label: tr('documents.videos') },
  { kind: 'pdf', label: 'PDFs' },
  { kind: 'table', label: tr('documents.tables') },
  { kind: 'text', label: tr('documents.texts') },
  { kind: 'audio', label: tr('common.audio') },
  { kind: 'file', label: tr('documents.others') },
]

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
const DEFAULT_ACROSS = 3

/** A row of the grid: the name of a part with how many there are, or tiles side by side. */
type Line = { head: Part; n: number; folded: boolean } | { tiles: Entry[] }
const HEAD = 60

/**
 * The grid: everything there is as tiles, by what it is. People, organisations, places, events, facts, things, recipes,
 * notes and every file, the newest first; the search narrows all of them down, its window leaves kinds out. What is
 * tapped opens next to it, a photo or file big. A stack that is open, and the trash, only have files. Files can be dropped anywhere.
 */
export function Documents() {
  const pile = pileIn(useApp().filter)
  return <Files key={pile} pile={pile} />
}
/** Every note, also those on something. */
export const Notes = () => <Files pile="" sheets />
const FILES = new Set<Part>(['recipe', 'note', 'file'])
const NONE: Shown[] = [], NO_HEAPS = new Map<string, Heap<Shown>>(), NO_STACKS = new Map<string, string[]>()
/** `pile`: the stack that is open, '' for everything; `sheets`: the notes, not the files. */
function Files({ pile, sheets = false }: { pile: string; sheets?: boolean }) {
  const { doc, user, filter, view } = useApp()
  const hidden = useUi((u) => u.docsHidden), signs = useFileSigns()
  const trash = view === 'trash', by = useUi((u) => u.docsBy)
  // everything else there is: not among the notes, and not in a stack of files
  const whole = !sheets && !pile, out = useUi((u) => u.partsHidden), folded = useUi((u) => u.partsFolded)
  const { select, clickThing, selection } = useApp(), [fact, setFact] = useState('')
  const { all, list, counts, inside, loading } = useFiles({ pile, sheets, whole })
  // a picture or words that are looked for have an order of their own, or few results
  const stacked = useStacked(true)[0] && !sheets && !trash && !pictureIn(filter), items = usePile(doc, pile, stacked, { files: true, by })
  const wait = stacked && !items, busy = !sheets && (loading || wait || (!!pile && !inside))
  const { list: shown, heaps } = useMemo(() => (wait ? { list: NONE, heaps: NO_HEAPS } : items ? heap(list, items, NO_STACKS) : { list, heaps: NO_HEAPS }), [list, items, wait])
  const names = usePileNames(heaps)
  const parts = useParts(whole)
  const pictures = useMemo(() => list.filter((m) => !('mime' in m) || hasPicture(m as Media)).map((m) => m.id), [list])
  const things = filter.tokens.filter((t) => t.k === 'thing').map((t) => t.id)
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null), [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = grid.current!, read = () => setWidth(el.clientWidth)
    read()
    const ro = new ResizeObserver(read)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const across = useUi((u) => u.gridAcross), columns = columnsIn(width, across), gap = columns > 1 && (width - GAP * (columns - 1)) / columns < DENSE ? GAP * 0.6 : GAP
  const side = (width - gap * (columns - 1)) / columns, dense = side < DENSE, words = dense ? WORDS_DENSE : WORDS
  /** All rows from top to bottom, and where those of the files begin. */
  const { lines, filesAt } = useMemo(() => {
    const lines: Line[] = [], rowsOf = (tiles: Entry[]) => {
      for (let i = 0; i < tiles.length; i += columns) lines.push({ tiles: tiles.slice(i, i + columns) })
    }
    const files: Entry[] = shown.map((x) => ({ part: 'file', id: x.id }))
    if (!whole) {
      rowsOf(files)
      return { lines, filesAt: 0 }
    }
    let filesAt = -1
    for (const part of PARTS) {
      const tiles = part === 'file' ? files : (parts.get(part) ?? [])
      if (!tiles.length || (out.includes(part) && part !== 'file')) continue
      const closed = folded.includes(part)
      lines.push({ head: part, n: part === 'file' ? list.length : tiles.length, folded: closed })
      if (part === 'file' && !closed) filesAt = lines.length
      if (!closed) rowsOf(tiles)
    }
    return { lines, filesAt }
  }, [shown, list.length, parts, out, folded, columns, whole])
  // there can be tens of thousands: only the rows to be seen are there
  const rows = useVirtualizer({ count: width ? lines.length : 0, getScrollElement: () => box.current, estimateSize: (i) => ('head' in lines[i] ? HEAD : side + words), overscan: 3 })
  useEffect(() => rows.measure(), [rows, side, words, lines])
  useKeptScroll(box, sheets ? 'noteScroll' : 'docScroll', pile)
  // all of it can be chosen, also what is scrolled out of sight; nothing in the trash
  useAllPicks(box, () => (trash ? [] : lines.flatMap((l) => ('head' in l ? [] : l.tiles)).flatMap((x) => (FILES.has(x.part) ? (heaps.get(x.id)?.list.map((m) => m.id) ?? [x.id]).map(filePick) : [x.id]))))
  // a picture that was paged to flies back to its own place
  const look = useRef({ shown, heaps, columns, rows, filesAt })
  useEffect(() => {
    look.current = { shown, heaps, columns, rows, filesAt }
  })
  useEffect(() => {
    setReveal((id) => {
      const { shown, heaps, columns, rows, filesAt } = look.current, i = shown.findIndex((m) => heaps.get(m.id)?.list.some((x) => x.id === id) ?? m.id === id)
      if (i >= 0 && filesAt >= 0 && !tileOf(id)) rows.scrollToIndex(filesAt + Math.floor(i / columns), { align: 'center' })
    })
    return () => setReveal(null)
  }, [])
  const zone = useId(), over = useDragOver(zone)
  const onDrag = (e: DragEvent) => {
    if (!hasFiles(e.dataTransfer) || !e.currentTarget.contains(e.target as Node)) return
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
        if (!hasFiles(e.dataTransfer)) return
        e.preventDefault()
        e.stopPropagation()
        dragEnd()
        // where there are areas to choose from it asks first, else it is uploaded right away
        if (asksAreas(doc)) return askWhere([...e.dataTransfer.files], things, { as: 'files' })
        void addDocuments([...e.dataTransfer.files], user, things).then((ids) => {
          unhide(ids)
          // they are not among the notes
          if (sheets && ids.length) useUi.getState().go({ view: 'documents' })
        })
      }}
    >
      <h1 className="sr-only">{sheets ? tr('common.notes') : tr('views.grid')}</h1>
      <TileDefs />
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]">
        <div className="mx-auto max-w-[90rem] px-1">
          {/* stays while the tiles scroll below it (counted from the padding above); next to the first heading if there is one */}
          <div className={cn('pointer-events-none sticky -top-2 z-10 -mt-2 -mr-1 flex h-(--ctl) items-center justify-end gap-2 [&>*]:pointer-events-auto', !(lines[0] && 'head' in lines[0]) && 'mb-5')} style={lines[0] && 'head' in lines[0] ? { marginBottom: `calc(var(--ctl) / -2 - ${HEAD - 28}px)` } : undefined}>
            {!sheets && <StacksButton files shown={!!heaps.size} />}
            <KindOptions grid stacks={!sheets && !trash && !pictureIn(filter)} parts={whole ? new Map(PARTS.map((p) => [p, parts.get(p)?.length ?? 0])) : undefined} files={!sheets && (whole || counts.size + hidden.length > 1) ? counts : undefined} />
          </div>
          <div ref={grid} className="group/grid relative" data-dense={dense || undefined} style={{ height: rows.getTotalSize() }}>
            {rows.getVirtualItems().map((row) => {
              const line = lines[row.index]
              if (!line) return null
              if ('head' in line)
                return (
                  <button
                    key={line.head}
                    className="absolute inset-x-0 top-0 flex h-(--head) items-end gap-2 pb-3 text-left"
                    style={{ transform: `translateY(${row.start}px)`, '--head': `${HEAD}px` } as CSSProperties}
                    aria-expanded={!line.folded}
                    onClick={() => useUi.getState().set({ partsFolded: line.folded ? folded.filter((p) => p !== line.head) : [...folded, line.head] })}
                  >
                    <h2 className="text-2xl font-bold tracking-tight">{PART_NAMES[line.head]}</h2>
                    <span className="pb-0.5 text-base text-muted-foreground tabular-nums">{number(line.n)}</span>
                    {line.folded ? <ChevronRight className="mb-1 size-5 text-muted-foreground" /> : <ChevronDown className="mb-1 size-5 text-muted-foreground" />}
                  </button>
                )
              return (
                <div key={row.key} className="absolute inset-x-0 top-0 grid" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: gap }}>
                  {line.tiles.map((x) => {
                    if (x.part === 'person' || x.part === 'org') {
                      const open = selection.kind === 'things' && selection.ids.includes(x.id)
                      return (
                        <PersonContextMenu key={x.id} ids={[x.id]} render={<button data-pick={x.id} className={cn(tileClass, noCallout)} onClick={(e) => clickThing(x.id, e.metaKey || e.ctrlKey)} />}>
                          <PersonTile thing={x.t} side={side} />
                          <TileName name={x.name} facts={[x.part === 'org' ? orgSubInfo(doc, x.id, x.t) : personSubInfo(doc, x.id, x.t)].filter(Boolean)} open={open} />
                        </PersonContextMenu>
                      )
                    }
                    if (x.part === 'place') return <ThingButton key={x.id} pick={x.id} tile={<PlaceTile place={x.place} />} name={placeTitle(x.place)} facts={x.place.name ? [partsText(x.place.parts).replace(/\s*\n\s*/g, ', ')].filter(Boolean) : []} open={selection.kind === 'place' && selection.id === x.id} onClick={() => select({ kind: 'place', id: x.id })} />
                    if (x.part === 'event') return <ThingButton key={x.id} pick={x.id} tile={<EventTile event={x.event} />} name={x.event.title || tr('common.event')} facts={[whenText(x.event)].filter(Boolean)} open={selection.kind === 'event' && selection.id === x.id} onClick={() => select({ kind: 'event', id: x.id })} />
                    if (x.part === 'task') return <ThingButton key={x.id} pick={x.id} tile={<TaskTile task={x.task} />} name={x.task.title || tr('common.task')} facts={[dueText(x.task)].filter(Boolean)} open={selection.kind === 'task' && selection.id === x.id} onClick={() => select({ kind: 'task', id: x.id })} />
                    if (x.part === 'topic') return <ThingButton key={x.id} pick={x.id} tile={<TopicTile />} name={x.topic.name} facts={x.topic.facts ? [tr('topics.n-facts', { n: x.topic.facts })] : []} open={selection.kind === 'topic' && selection.id === x.id} onClick={() => select({ kind: 'topic', id: x.id })} />
                    if (x.part === 'fact') {
                      const about = [...new Set(idsIn(x.fact))].map((id) => displayName(getThing(doc, id))).filter(Boolean)
                      return <ThingButton key={x.id} pick={x.id} tile={<FactTile fact={x.fact} />} name={about.slice(0, 2).join(', ') || tr('common.fact')} facts={[dayText(x.fact.at)]} onClick={() => setFact(x.id)} />
                    }
                    const m = mediaOf(x.id), heap = heaps.get(x.id)
                    // its entry comes in a moment
                    if (!m) return <span key={x.id} className="m-[4%] aspect-square rounded-md bg-foreground/[0.06]" />
                    if (heap) return <FileStack key={heap.pile.id} m={m} heap={heap} name={names.get(heap.pile.id)!} />
                    return (
                      <button key={m.id} data-pick={m.deletedAt ? undefined : filePick(m.id)} className={tileClass} onClick={(e) => (hasPicture(m) ? showPhoto(m.id, { list: pictures, from: e.currentTarget.querySelector<HTMLElement>('[data-media]') ?? undefined }) : openDocument(m, query))}>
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
        {!lines.length && busy && <Loader className="mx-auto mt-16 size-7 animate-spin text-muted-foreground" />}
        {!lines.length && !busy && (
          <Empty fill icon={sheets ? StickyNote : whole ? GridView : FilesIcon} title={view === 'trash' ? tr('common.trash-empty') : all.length || query || out.length ? tr('common.no-results') : sheets ? tr('notes.empty') : undefined} className="pr-(--pane-r) pl-(--pane-l)">
            {view !== 'trash' && !sheets && !all.length && !query && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void pickDocuments(user, things)}>
                {tr('documents.file-add')}
              </Button>
            )}
          </Empty>
        )}
      </div>
      <DropFrame label={over ? tr('common.drop-here') : ''} icon={<FilesIcon />} className="z-30" />
      {fact && <FactSheet title={tr('common.fact')} ids={[fact]} onClose={() => setFact('')} />}
    </div>
  )
}

const SORTS: { value: Sort; label: string }[] = [{ value: 'relevant', label: tr('search.relevant') }, { value: 'name', label: tr('common.first-name') }, { value: 'familyName', label: tr('common.last-name') }, { value: 'updated', label: tr('search.last-changed') }, { value: 'created', label: tr('search.last-added') }]
const SIZE_NAMES: Record<(typeof SIZES)[number], string> = { 4: tr('everything.small'), 3: tr('everything.medium'), 2: tr('everything.large'), 1: tr('everything.huge') }
/** The sizes of tiles to choose from, small to huge. */
export const SIZE_CHOICES = SIZES.map((n) => ({ value: String(n), label: SIZE_NAMES[n] }))

const PART_ICONS: Record<Part, ReactNode> = { person: <Users />, org: <Building />, place: <MapPin />, event: <CalendarDays />, task: <Checklist />, fact: <MessageSquareText />, topic: <Lightbulb />, recipe: <ChefHat />, note: <StickyNote />, file: <FilesIcon /> }

/**
 * How list and grid show what they have: a badge for each part that is there and for each kind of file, to leave it
 * out. `parts`: none where only files are shown; `files`: none where there is nothing to choose; `grid`: also how
 * large its tiles are and, with `stacks`, whether files lie on stacks; else what the list is sorted by.
 */
export function KindOptions({ parts, files, grid, stacks, className }: { /** how many there are of each */ parts?: Map<Part, number>; files?: Map<DocKind, number>; grid?: boolean; stacks?: boolean; className?: string }) {
  const { filter, setFilter } = useApp()
  const out = useUi((u) => u.partsHidden), hidden = useUi((u) => u.docsHidden), across = useUi((u) => u.gridAcross)
  const piles = useStackChanges(true), { set } = useUi.getState()
  const reset = () => {
    if (grid) set({ gridAcross: DEFAULT_ACROSS })
    else setFilter({ ...filter, sort: EMPTY_FILTER.sort })
    if (stacks) piles.reset()
    if (parts) set({ partsHidden: [] })
    if (files) set({ docsHidden: [], docScroll: 0 })
  }
  return (
    <ViewOptions help={parts ? 'views' : 'documents'} className={className} changed={[grid ? across !== DEFAULT_ACROSS : filter.sort !== EMPTY_FILTER.sort, ...(stacks ? piles.changed : []), parts ? out.length : 0, files ? hidden.length : 0]} onReset={reset}>
      {grid ? (
        <OptionGroup title={tr('everything.size')}>
          <Segmented label={tr('everything.size')} value={String(across)} options={SIZE_CHOICES} onChange={(n) => set({ gridAcross: Number(n) as (typeof SIZES)[number] })} />
        </OptionGroup>
      ) : (
        <OptionGroup>
          <ChoiceRow label={tr('search.list-by')} value={filter.sort} options={SORTS} onChange={(sort) => setFilter({ ...filter, sort })} />
        </OptionGroup>
      )}
      {parts && (
        <OptionGroup title={tr('viewOptions.show')} badges>
          {PARTS.filter((p) => p !== 'file' && (parts.get(p) || out.includes(p))).map((p) => (
            <PickBadge key={p} icon={PART_ICONS[p]} label={PART_NAMES[p]} n={parts.get(p) ?? 0} on={!out.includes(p)} onClick={() => set({ partsHidden: out.includes(p) ? out.filter((x) => x !== p) : [...out, p] })} />
          ))}
        </OptionGroup>
      )}
      {files && (
        <OptionGroup title={parts ? tr('common.files') : tr('viewOptions.show')} badges>
          {KINDS.filter(({ kind }) => files.has(kind) || hidden.includes(kind)).map(({ kind, label }) => (
            <PickBadge key={kind} label={label} n={files.get(kind) ?? 0} on={!hidden.includes(kind)} onClick={() => set({ docsHidden: hidden.includes(kind) ? hidden.filter((k) => k !== kind) : [...hidden, kind], docScroll: 0 })} />
          ))}
        </OptionGroup>
      )}
      {stacks && (
        <OptionGroup title={tr('viewOptions.layout')} help="stacks">
          <StackRows files />
        </OptionGroup>
      )}
    </ViewOptions>
  )
}

/** A tile with its name; chosen it has a line around both. */
const tileClass = 'min-w-0 self-start rounded-xl text-left [--pick-gap:4px]'
/** Something that is no file: its tile and its name, to open it next to the grid. */
function ThingButton({ pick, tile, name, facts, open, onClick }: { /** its id, to choose it by */ pick: string; tile: ReactNode; name: string; facts: string[]; open?: boolean; onClick: () => void }) {
  return (
    <button data-pick={pick} className={tileClass} onClick={onClick}>
      {tile}
      <TileName name={name} facts={facts} open={open} />
    </button>
  )
}

/** The name under a tile, and what else there is to say in the line below it. */
function TileName({ name, facts, open }: { name: string; facts: string[]; /** it is what the panel shows */ open?: boolean }) {
  return (
    <>
      <span className="mt-2.5 line-clamp-2 text-center text-base leading-5 font-medium break-words group-data-dense/grid:mt-1.5 group-data-dense/grid:text-sm group-data-dense/grid:leading-4">{open ? <span className="rounded-md bg-blue-600 box-decoration-clone px-1.5 py-0.5 text-white">{name}</span> : name}</span>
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

/** Files that lie on each other, the best one on top; a tap opens the stack. */
function FileStack({ m, heap: { pile, list }, name: { title, sub } }: { m: Media; heap: Heap<Shown>; name: { title: string; sub: string } }) {
  const { filter } = useApp(), n = list.length, here = new Set(list.map((x) => x.id))
  const under = [...new Set([...pile.cover.filter((id) => here.has(id)), ...list.slice(0, 3).map((x) => x.id)])].filter((id) => id !== m.id).slice(0, 2)
  return (
    <button
      {...pickAll(list.map((x) => filePick(x.id)))}
      className={cn('file-stack group', tileClass)}
      title={[title, sub, tr('documents.stack-n', { n })].filter(Boolean).join(' · ')}
      data-pile={pile.id}
      onClick={() => {
        forgetScroll(pile.id)
        useUi.getState().go({ view: 'documents', filter: inPile(filter, pile.id) })
      }}
    >
      <span className="relative block">
        {under.map((id, i) => <UnderTile key={id} id={id} i={i} />)}
        <span className="relative block scale-[0.86]"><FileTile m={m} /></span>
        <span className="map-count top-[2%]! right-[2%]!">{number(n)}</span>
      </span>
      <TileName name={title} facts={sub ? sub.split(' · ') : []} />
    </button>
  )
}
/** Looks out from under the one on top. */
function UnderTile({ id, i }: { id: string; i: number }) {
  const m = mediaOf(id)
  return <span aria-hidden className="absolute inset-0 block scale-[0.86] transition-transform duration-300 group-hover:rotate-(--open)" style={{ rotate: `${(i ? 1 : -1) * pick([5, 6, 7], id, 7)}deg`, '--open': `${i ? 4 : -4}deg` } as CSSProperties}>{m && <FileTile m={m} />}</span>
}
