import { locale, number, tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight, Files as FilesIcon, GridView, Loader, StickyNote } from '@/components/icons'
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { docTitle, documents, guideOf, notes } from '@/model/documents'
import { whenText, type EventInfo } from '@/model/events'
import { others as othersOf, PARTS, type Part, type Topic } from '@/model/everything'
import { idsIn, type Fact } from '@/model/facts'
import { filteredIds, inPile, pictureIn, pileIn } from '@/model/filter'
import { displayName, getThing, kindOf as thingKind, personSubInfo, resolveWho } from '@/model/ops'
import { orgSubInfo } from '@/model/orgTree'
import { partsText, placeTitle, type PlaceInfo } from '@/model/places'
import { getRoots, KIND, type YThing } from '@/model/schema'
import { useUsageLoaded } from '@/model/usage'
import { dayText } from '@/i18n/when'
import { docKind, hasPicture, isNote, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { useManyPhotos, useVideos, withPhotos, type Shown } from '@/model/mediaMany'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { heap, type Heap } from '@/model/piles'
import { useInPile, usePile } from '@/model/stacked'
import { searchTexts, textNow, useMediaTexts } from '@/model/mediaText'
import { forgetScroll, useKeptScroll, useUi } from '@/state/ui'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { SwitchRow } from '../calendar/setting-row'
import { FilterGroup, FilterOptions } from '../Search'
import { setReveal, showPhoto, tileOf } from '../photo/open'
import { StacksBy, StacksButton, usePileNames, useStacked } from '../photo/Stacks'
import { UploadRing } from '../photo/Steps'
import { askWhere, asksAreas } from '../ScreenDrop'
import { useFileSigns } from '../AreaPicker'
import { AreaSign } from '../AreaSign'
import { pick } from '../prints'
import { addDocuments, pickDocuments, unhide } from './add'
import { docFacts } from './DocThumb'
import { FactSheet } from '../facts/FactSheet'
import { sortItems } from '../ListPanel'
import { noCallout, PersonContextMenu } from '../PersonActions'
import { EventTile, FactTile, FileTile, PersonTile, PlaceTile, TileDefs, TopicTile } from './FileTile'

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

/** How many stand next to each other in a width. */
const columnsIn = (w: number) => (w >= 1152 ? 7 : w >= 896 ? 5 : w >= 672 ? 4 : w >= 512 ? 3 : 2)
const GAP = 20
/** the name in up to two lines, what is below it in up to two, and room */
const WORDS = 118

/** What each part of everything is called, over its tiles and at its switch. */
export const PART_NAMES: Record<Part, string> = { person: tr('common.persons'), org: tr('common.orgs'), place: tr('common.places'), event: tr('common.events'), fact: tr('common.facts'), topic: tr('common.things'), recipe: tr('views.recipes'), note: tr('common.notes'), file: tr('common.files') }

/** One tile of the grid: something of the address book, or a file (also on a stack). */
type Tile =
  | { part: 'person' | 'org'; id: string; t: YThing; name: string }
  | { part: 'place'; id: string; place: PlaceInfo }
  | { part: 'event'; id: string; event: EventInfo }
  | { part: 'fact'; id: string; fact: Fact }
  | { part: 'topic'; id: string; topic: Topic }
  | { part: 'recipe' | 'note' | 'file'; id: string }
/** A row of the grid: the name of a part with how many there are, or tiles side by side. */
type Line = { head: Part; n: number; folded: boolean } | { tiles: Tile[] }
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
const NONE: Shown[] = [], NO_HEAPS = new Map<string, Heap<Shown>>(), NO_STACKS = new Map<string, string[]>()
/** `pile`: the stack that is open, '' for everything; `sheets`: the notes, not the files. */
function Files({ pile, sheets = false }: { pile: string; sheets?: boolean }) {
  const { doc, user, filter, view } = useApp()
  const hidden = useUi((u) => u.docsHidden), signs = useFileSigns()
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  const trash = view === 'trash', by = useUi((u) => u.docsBy)
  // everything else there is: not among the notes, and not in a stack of files
  const whole = !sheets && !pile, out = useUi((u) => u.partsHidden), folded = useUi((u) => u.partsFolded), counted = useUsageLoaded()
  const { select, clickThing, selection } = useApp(), [fact, setFact] = useState('')
  // older photos are not in memory: the server of this browser knows them
  const photos = useManyPhotos(doc, sheets ? null : filter, trash, version), inside = useInPile(doc, pile)
  const others = useMemo(() => {
    // recipes have tiles of their own above the files
    const list = filteredMedia(doc, filter, sheets ? notes(trash) : documents(trash).filter((m) => !isNote(m) && !(whole && guideOf(m)?.kind === 'recipe')))
    return pile && !sheets ? list.filter((m) => inside?.has(m.id)) : list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, filter, trash, version, media, texts, sheets, pile, inside, whole])
  const all = useMemo(() => (sheets ? others : withPhotos(photos.list, others)), [sheets, others, photos.list])
  const videos = useVideos(!sheets)
  const kindOf = useCallback((m: Shown): DocKind => ('mime' in m ? docKind(m as Media) : videos?.has(m.id) ? 'video' : 'image'), [videos])
  const list = useMemo(() => (hidden.length && !sheets ? all.filter((m) => !hidden.includes(kindOf(m))) : all), [all, hidden, sheets, kindOf])
  const counts = useMemo(() => {
    const n = new Map<DocKind, number>()
    for (const m of all) n.set(kindOf(m), (n.get(kindOf(m)) ?? 0) + 1)
    return n
  }, [all, kindOf])
  // a picture or words that are looked for have an order of their own, or few results
  const stacked = useStacked(true)[0] && !sheets && !trash && !pictureIn(filter), items = usePile(doc, pile, stacked, { files: true, by })
  const wait = stacked && !items, busy = !sheets && (photos.busy || wait || (!!pile && !inside))
  const { list: shown, heaps } = useMemo(() => (wait ? { list: NONE, heaps: NO_HEAPS } : items ? heap(list, items, NO_STACKS) : { list, heaps: NO_HEAPS }), [list, items, wait])
  const names = usePileNames(heaps)
  /** What there is besides the files, as the search leaves it. */
  const parts = useMemo(() => {
    const found = new Map<Part, Tile[]>()
    if (!whole) return found
    const things = getRoots(doc).things, me = resolveWho(doc, user)
    const contacts = sortItems(doc, filteredIds(doc, { ...filter, showOrgs: true }, { trash }).map((id) => ({ id, t: things.get(id)!, name: displayName(things.get(id)) })), filter.sort, me)
    found.set('person', contacts.filter((x) => thingKind(x.t) === KIND.person).map((x) => ({ part: 'person', id: x.id, t: x.t, name: x.name })))
    found.set('org', contacts.filter((x) => thingKind(x.t) === KIND.org).map((x) => ({ part: 'org', id: x.id, t: x.t, name: x.name })))
    const { places, events, facts, topics } = othersOf(doc, filter, { trash })
    found.set('place', places.map((place) => ({ part: 'place', id: place.id, place })))
    found.set('event', events.map((event) => ({ part: 'event', id: event.id, event })))
    found.set('fact', facts.map((fact) => ({ part: 'fact', id: fact.id, fact })))
    found.set('topic', topics.map((topic) => ({ part: 'topic', id: topic.id, topic })))
    found.set('recipe', filteredMedia(doc, filter, documents(trash).filter((m) => guideOf(m)?.kind === 'recipe')).map((m) => ({ part: 'recipe', id: m.id })))
    found.set('note', filteredMedia(doc, filter, notes(trash)).map((m) => ({ part: 'note', id: m.id })))
    return found
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, user, filter, trash, version, media, texts, whole, counted])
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
  const columns = columnsIn(width), side = (width - GAP * (columns - 1)) / columns
  /** All rows from top to bottom, and where those of the files begin. */
  const { lines, filesAt } = useMemo(() => {
    const lines: Line[] = [], rowsOf = (tiles: Tile[]) => {
      for (let i = 0; i < tiles.length; i += columns) lines.push({ tiles: tiles.slice(i, i + columns) })
    }
    const files: Tile[] = shown.map((x) => ({ part: 'file', id: x.id }))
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
  const rows = useVirtualizer({ count: width ? lines.length : 0, getScrollElement: () => box.current, estimateSize: (i) => ('head' in lines[i] ? HEAD : side + WORDS), overscan: 3 })
  useEffect(() => rows.measure(), [rows, side, lines])
  useKeptScroll(box, sheets ? 'noteScroll' : 'docScroll', pile)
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
          {/* desktop: the button for the list stands at the left of this row, also over the notes */}
          <div className={cn('mb-5 flex min-h-(--ctl) items-center justify-end gap-2 sm:-mt-2 sm:-mr-1', sheets && 'max-lg:hidden')}>
            {!sheets && (
              <>
                <StacksBy files />
                <StacksButton files shown={!!heaps.size} />
              </>
            )}
          </div>
          <div ref={grid} className="relative" style={{ height: rows.getTotalSize() }}>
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
                <div key={row.key} className="absolute inset-x-0 top-0 grid" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: GAP }}>
                  {line.tiles.map((x) => {
                    if (x.part === 'person' || x.part === 'org') {
                      const open = selection.kind === 'things' && selection.ids.includes(x.id)
                      return (
                        <PersonContextMenu key={x.id} ids={[x.id]} render={<button className={cn('min-w-0 self-start text-left', noCallout)} onClick={(e) => clickThing(x.id, e.metaKey || e.ctrlKey || e.shiftKey)} />}>
                          <PersonTile thing={x.t} side={side} />
                          <TileName name={x.name} facts={[x.part === 'org' ? orgSubInfo(doc, x.id, x.t) : personSubInfo(doc, x.id, x.t)].filter(Boolean)} open={open} />
                        </PersonContextMenu>
                      )
                    }
                    if (x.part === 'place') return <ThingButton key={x.id} tile={<PlaceTile place={x.place} />} name={placeTitle(x.place)} facts={x.place.name ? [partsText(x.place.parts).replace(/\s*\n\s*/g, ', ')].filter(Boolean) : []} open={selection.kind === 'place' && selection.id === x.id} onClick={() => select({ kind: 'place', id: x.id })} />
                    if (x.part === 'event') return <ThingButton key={x.id} tile={<EventTile event={x.event} />} name={x.event.title || tr('common.event')} facts={[whenText(x.event)].filter(Boolean)} open={selection.kind === 'event' && selection.id === x.id} onClick={() => select({ kind: 'event', id: x.id })} />
                    if (x.part === 'topic') return <ThingButton key={x.id} tile={<TopicTile />} name={x.topic.name} facts={x.topic.facts ? [tr('topics.n-facts', { n: x.topic.facts })] : []} open={selection.kind === 'topic' && selection.id === x.id} onClick={() => select({ kind: 'topic', id: x.id })} />
                    if (x.part === 'fact') {
                      const about = [...new Set(idsIn(x.fact))].map((id) => displayName(getThing(doc, id))).filter(Boolean)
                      return <ThingButton key={x.id} tile={<FactTile fact={x.fact} />} name={about.slice(0, 2).join(', ') || tr('common.fact')} facts={[dayText(x.fact.at)]} onClick={() => setFact(x.id)} />
                    }
                    const m = mediaOf(x.id), heap = heaps.get(x.id)
                    // its entry comes in a moment
                    if (!m) return <span key={x.id} className="m-[4%] aspect-square rounded-md bg-foreground/[0.06]" />
                    if (heap) return <FileStack key={heap.pile.id} m={m} heap={heap} name={names.get(heap.pile.id)!} />
                    return (
                      <button key={m.id} className="min-w-0 self-start text-left" onClick={(e) => (hasPicture(m) ? showPhoto(m.id, { list: pictures, from: e.currentTarget.querySelector<HTMLElement>('[data-media]') ?? undefined }) : openDocument(m, query))}>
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
      {!sheets && (whole || counts.size + hidden.length > 1) && <FilterOptions title={tr('everything.kinds')}>
        {whole && <PartSwitches counts={new Map(PARTS.map((p) => [p, parts.get(p)?.length ?? 0]))} />}
        <FilterGroup title={whole ? tr('common.files') : undefined}>
          {KINDS.filter(({ kind }) => counts.has(kind) || hidden.includes(kind)).map(({ kind, label }) => (
            <SwitchRow
              key={kind}
              label={label}
              extra={<span className="text-xs text-muted-foreground tabular-nums">{(counts.get(kind) ?? 0).toLocaleString(locale)}</span>}
              checked={!hidden.includes(kind)}
              onChange={(on) => useUi.getState().set({ docsHidden: on ? hidden.filter((k) => k !== kind) : [...hidden, kind], docScroll: 0 })}
            />
          ))}
        </FilterGroup>
      </FilterOptions>}
      <DropFrame label={over ? tr('common.drop-here') : ''} icon={<FilesIcon />} className="z-30" />
      {fact && <FactSheet title={tr('common.fact')} ids={[fact]} onClose={() => setFact('')} />}
    </div>
  )
}

/** What list and grid show besides files: one switch each, for what there is or what is left out. */
export function PartSwitches({ counts }: { counts: Map<Part, number> }) {
  const out = useUi((u) => u.partsHidden)
  return (
    <FilterGroup>
      {PARTS.filter((p) => p !== 'file' && (counts.get(p) || out.includes(p))).map((p) => (
        <SwitchRow
          key={p}
          label={PART_NAMES[p]}
          extra={<span className="text-xs text-muted-foreground tabular-nums">{number(counts.get(p) ?? 0)}</span>}
          checked={!out.includes(p)}
          onChange={(on) => useUi.getState().set({ partsHidden: on ? out.filter((x) => x !== p) : [...out, p] })}
        />
      ))}
    </FilterGroup>
  )
}

/** Something that is no file: its tile and its name, to open it next to the grid. */
function ThingButton({ tile, name, facts, open, onClick }: { tile: ReactNode; name: string; facts: string[]; open?: boolean; onClick: () => void }) {
  return (
    <button className="min-w-0 self-start text-left" onClick={onClick}>
      {tile}
      <TileName name={name} facts={facts} open={open} />
    </button>
  )
}

/** The name under a tile, and what else there is to say in the line below it. */
function TileName({ name, facts, open }: { name: string; facts: string[]; /** it is what the panel shows */ open?: boolean }) {
  return (
    <>
      <span className="mt-2.5 line-clamp-2 text-center text-base leading-5 font-medium break-words">{open ? <span className="rounded-md bg-blue-600 box-decoration-clone px-1.5 py-0.5 text-white">{name}</span> : name}</span>
      {/* what does not fit goes to the next line as a whole. The dot is painted on the space between: at the end of a line that has no width, so the dot is gone too */}
      <span className="block text-center text-sm text-muted-foreground">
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
      className="file-stack group min-w-0 self-start text-left"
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
