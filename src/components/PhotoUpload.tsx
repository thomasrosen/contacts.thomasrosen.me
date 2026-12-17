import { ImageDown, Loader2 } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useRef, useState, type DragEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { addPhoto, uid } from '@/model/ops'
import { resizePhoto, storePhoto } from '@/model/photos'
import type { YThing } from '@/model/schema'

const hasFiles = (e: DragEvent) => [...e.dataTransfer.types].includes('Files')
const firstImage = (files: FileList | null | undefined) => [...(files ?? [])].find((f) => f.type.startsWith('image/'))

/**
 * Uploading a photo: `pick()` opens the system picker directly (on iOS: photo library, camera or
 * files), `upload(file)` resizes, stores and makes it the current photo.
 */
export function usePhotoUpload(thing: YThing | undefined) {
  const { doc, user } = useApp()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = useRef<HTMLInputElement | null>(null)

  const upload = async (file: File) => {
    if (!thing) return
    setBusy(true)
    setError('')
    try {
      const blob = await resizePhoto(file)
      const id = uid()
      await storePhoto(id, blob)
      addPhoto(doc, user, thing, id)
    } catch (e) {
      setError(`Bild konnte nicht gelesen werden (${(e as Error).message})`)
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

/**
 * Makes an area accept a dropped image: while an image is dragged over it, the whole area says
 * so; after the drop it asks before uploading.
 */
export function PhotoDropArea({
  thing,
  className,
  children,
  dark,
  overlayClassName,
}: {
  thing: YThing
  className?: string
  children: ReactNode
  /** gallery style (black background) */
  dark?: boolean
  overlayClassName?: string
}) {
  const { upload, busy, error, setError } = usePhotoUpload(thing)
  const [dragging, setDragging] = useState(false)
  const [pending, setPending] = useState<File | null>(null)
  const depth = useRef(0)

  return (
    <div
      className={cn('relative', className)}
      onDragEnter={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.stopPropagation()
        depth.current++
        setDragging(true)
      }}
      onDragOver={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.stopPropagation()
        e.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(e) => {
        if (!hasFiles(e)) return
        e.stopPropagation()
        depth.current = Math.max(0, depth.current - 1)
        if (!depth.current) setDragging(false)
      }}
      onDrop={(e) => {
        if (!hasFiles(e)) return
        e.preventDefault()
        e.stopPropagation()
        depth.current = 0
        setDragging(false)
        const f = firstImage(e.dataTransfer.files)
        if (f) setPending(f)
        else setError('Das ist kein Bild.')
      }}
    >
      {children}
      <AnimatePresence>
        {dragging && (
          <motion.div
            key="drop"
            className={cn(
              'pointer-events-none absolute inset-0 z-50 flex items-center justify-center p-3',
              dark ? 'bg-black/70' : 'bg-background/85 backdrop-blur-sm',
              overlayClassName,
            )}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
          >
            <div
              className={cn(
                'flex size-full flex-col items-center justify-start rounded-3xl border-2 border-dashed text-center',
                dark ? 'border-white/50 text-white' : 'border-primary/60 text-primary',
              )}
            >
              <div className="sticky top-[30vh] my-[20vh] flex flex-col items-center gap-2">
                <ImageDown className="size-8" />
                <p className="text-sm font-medium">Bild hier fallen lassen</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {error && !pending && (
        <button
          className="absolute inset-x-3 bottom-3 z-50 rounded-xl bg-destructive px-3 py-2 text-left text-sm text-white shadow-lg"
          onClick={() => setError('')}
          title="Ausblenden"
        >
          {error}
        </button>
      )}
      {pending && (
        <ConfirmUpload
          file={pending}
          busy={busy}
          dark={dark}
          onCancel={() => setPending(null)}
          onConfirm={async () => {
            await upload(pending)
            setPending(null)
          }}
        />
      )}
    </div>
  )
}

function ConfirmUpload({ file, busy, dark, onCancel, onConfirm }: { file: File; busy: boolean; dark?: boolean; onCancel: () => void; onConfirm: () => void }) {
  const [src, setSrc] = useState('')
  // created in the effect (not in a memo), so StrictMode's double effect run can't revoke it
  useEffect(() => {
    const url = URL.createObjectURL(file)
    // eslint-disable-next-line react/set-state-in-effect
    setSrc(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return (
    <div className={cn('absolute inset-0 z-50 flex items-start justify-center p-4', dark ? 'bg-black/70' : 'bg-background/70 backdrop-blur-sm')}>
      <motion.div
        className="sticky top-[15vh] mt-[15vh] flex w-full max-w-xs flex-col items-center gap-3 rounded-3xl bg-popover p-4 text-popover-foreground shadow-xl"
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
      >
        {src && <img src={src} alt="" className="size-40 rounded-full object-cover" />}
        <p className="text-sm font-medium">Dieses Bild hochladen?</p>
        <p className="-mt-2 text-xs text-muted-foreground">Es wird das neue Profilbild, die bisherigen bleiben in der Galerie.</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onCancel} disabled={busy}>
            Abbrechen
          </Button>
          <Button onClick={onConfirm} disabled={busy} autoFocus>
            {busy && <Loader2 className="animate-spin" />} Hochladen
          </Button>
        </div>
      </motion.div>
    </div>
  )
}
