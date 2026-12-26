import { locale, tr } from '@/i18n'
import type * as Y from 'yjs'
import { Empty } from '@/components/Empty'
import { useVirtualizer } from '@tanstack/react-virtual'
import { Files } from '@/components/icons'
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { docTitle, files } from '@/model/documents'
import { docKind, hasPicture, sortTime, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { library, useMediaVersion } from '@/model/mediaStore'
import { searchTexts, textNow, useMediaTexts } from '@/model/mediaText'
import { getThing, isDeleted } from '@/model/ops'
import { useKeptScroll, useUi } from '@/state/ui'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { SwitchRow } from '../calendar/setting-row'
import { FilterGroup, FilterOptions } from '../Search'
import { setReveal, showPhoto, tileOf } from '../photo/open'
import { UploadRing } from '../photo/Steps'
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

/** Without the notes of somebody who is in the trash. */
const notesThere = (doc: Y.Doc, list: Media[]) => list.filter((m) => !m.props.noteOf || !isDeleted(getThing(doc, m.props.noteOf)))

/** Every file there is, of all kinds together, the newest first; the filter leaves kinds out. Files can be dropped anywhere. */
export function Documents() {
  const { doc, user, filter, view } = useApp()
  const hidden = useUi((u) => u.docsHidden), withComments = useUi((u) => u.docsComments)
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => notesThere(doc, filteredMedia(doc, filter, withComments && view !== 'trash' ? [...files(), ...library().comments].sort((a, b) => sortTime(b) - sortTime(a)) : files(view === 'trash'))), [doc, filter, view, version, media, texts, withComments])
  const shown = useMemo(() => (hidden.length ? all.filter((m) => !hidden.includes(docKind(m))) : all), [all, hidden])
  const counts = useMemo(() => {
    const n = new Map<DocKind, number>()
    for (const m of all) n.set(docKind(m), (n.get(docKind(m)) ?? 0) + 1)
    return n
  }, [all])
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
  useKeptScroll(box, 'docScroll')
  // a picture that was paged to flies back to its own place
  const look = useRef({ shown, columns, rows })
  useEffect(() => {
    look.current = { shown, columns, rows }
  })
  useEffect(() => {
    setReveal((id) => {
      const { shown, columns, rows } = look.current, i = shown.findIndex((m) => m.id === id)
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
        void addDocuments([...e.dataTransfer.files], user, things).then(unhide)
      }}
    >
      <h1 className="sr-only">{tr('common.files')}</h1>
      <TileDefs />
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]">
        <div className="mx-auto max-w-[90rem] px-1">
          <div ref={grid} className="relative" style={{ height: rows.getTotalSize() }}>
            {rows.getVirtualItems().map((row) => (
              <div key={row.key} className="absolute inset-x-0 top-0 grid" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: GAP }}>
                {shown.slice(row.index * columns, (row.index + 1) * columns).map((m) => (
                  <button key={m.id} className="min-w-0 self-start text-left" onClick={(e) => (hasPicture(m) ? showPhoto(m.id, { list: shown.filter(hasPicture).map((x) => x.id), from: e.currentTarget.querySelector<HTMLElement>('[data-media]') ?? undefined }) : openDocument(m, query))}>
                    <span className="relative block">
                      <FileTile m={m} />
                      <UploadRing id={m.id} className="absolute top-2 right-2" />
                    </span>
                    <span className="mt-2.5 line-clamp-2 text-center text-base leading-5 font-medium break-words">{docTitle(m)}</span>
                    {/* what does not fit goes to the next line as a whole. The dot is painted on the space between: at the end of a line that has no width, so the dot is gone too */}
                    <span className="block text-center text-sm text-muted-foreground">
                      {docFacts(m).map((fact, i) => (
                        <Fragment key={fact}>
                          {i > 0 && <span className="bg-[radial-gradient(circle,currentColor_0.7px,transparent_1.2px)] [word-spacing:0.5em]"> </span>}
                          <span className="inline-block max-w-full truncate align-bottom">{fact}</span>
                        </Fragment>
                      ))}
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        {!shown.length && (
          <Empty fill icon={Files} title={view === 'trash' ? tr('common.trash-empty') : all.length || query ? tr('common.no-results') : undefined} className="pr-(--pane-r) pl-(--pane-l)">
            {view !== 'trash' && !all.length && !query && (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void pickDocuments(user, things)}>
                {tr('documents.file-add')}
              </Button>
            )}
          </Empty>
        )}
      </div>
      <FilterOptions>
        <FilterGroup title={tr('documents.file-types')}>
          {KINDS.map(({ kind, label }) => (
            <SwitchRow
              key={kind}
              label={label}
              extra={<span className="text-xs text-muted-foreground tabular-nums">{(counts.get(kind) ?? 0).toLocaleString(locale)}</span>}
              checked={!hidden.includes(kind)}
              onChange={(on) => useUi.getState().set({ docsHidden: on ? hidden.filter((k) => k !== kind) : [...hidden, kind], docScroll: 0 })}
            />
          ))}
          <SwitchRow
            label={tr('documents.comments')}
            extra={<span className="text-xs text-muted-foreground tabular-nums">{library().comments.length.toLocaleString(locale)}</span>}
            checked={withComments}
            onChange={(docsComments) => useUi.getState().set({ docsComments, docScroll: 0 })}
          />
        </FilterGroup>
      </FilterOptions>
      <DropFrame label={over ? tr('common.drop-here') : ''} icon={<Files />} className="z-30" />
    </div>
  )
}
