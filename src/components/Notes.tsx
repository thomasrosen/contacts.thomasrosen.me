import { tr } from '@/i18n'
import { X } from '@/components/icons'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type * as Y from 'yjs'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { DialogClose } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { beforeTextEdit, displayName, propsOf, propValue, removeProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { InfoButton } from './Fields'
import { RemoveButton, useReadOnly } from './Grouped'
import { Markdown } from './Markdown'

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
 * A note in the person's card: only its first five lines, never editable here. A click opens
 * the note in a dialog, where it is edited.
 */
export function NotePreview({ thing, propId, prop, removable, placeholder, onOpen }: { thing: YThing; propId: string; prop: YProp; removable: boolean; placeholder: string; onOpen: () => void }) {
  const { doc, user } = useApp()
  const text = useNoteText(prop)
  const box = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  // only looked at: a tap shows all of it
  const read = useReadOnly()
  const [whole, setWhole] = useState(false)
  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const check = () => setCut(el.scrollHeight > el.clientHeight + 1)
    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    return () => ro.disconnect()
  }, [text, whole])
  if (read && !text.trim()) return null
  return (
    <div className="flex items-start gap-2 px-3 py-1">
      {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
      <button className="group min-w-0 flex-1 py-2 text-left text-sm" onClick={read ? () => setWhole(!whole) : onOpen}>
        <p ref={box} className={text.trim() ? `${whole && read ? '' : 'line-clamp-5'} break-words whitespace-pre-wrap` : 'text-muted-foreground/60'}>
          {text.trim() ? <Markdown text={text} /> : placeholder}
        </p>
        {cut && <span className="mt-2 inline-block cursor-pointer text-xs font-medium text-primary opacity-60 transition-opacity group-hover:opacity-100">{tr('common.show-more')}</span>}
      </button>
      <InfoButton prop={prop} thing={thing} fieldKey="note" />
    </div>
  )
}

/** The place to edit a note: full screen on a phone, a wide window elsewhere; saved as you type, closed top left. */
export function NoteDialog({ thing, propId, placeholder, onClose }: { thing: YThing; propId: string | null; placeholder: string; onClose: () => void }) {
  const { doc, user } = useApp()
  // keep the last note while the dialog fades out
  const [shown, setShown] = useState(propId)
  if (propId && propId !== shown) setShown(propId)
  const prop = shown ? propsOf(thing, 'note').find(([id]) => id === shown)?.[1] : undefined
  const value = prop?.get('value')
  return (
    <Dialog open={!!propId} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        showCloseButton={false}
        // phone: the whole screen; wider screens: a large centred window
        className="flex flex-col gap-0 p-0 max-sm:inset-0 max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-0 max-sm:rounded-none max-sm:pt-[var(--safe-t)] max-sm:ring-0 sm:h-[calc(100dvh-3rem)] sm:max-w-2xl"
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-3 pb-1">
          <DialogClose
            className="flex size-10 items-center justify-center justify-self-start rounded-full bg-muted text-foreground transition hover:bg-muted/70 active:scale-95"
            aria-label={tr('common.close')}
            title={tr('common.close')}
          >
            <X className="size-5" />
          </DialogClose>
          <DialogTitle className="min-w-0 text-center font-normal">
            <span className="block text-xs text-muted-foreground">{tr('notes.note-on')}</span>
            <span className="block max-w-[60vw] truncate text-base font-semibold sm:max-w-md">{displayName(thing)}</span>
          </DialogTitle>
          <span />
        </div>
        <div className="min-h-[40dvh] flex-1 overflow-y-auto px-4 pt-2 pb-[calc(var(--safe-b)+1.5rem)]">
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
            <p className="py-2 text-sm whitespace-pre-wrap"><Markdown text={String(value ?? '')} /></p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
