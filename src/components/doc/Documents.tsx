import { FileText } from 'lucide-react'
import { useId, useMemo, useRef, type DragEvent } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { docTitle, documents } from '@/model/documents'
import { docKind, isDocument, type DocKind, type Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { mediaOf, useMediaVersion } from '@/model/mediaStore'
import { searchTexts, textNow, useMediaTexts } from '@/model/mediaText'
import { useKeptScroll, useUi } from '@/state/ui'
import { DropFrame } from '../DropFrame'
import { dragEnd, dragOver, hasFiles, useDragOver } from '../fileDrag'
import { SwitchRow } from '../calendar/setting-row'
import { FilterGroup, FilterOptions } from '../Search'
import { showPhoto } from '../photo/open'
import { UploadRing } from '../photo/Steps'
import { addDocuments, pickDocuments, showAdded } from './add'
import { docSub, DocThumb } from './DocThumb'

const KINDS: { kind: DocKind; label: string }[] = [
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

/** All documents: PDFs, tables, texts and recordings together, the newest first; the filter leaves kinds out. Files can be dropped anywhere. */
export function Documents() {
  const { doc, user, filter, view } = useApp()
  const hidden = useUi((u) => u.docsHidden)
  const version = useDocVersion(doc, { throttleMs: 500 }), media = useMediaVersion(), texts = useMediaTexts()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const all = useMemo(() => filteredMedia(doc, filter, documents(view === 'trash')), [doc, filter, view, version, media, texts])
  const shown = hidden.length ? all.filter((m) => !hidden.includes(docKind(m))) : all
  const things = filter.tokens.filter((t) => t.k === 'thing').map((t) => t.id)
  const query = [filter.query, ...filter.tokens.filter((t) => t.k === 'text').map((t) => t.id)].join(' ').trim()
  const box = useRef<HTMLDivElement>(null)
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
        void addDocuments([...e.dataTransfer.files], user, things).then((ids) => {
          // pictures are not in this view: lead to them
          const added = ids.flatMap((id) => mediaOf(id) ?? [])
          if (added.length && !added.some(isDocument)) showAdded(ids, [])
        })
      }}
    >
      <h1 className="sr-only">Dokumente</h1>
      <div ref={box} className="h-full overflow-y-auto overscroll-contain pt-[calc(var(--toolbar-top)+0.5rem)] pr-[calc(var(--pane-r)+var(--edge-r))] pb-[calc(var(--edge-b)+5rem)] pl-[calc(var(--pane-l)+var(--edge-l))]">
        <div className="@container mx-auto max-w-[90rem] px-1">
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 @lg:grid-cols-3 @2xl:grid-cols-4 @4xl:grid-cols-5 @6xl:grid-cols-7">
            {shown.map((m) => (
              <button key={m.id} className="group min-w-0 text-left" onClick={() => openDocument(m, query)}>
                <span className="relative block">
                  <DocThumb m={m} className="aspect-[4/5] w-full rounded-xl transition duration-300 group-hover:brightness-95" />
                  <UploadRing id={m.id} className="absolute top-2 right-2" />
                </span>
                <span className="mt-2 block truncate text-[15px] leading-5 font-medium">{docTitle(m)}</span>
                <span className="block truncate text-sm text-muted-foreground">{docSub(m)}</span>
              </button>
            ))}
          </div>
        </div>
        {!shown.length && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 pr-(--pane-r) pl-(--pane-l)">
            <FileText className="size-12 text-muted-foreground" strokeWidth={1.25} />
            {view === 'trash' ? (
              <p className="font-medium">Der Papierkorb ist leer</p>
            ) : all.length || query ? (
              <p className="font-medium">Keine Treffer</p>
            ) : (
              <Button className="h-11 rounded-full px-5 text-base" onClick={() => void pickDocuments(user, things)}>
                Dokument hinzufügen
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
              extra={<span className="text-xs text-muted-foreground tabular-nums">{all.filter((m) => docKind(m) === kind).length.toLocaleString('de')}</span>}
              checked={!hidden.includes(kind)}
              onChange={(on) => useUi.getState().set({ docsHidden: on ? hidden.filter((k) => k !== kind) : [...hidden, kind], docScroll: 0 })}
            />
          ))}
        </FilterGroup>
      </FilterOptions>
      <DropFrame label={over ? 'Hier fallen lassen' : ''} icon={<FileText />} className="z-30" />
    </div>
  )
}
