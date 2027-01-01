import { tr } from '@/i18n'
import { CircleUser, FileText, IdCard, ImageDown, Images, X } from '@/components/icons'
import { useEffect, useId, useState, type DragEvent as ReactDrag } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { areasForFile, ownArea } from '@/model/areas/files'
import { fileAreas } from '@/model/mediaStore'
import { areasToPick } from '@/model/areas/content'
import { mayWrite } from '@/model/areas/rights'
import { getThing, kindOf, resolveWho } from '@/model/ops'
import { addProfilePhoto } from '@/model/profilePhoto'
import { KIND } from '@/model/schema'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { useUi } from '@/state/ui'
import { addDocuments, showAdded } from './doc/add'
import { AreaTicks } from './AreaPicker'
import { CommentWindow } from './comments/Comments'
import { Recorder } from './doc/Recorder'
import { DropFrame, DropNote } from './DropFrame'
import { dragEnd, dragKind, dragLeft, dragOver, hasFiles, isVCard, useDragOver } from './fileDrag'
import { Group } from './Grouped'
import { PersonPicker } from './PersonPicker'
import { showPhoto } from './photo/open'
import { useReading } from './photo/pictureSearch'
import { createNamed, ThingIcon, thingTitle, type TagKind } from './photo/things'
import { addFiles } from './pickPhotos'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { VCardImportDialog } from './VCardImport'

const ZONE = 'screen'
/** a dialog is open: it has to be finished first */
const inDialog = () => !!document.querySelector('[data-slot=dialog-overlay]')

type Where = { /** the areas they were dropped on; none: where what they belong to is, else only to whoever adds them */ areas?: string[]; /** dropped in a view that says what they are */ as?: 'photos' | 'files' }
/** Files that were dropped and wait for an answer where they belong; `things`: on whom, or over whose page. */
const useDropped = create<{ files: File[]; things: string[] } & Where>(() => ({ files: [], things: [] }))
export const askWhere = (files: File[], things: string[] = [], where: Where = {}) => void (files.length && useDropped.setState({ files, things, areas: where.areas, as: where.as }))
/** Files held over a person or an organisation are theirs; with Alt, and contacts to import, they are for what lies below. */
export function useDropFor(id: string) {
  const zone = useId(), over = useDragOver(zone), takes = (e: ReactDrag) => hasFiles(e.dataTransfer) && !e.altKey && dragKind(e.dataTransfer) !== 'vcard'
  const onFiles = (e: ReactDrag) => {
    if (!takes(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, dragKind(e.dataTransfer))
  }
  const onDrop = (e: ReactDrag) => {
    if (!takes(e) || [...e.dataTransfer.files].some(isVCard)) return
    e.preventDefault()
    e.stopPropagation()
    dragEnd()
    askWhere([...e.dataTransfer.files], [id])
  }
  return { over: !!over, drop: { onDragEnter: onFiles, onDragOver: onFiles, onDrop } }
}
/** Whether there is anything to ask: somebody who can write in one area only has no choice. */
export const asksAreas = (doc: Y.Doc) => areasToPick(doc, fileAreas()).filter((a) => mayWrite(doc, a.id)).length > 1

/**
 * A file dropped anywhere but on a view or page that takes it itself: vCards are imported, for
 * everything else it asks where it belongs. Listens on the window, so a dropped file never
 * replaces the app either.
 */
export function ScreenDrop() {
  const { doc } = useApp()
  const over = useDragOver(ZONE)
  const [request, setRequest] = useState<ImportRequest | null>(null)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const files = useDropped((s) => s.files), fault = useReading((r) => r.fault)

  useEffect(() => {
    // text editors take files themselves
    const ours = (e: DragEvent) => hasFiles(e.dataTransfer) && !(e.target as Element | null)?.closest?.('[contenteditable=true]')
    const onDrag = (e: DragEvent) => {
      if (!ours(e) || !e.dataTransfer) return
      e.preventDefault()
      const takes = !inDialog()
      e.dataTransfer.dropEffect = takes ? 'copy' : 'none'
      if (takes) dragOver(ZONE, dragKind(e.dataTransfer))
      else dragEnd()
    }
    const onLeave = (e: DragEvent) => {
      if (!e.relatedTarget) dragLeft()
    }
    const onDrop = async (e: DragEvent) => {
      dragEnd()
      if (!ours(e) || !e.dataTransfer) return
      e.preventDefault()
      if (inDialog()) return
      const all = [...e.dataTransfer.files], cards = all.filter(isVCard)
      if (!cards.length) return askWhere(all)
      const req = await readVCards(doc, cards)
      if (typeof req === 'string') setNote({ text: req, error: true })
      else {
        setNote(null)
        setRequest(req)
      }
    }
    window.addEventListener('dragenter', onDrag)
    window.addEventListener('dragover', onDrag)
    window.addEventListener('dragleave', onLeave)
    window.addEventListener('drop', onDrop)
    // no pointer events while dragging: the drag ended elsewhere, or was cancelled
    window.addEventListener('pointermove', dragEnd)
    return () => {
      window.removeEventListener('dragenter', onDrag)
      window.removeEventListener('dragover', onDrag)
      window.removeEventListener('dragleave', onLeave)
      window.removeEventListener('drop', onDrop)
      window.removeEventListener('pointermove', dragEnd)
    }
  }, [doc])

  return (
    <>
      <DropFrame className="fixed" icon={over === 'vcard' ? <IdCard /> : <ImageDown />} label={over === 'vcard' ? tr('common.vcard-import') : over ? tr('common.drop-here') : ''} />
      {fault && <DropNote text={fault} error className="fixed bottom-[calc(var(--bar-room)+0.5rem)] left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2" onClose={() => useReading.setState({ fault: '' })} />}
      {note && <DropNote {...note} className="fixed bottom-[calc(var(--bar-room)+0.5rem)] left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2" onClose={() => setNote(null)} />}
      {request && <VCardImportDialog request={request} onClose={() => setRequest(null)} onDone={(text) => setNote({ text })} />}
      {files.length > 0 && <WhereDialog key={files[0].name + files.length} files={files} onError={(text) => setNote({ text, error: true })} />}
      <Recorder />
      <CommentWindow />
    </>
  )
}

const KINDS: { kind: TagKind; add: string }[] = [
  { kind: KIND.person, add: tr('common.person-add') },
  { kind: KIND.org, add: tr('common.org-add') },
  { kind: KIND.place, add: tr('common.place-add') },
]

/**
 * Asks before anything is uploaded: whom or what the files belong to, and which areas they go to. The areas
 * are those they were dropped on, else those of what they belong to, else only one's own, until somebody
 * ticks others. Then one button saves.
 */
function WhereDialog({ files, onError }: { files: File[]; onError: (text: string) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc)
  const [things, setThings] = useState(useDropped.getState().things)
  const [{ areas: said, as }] = useState(useDropped.getState)
  // one's own area is there to be ticked
  useEffect(() => void ownArea(doc, user), [doc, user])
  const [ticked, setTicked] = useState<string[] | undefined>(said?.length ? said : undefined)
  const areas = (ticked ?? areasForFile(doc, user, { things }, undefined, false)).filter((a) => mayWrite(doc, a))
  const asks = asksAreas(doc)
  const pictures = as ? as === 'photos' : files.every((f) => /^(image|video)\//.test(f.type)), one = files.length === 1
  const only = things.length === 1 ? things[0] : ''
  const faces = pictures && one && files[0].type.startsWith('image/') && !!only && ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, only)))
  const [src, setSrc] = useState('')
  useEffect(() => {
    if (!files[0].type.startsWith('image/')) return
    const url = URL.createObjectURL(files[0])
    // eslint-disable-next-line react/set-state-in-effect
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [files])
  const close = () => useDropped.setState({ files: [], things: [], areas: undefined, as: undefined })
  const put = (what: () => Promise<unknown>) => {
    close()
    void what().catch((err: Error) => onError(tr('screenDrop.unreadable', { message: err.message })))
  }
  const save = pictures
    ? async () => {
        const ids = await addFiles(files, user, things, areas)
        if (one && ids[0]) showPhoto(ids[0], { list: ids })
        else if (!things.length) useUi.getState().set({ mainView: 'photos', photoPage: 'all', photoScroll: 0 })
      }
    : async () => showAdded(await addDocuments(files, user, things, areas), things)
  return (
    <SheetDialog open onOpenChange={(open) => !open && close()} label={tr('screenDrop.where-to')} className="h-auto sm:max-w-sm">
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <SheetHeader
          left={
            <RoundButton title={tr('common.cancel')} onClick={close}>
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('screenDrop.where-to')}
          help="area-files"
          subtitle={one ? files[0].name : tr('screenDrop.n-files', { n: files.length })}
        />
        {src && one && <img src={src} alt="" className="mx-auto mb-4 max-h-40 max-w-[70%] rounded-xl object-contain" />}
        <Group>
          {things.map((id) => (
            <button key={id} className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm font-medium" title={tr('common.remove')} onClick={() => setThings(things.filter((x) => x !== id))}>
              <ThingIcon id={id} size={28} /> <span className="min-w-0 flex-1 truncate">{thingTitle(doc, id)}</span> <X className="size-4 text-muted-foreground" />
            </button>
          ))}
          {KINDS.map(({ kind, add }) => (
            <PersonPicker key={kind} label={add} kinds={[kind]} exclude={things.map((id) => resolveWho(doc, id))} onPick={(id) => setThings([...things, id])} onCreate={(name) => setThings([...things, createNamed(doc, user, kind, name, areas)])} />
          ))}
        </Group>
        {asks && (
          <>
            <Group title={tr('areas.title')}>
              <AreaTicks value={areas} onChange={setTicked} />
            </Group>
            <p className="mx-6 -mt-2 mb-4 text-xs text-muted-foreground">{tr('screenDrop.areas-about')}</p>
          </>
        )}
        <div className="grid gap-2 px-3 pb-4">
          <Button className="h-11 rounded-full text-base" disabled={!areas.length} onClick={() => put(save)}>
            {pictures ? <Images /> : <FileText />} {tr('common.save')}
          </Button>
          {faces && (
            <Button variant="secondary" className="h-11 rounded-full text-base" disabled={!areas.length} onClick={() => put(() => addProfilePhoto(doc, user, only, files[0], { areas }))}>
              <CircleUser /> {kindOf(getThing(doc, only)) === KIND.org ? tr('screenDrop.logo') : tr('screenDrop.profile-picture')}
            </Button>
          )}
        </div>
      </div>
    </SheetDialog>
  )
}
