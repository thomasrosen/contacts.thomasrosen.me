import { IdCard } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useApp } from '@/context'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { DropFrame, DropNote } from './DropFrame'
import { dragEnd, dragKind, dragLeft, dragOver, hasFiles, isVCard, useDragOver } from './fileDrag'
import { VCardImportDialog } from './VCardImport'

const ZONE = 'screen'
/** a dialog is open: it has to be finished first */
const inDialog = () => !!document.querySelector('[data-slot=dialog-overlay]')

/**
 * A vCard dropped anywhere but on an open contact (that one takes it itself, see PhotoDropArea):
 * imported as a new contact, or into the one it matches. Listens on the window, so a dropped file
 * never replaces the app either.
 */
export function ScreenDrop() {
  const { doc } = useApp()
  const over = useDragOver(ZONE)
  const [request, setRequest] = useState<ImportRequest | null>(null)
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)

  useEffect(() => {
    // text editors take files themselves
    const ours = (e: DragEvent) => hasFiles(e.dataTransfer) && !(e.target as Element | null)?.closest?.('[contenteditable=true]')
    const onDrag = (e: DragEvent) => {
      if (!ours(e) || !e.dataTransfer) return
      e.preventDefault()
      const kind = dragKind(e.dataTransfer)
      const takes = (kind === 'vcard' || kind === 'unknown') && !inDialog()
      e.dataTransfer.dropEffect = takes ? 'copy' : 'none'
      if (takes) dragOver(ZONE, kind)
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
      const cards = [...e.dataTransfer.files].filter(isVCard)
      if (!cards.length) return setNote({ text: 'Das ist keine vCard.', error: true })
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
      <DropFrame className="fixed" icon={<IdCard />} label={over ? 'vCard importieren' : ''} />
      {note && <DropNote {...note} className="fixed bottom-[calc(1rem+var(--safe-b,0px))] left-1/2 w-max max-w-[calc(100%-2rem)] -translate-x-1/2" onClose={() => setNote(null)} />}
      {request && <VCardImportDialog request={request} onClose={() => setRequest(null)} onDone={(text) => setNote({ text })} />}
    </>
  )
}
