import { XIcon } from 'lucide-react'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DialogClose } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { beforeTextEdit, displayName, propsOf, propValue, removeProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { InfoButton } from './Fields'
import { RemoveButton } from './Grouped'

const NoteEditor = lazy(() => import('./NoteEditor').then((m) => ({ default: m.NoteEditor })))

/** the note's text, kept current while others type */
function useNoteText(prop: YProp | undefined) {
  const value = prop?.get('value')
  const [, bump] = useState(0)
  useEffect(() => {
    if (!value || typeof value !== 'object') return
    const t = value as Y.Text
    const f = () => bump((v) => v + 1)
    t.observe(f)
    return () => t.unobserve(f)
  }, [value])
  return prop ? propValue(prop) : ''
}

/**
 * A note in the person's card: only its first three lines, never editable here. A click opens
 * the note in a dialog, where it is edited.
 */
export function NotePreview({ thing, propId, prop, removable, placeholder, onOpen }: { thing: YThing; propId: string; prop: YProp; removable: boolean; placeholder: string; onOpen: () => void }) {
  const { doc, user } = useApp()
  const text = useNoteText(prop)
  const box = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text])
  return (
    <div className="flex items-start gap-2 px-3 py-1">
      {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
      <button className="min-w-0 flex-1 cursor-text py-2 text-left text-sm" onClick={onOpen}>
        <p ref={box} className={text.trim() ? 'line-clamp-3 break-words whitespace-pre-wrap' : 'text-muted-foreground/60'}>
          {text.trim() ? text : placeholder}
        </p>
        {cut && <span className="mt-0.5 block text-xs font-medium text-primary">Mehr anzeigen</span>}
      </button>
      <InfoButton prop={prop} thing={thing} fieldKey="note" />
    </div>
  )
}

/** The place to edit a note: wider than the card, saved as you type, closed with "Schließen". */
export function NoteDialog({ thing, propId, placeholder, onClose }: { thing: YThing; propId: string | null; placeholder: string; onClose: () => void }) {
  const { doc, user } = useApp()
  // keep the last note while the dialog fades out
  const [shown, setShown] = useState(propId)
  if (propId && propId !== shown) setShown(propId)
  const prop = shown ? propsOf(thing, 'note').find(([id]) => id === shown)?.[1] : undefined
  const value = prop?.get('value')
  return (
    <Dialog open={!!propId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent showCloseButton={false} className="flex max-h-[min(85dvh,48rem)] flex-col gap-0 p-0 sm:max-w-2xl">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 border-b px-3 py-2">
          <span />
          <DialogTitle className="text-center font-normal">
            <span className="block text-[11px] text-muted-foreground">Notiz zu</span>
            <span className="block text-sm">{displayName(thing)}</span>
          </DialogTitle>
          <DialogClose className="flex items-center gap-1 justify-self-end rounded-md px-2 py-1 text-sm text-primary hover:bg-muted">
            <XIcon className="size-4" />
            Schließen
          </DialogClose>
        </div>
        <div className="min-h-[40dvh] flex-1 overflow-y-auto px-4 pt-4 pb-6">
          {value && typeof value === 'object' && shown ? (
            <Suspense fallback={<p className="py-2 text-sm whitespace-pre-wrap">{(value as Y.Text).toString()}</p>}>
              <NoteEditor
                key={shown}
                ytext={value as Y.Text}
                field={shown}
                placeholder={placeholder}
                autoFocusEnd
                onBeforeLocalEdit={(prev) => beforeTextEdit(doc, user, thing, shown, prev)}
              />
            </Suspense>
          ) : (
            <p className="py-2 text-sm whitespace-pre-wrap">{String(value ?? '')}</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
