import { locale, number, tr } from '@/i18n'
import { Empty } from '@/components/Empty'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Files as FilesIcon, Loader, StickyNote } from '@/components/icons'
import { Fragment, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { docTitle, documents, notes } from '@/model/documents'
import { inPile, pictureIn, pileIn } from '@/model/filter'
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
import { FileTile, TileDefs } from './FileTile'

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

/** Every file there is, of all kinds together, the newest first; the filter leaves kinds out. The notes have a view of their own. Files can be dropped anywhere. */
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
  // older photos are not in memory: the server of this browser knows them
  const photos = useManyPhotos(doc, sheets ? null : filter, trash, version), inside = useInPile(doc, pile)
  const others = useMemo(() => {
    const list = filteredMedia(doc, filter, sheets ? notes(trash) : documents(trash).filter((m) => !isNote(m)))
    return pile && !sheets ? list.filter((m) => inside?.has(m.id)) : list
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, filter, trash, version, media, texts, sheets, pile, inside])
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
  // there can be tens of thousands: only the rows to be seen are there
  const rows = useVirtualizer({ count: width ? Math.ceil(shown.length / columns) : 0, getScrollElement: () => box.current, estimateSize: () => side + WORDS, overscan: 3 })
  useEffect(() => rows.measure(), [rows, side])
  useKeptScroll(box, sheets ? 'noteScroll' : 'docScroll', pile)
  // a picture that was paged to flies back to its own place
  const look = useRef({ shown, heaps, columns, rows })
  useEffect(() => {
    look.current = { shown, heaps, columns, rows }
  })
  useEffect(() => {
    setReveal((id) => {
      const { shown, heaps, columns, rows } = look.current, i = shown.findIndex((m) => heaps.get(m.id)?.list.some((x) => x.id === id) ?? m.id === id)
      if (i >= 0 && !tileOf(id)) rows.scrollToIndex(Math.floor(i / columns), { align: 'center' })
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
      <h1 className="sr-only">{sheets ? tr('common.notes') : tr('views.files')}</h1>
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
            {rows.getVirtualItems().map((row) => (
              <div key={row.key} className="absolute inset-x-0 top-0 grid" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: GAP }}>
                {shown.slice(row.index * columns, (row.index + 1) * columns).map((x) => {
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
            ))}
          </div>
        </div>
        {!shown.length && busy && <Loader className="mx-auto mt-16 size-7 animate-spin text-muted-foreground" />}
        {!shown.length && !busy && (
          <Empty fill icon={sheets ? StickyNote : FilesIcon} title={view === 'trash' ? tr('common.trash-empty') : all.length || query ? tr('common.no-results') : sheets ? tr('notes.empty') : undefined} className="pr-(--pane-r) pl-(--pane-l)">
            {view !== 'trash' && !sheets && !all.length && !query && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void pickDocuments(user, things)}>
                {tr('documents.file-add')}
              </Button>
            )}
          </Empty>
        )}
      </div>
      {!sheets && counts.size + hidden.length > 1 && <FilterOptions title={tr('documents.file-types')}>
        <FilterGroup>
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
    </div>
  )
}

/** The name under a tile, and what else there is to say in the line below it. */
function TileName({ name, facts }: { name: string; facts: string[] }) {
  return (
    <>
      <span className="mt-2.5 line-clamp-2 text-center text-base leading-5 font-medium break-words">{name}</span>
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
