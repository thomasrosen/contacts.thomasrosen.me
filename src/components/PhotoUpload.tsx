import { tr } from '@/i18n'
import { IdCard, ImageDown, Loader } from '@/components/icons'
import { motion } from 'motion/react'
import { useEffect, useId, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { displayName, kindOf, thingIdOf } from '@/model/ops'
import { addProfilePhoto } from '@/model/profilePhoto'
import { KIND, type YThing } from '@/model/schema'
import { readVCards, type ImportRequest } from '@/model/vcardImport'
import { DropFrame, DropNote } from './DropFrame'
import { dragEnd, dragKind, dragOver, hasFiles, isImage, isVCard, useDragOver } from './fileDrag'
import { askWhere } from './ScreenDrop'
import { ContactImport } from './VCardImport'

const firstImage = (files: FileList | null | undefined) => [...(files ?? [])].find(isImage)

/**
 * Uploading a photo: `pick()` opens the system picker directly (on iOS: photo library, camera or
 * files), `upload(file)` puts it into the library (a logo, or the first picture of
 * a person, is shown right away; else the best one is, see profilePhoto.ts) (and returns what went wrong, if anything).
 */
export function usePhotoUpload(thing: YThing | undefined) {
  const { doc, user } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement | null>(null)

  const upload = async (file: File) => {
    if (!thing) return ''
    setBusy(true)
    setError('')
    try {
      await addProfilePhoto(doc, user, thingIdOf(thing)!, file)
      return ''
    } catch (e) {
      const text = tr('photoUpload.unreadable', { message: (e as Error).message })
      setError(text)
      return text
    } finally {
      setBusy(false)
    }
  }

  const pick = () => input.current?.click()
  const fileInput = (
    <input
      ref={input}
      type="file"
      accept="image/*"
      hidden
      onChange={(e) => {
        const f = firstImage(e.target.files)
        e.target.value = ''
        if (f) void upload(f)
      }}
    />
  )
  return { upload, pick, busy, error, setError, fileInput }
}

type Drop = { thing: YThing } & ({ kind: 'image'; file: File } | { kind: 'vcard'; request: ImportRequest } | { kind: 'note'; text: string; error?: boolean })

/**
 * Makes an area accept a dropped image for `thing` and, with `contactId`, a vCard to import into
 * it: while one is dragged over it, the whole area says so; after the drop it asks first.
 * Without `thing` it takes nothing (the drop goes to whatever is around it).
 */
export function PhotoDropArea({
  thing,
  contactId,
  className,
  children,
  dark,
  picks,
}: {
  thing: YThing | undefined
  contactId?: string
  className?: string
  children: ReactNode
  /** gallery style (black background) */
  dark?: boolean
  /** which part of the window it is, for choosing (picks.ts) */
  picks?: string
}) {
  const { doc } = useApp()
  const zone = useId()
  const over = useDragOver(zone)
  const [drop, setDrop] = useState<Drop | null>(null)
  // it belongs to who was open at the drop, not to whoever is opened next
  const shown = drop && drop.thing === thing ? drop : null

  // dialogs opened from here are React children too, but not inside the area
  const mine = (e: DragEvent) => !!thing && hasFiles(e.dataTransfer) && e.currentTarget.contains(e.target as Node)
  const onDrag = (e: DragEvent) => {
    if (!mine(e)) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    dragOver(zone, dragKind(e.dataTransfer))
  }
  const onDrop = async (e: DragEvent) => {
    if (!mine(e) || !thing) return
    e.preventDefault()
    e.stopPropagation()
    dragEnd()
    const files = [...e.dataTransfer.files]
    const cards = contactId ? files.filter(isVCard) : []
    const image = files.find(isImage)
    if (cards.length) {
      const request = await readVCards(doc, cards)
      setDrop(typeof request === 'string' ? { thing, kind: 'note', text: request, error: true } : { thing, kind: 'vcard', request })
    } else if (contactId) askWhere(files, [contactId])
    else if (image) setDrop({ thing, kind: 'image', file: image })
    else setDrop({ thing, kind: 'note', text: tr('photoUpload.not-a-picture'), error: true })
  }

  const label = !over ? '' : !contactId ? tr('photoUpload.drop-picture') : over === 'vcard' ? tr('photoUpload.import-vcard', { thing: displayName(thing) }) : tr('common.drop-here')

  return (
    <div data-picks={picks} className={cn('relative', className)} onDragEnter={onDrag} onDragOver={onDrag} onDrop={onDrop}>
      {children}
      <DropFrame dark={dark} label={label} icon={over === 'vcard' && contactId ? <IdCard /> : <ImageDown />} />
      {shown?.kind === 'note' && <DropNote text={shown.text} error={shown.error} onClose={() => setDrop(null)} />}
      {shown?.kind === 'image' && (
        <ConfirmUpload
          thing={shown.thing}
          file={shown.file}
          dark={dark}
          onClose={() => setDrop(null)}
          onError={(text) => setDrop({ thing: shown.thing, kind: 'note', text, error: true })}
        />
      )}
      {shown?.kind === 'vcard' && contactId && (
        <ContactImport
          request={shown.request}
          contactId={contactId}
          onClose={() => setDrop((d) => (d?.kind === 'vcard' ? null : d))}
          onDone={(text) => setDrop({ thing: shown.thing, kind: 'note', text })}
        />
      )}
    </div>
  )
}

function ConfirmUpload({ thing, file, dark, onClose, onError }: { thing: YThing; file: File; dark?: boolean; onClose: () => void; onError: (text: string) => void }) {
  const { upload, busy } = usePhotoUpload(thing)
  const [src, setSrc] = useState('')
  // created in the effect (not in a memo), so StrictMode's double effect run can't revoke it
  useEffect(() => {
    const url = URL.createObjectURL(file)
    // eslint-disable-next-line react/set-state-in-effect
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <div className={cn('absolute inset-0 z-50 flex items-center justify-center p-4', dark ? 'bg-black/70' : 'bg-background/70 backdrop-blur-sm')}>
      <motion.div
        className="flex w-full max-w-xs flex-col items-center gap-3 rounded-3xl bg-popover p-4 text-popover-foreground shadow-xl"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
      >
        {src && <img src={src} alt="" className="size-40 rounded-full object-cover" />}
        <p className="text-sm font-medium">{tr('photoUpload.confirm')}</p>
        {kindOf(thing) === KIND.org && <p className="-mt-2 text-xs text-muted-foreground">{tr('photoUpload.new-logo')}</p>}
        <div className="flex gap-2">
          <Button variant="outline" onClick={onClose} disabled={busy}>
            {tr('common.cancel')}
          </Button>
          <Button
            onClick={async () => {
              const error = await upload(file)
              if (error) onError(error)
              else onClose()
            }}
            disabled={busy}
            autoFocus
          >
            {busy && <Loader className="animate-spin" />} {tr('common.upload')}
          </Button>
        </div>
      </motion.div>
    </div>
  )
}
