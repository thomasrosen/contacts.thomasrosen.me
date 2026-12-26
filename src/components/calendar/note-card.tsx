import { X } from '@/components/icons'
import { useLayoutEffect, useRef, useState } from 'react'
import { Dialog, DialogClose, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { useI18n } from './lib/i18n'

/** A note: its first lines, and a tap opens all of it. With `onChange` it is written there. `about`: what it belongs to. */
export function NoteCard({ text, about, onChange }: { text: string; about: string; onChange?: (text: string) => void }) {
  const { t } = useI18n()
  const box = useRef<HTMLParagraphElement>(null)
  const [cut, setCut] = useState(false)
  const [open, setOpen] = useState(false)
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
    <>
      <button type="button" data-slot="note-card" className="group block w-full px-3 py-3 text-left text-sm outline-none focus-visible:bg-muted" onClick={() => setOpen(true)}>
        <p ref={box} className={text.trim() ? 'line-clamp-5 break-words whitespace-pre-wrap' : 'text-muted-foreground/60'}>
          {text.trim() || t.event.addNote}
        </p>
        {cut && <span className="mt-2 inline-block text-xs font-medium text-primary opacity-60 transition-opacity group-hover:opacity-100">{t.event.more}</span>}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent showCloseButton={false} className="flex flex-col gap-0 p-0 max-sm:inset-0 max-sm:top-0 max-sm:left-0 max-sm:h-dvh max-sm:max-w-none max-sm:translate-0 max-sm:rounded-none max-sm:pt-[var(--safe-t)] max-sm:ring-0 sm:h-[calc(100dvh-3rem)] sm:max-w-2xl">
          <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-3 pb-1">
            <DialogClose className="flex size-10 items-center justify-center justify-self-start rounded-full bg-muted text-foreground transition hover:bg-muted/70 active:scale-95" aria-label={t.close}>
              <X className="size-5" />
            </DialogClose>
            <DialogTitle className="min-w-0 text-center font-normal">
              <span className="block text-xs text-muted-foreground">{t.event.notes}</span>
              <span className="block max-w-[60vw] truncate text-base font-semibold sm:max-w-md">{about}</span>
            </DialogTitle>
            <span />
          </div>
          {onChange ? (
            <textarea autoFocus aria-label={t.event.notes} placeholder={t.event.addNote} value={text} onChange={(e) => onChange(e.target.value)} className="min-h-[40dvh] flex-1 resize-none bg-transparent px-4 pt-3 pb-[calc(var(--safe-b,0px)+1.5rem)] text-base leading-relaxed outline-none placeholder:text-muted-foreground/60" />
          ) : (
            <p className="min-h-[40dvh] flex-1 overflow-y-auto px-4 pt-3 pb-[calc(var(--safe-b,0px)+1.5rem)] text-base leading-relaxed break-words whitespace-pre-wrap">{text}</p>
          )}
        </DialogContent>
      </Dialog>
    </>
  )
}
