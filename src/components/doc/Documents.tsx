import { useVirtualizer } from '@tanstack/react-virtual'
import { Files, Play } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type DragEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useMediaSrc } from '@/hooks/useMedia'
import { useDocVersion } from '@/hooks/useY'
import { docTitle, files } from '@/model/documents'
import { docKind, hasPicture, isVideo, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { useMediaVersion } from '@/model/mediaStore'
import { searchTexts, textNow, useMediaTexts } from '@/model/mediaText'
import { useKeptScroll, useUi } from '@/state/ui'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { SwitchRow } from '../calendar/setting-row'
import { FilterGroup, FilterOptions } from '../Search'
import { showInPhotos, showPhoto } from '../photo/open'
import { UploadRing } from '../photo/Steps'
import { addDocuments, pickDocuments, unhide } from './add'
import { docSub, DocThumb } from './DocThumb'

const KINDS: { kind: DocKind; label: string }[] = [
  { kind: 'image', label: 'Fotos' },
  { kind: 'video', label: 'Videos' },
  { kind: 'pdf', label: 'PDFs' },
  { kind: 'table', label: 'Tabellen' },
  { kind: 'text', label: 'Texte' },
  { kind: 'audio', label: 'Aufnahmen' },
  { kind: 'file', label: 'Andere' },
]

/** Opens a document; found by its text: where the words are. */
export function openDocument(m: Media, query = '') {
  const part = query ? searchTexts(query).get(m.id) : undefined, at = part === undefined ? undefined : textNow(m.id)?.parts[part]
  useUi.getState().set({ docSpot: at ? { media: m.id, words: query, page: at.page, start: at.start } : null })
  showPhoto(m.id, { list: [m.id] })
}

/** How many stand next to each other in a width. */
const columnsIn = (w: number) => (w >= 1152 ? 7 : w >= 896 ? 5 : w >= 672 ? 4 : w >= 512 ? 3 : 2)
const GAP = 16
/** name, second line, and the room below */
const WORDS = 72

/** Every file there is, of all kinds together, the newest first; the filter leaves kinds out. Pictures open among the photos. Files can be dropped anywhere. */
export function Documents() {
  const { doc, user, filter, view } = useApp()
  const hidden = useUi((u) => u.docsHidden)
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => filteredMedia(doc, filter, files(view === 'trash')), [doc, filter, view, version, media, texts])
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
      className="absolute inset-0 bg-background"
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
      <h1 className="sr-only">Dateien</h1>
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]">
        <div className="mx-auto max-w-[90rem] px-1">
          <div ref={grid} className="relative" style={{ height: rows.getTotalSize() }}>
            {rows.getVirtualItems().map((row) => (
              <div key={row.key} className="absolute inset-x-0 top-0 grid" style={{ transform: `translateY(${row.start}px)`, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, columnGap: GAP }}>
                {shown.slice(row.index * columns, (row.index + 1) * columns).map((m) => (
                  <button key={m.id} className="group min-w-0 text-left" onClick={(e) => (hasPicture(m) ? showInPhotos(m.id, e.currentTarget.querySelector<HTMLElement>('[data-media]') ?? undefined) : openDocument(m, query))}>
                    <span className="relative block transition duration-300 group-hover:brightness-95">
                      {hasPicture(m) ? <PictureThumb m={m} /> : <DocThumb m={m} className="aspect-square w-full rounded-xl" />}
                      <UploadRing id={m.id} className="absolute top-2 right-2" />
                    </span>
                    <span className="mt-2 block truncate text-[15px] leading-5 font-medium">{docTitle(m)}</span>
                    <span className="block truncate text-sm text-muted-foreground">{docSub(m)}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        </div>
        {!shown.length && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 pr-(--pane-r) pl-(--pane-l)">
            <Files className="size-12 text-muted-foreground" strokeWidth={1.25} />
            {view === 'trash' ? (
              <p className="font-medium">Der Papierkorb ist leer</p>
            ) : all.length || query ? (
              <p className="font-medium">Keine Treffer</p>
            ) : (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void pickDocuments(user, things)}>
                Datei hinzufügen
              </Button>
            )}
          </div>
        )}
      </div>
      <FilterOptions>
        <FilterGroup title="Dateitypen">
          {KINDS.map(({ kind, label }) => (
            <SwitchRow
              key={kind}
              label={label}
              extra={<span className="text-xs text-muted-foreground tabular-nums">{(counts.get(kind) ?? 0).toLocaleString('de')}</span>}
              checked={!hidden.includes(kind)}
              onChange={(on) => useUi.getState().set({ docsHidden: on ? hidden.filter((k) => k !== kind) : [...hidden, kind], docScroll: 0 })}
            />
          ))}
        </FilterGroup>
      </FilterOptions>
      <DropFrame label={over ? 'Hier fallen lassen' : ''} icon={<Files />} className="z-30" />
    </div>
  )
}

/** A photo or video whole, in a square. */
function PictureThumb({ m }: { m: Media }) {
  const src = useMediaSrc(m, 400), ratio = m.w && m.h ? m.w / m.h : 1
  return (
    <span className="flex aspect-square w-full items-center justify-center overflow-hidden rounded-xl bg-foreground/5">
      <span data-media={m.id} className="relative block" style={{ aspectRatio: ratio, ...(ratio >= 1 ? { width: '100%' } : { height: '100%' }) }}>
        {src && <img src={src} alt="" draggable={false} className="size-full object-cover" />}
        {isVideo(m) && <Play className="absolute bottom-2 left-2 size-5 fill-white text-white drop-shadow" />}
      </span>
    </span>
  )
}
