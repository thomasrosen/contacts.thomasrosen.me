import { ImagePlus, LayoutGrid, Trash2, UserCheck, UserRound, X } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { cn } from '@/lib/utils'
import { deletePhoto, selectPhoto, type PhotoInfo } from '@/model/ops'
import type { YThing } from '@/model/schema'
import { PhotoDropArea, usePhotoUpload } from './PhotoUpload'

/** Shared element ids: the avatar, the full-screen slide and the grid tile of a photo animate into each other. */
const photoLayoutId = (id: string) => `photo-${id}`

const SPRING = { type: 'spring', stiffness: 380, damping: 38, mass: 0.9 } as const

function Img({ id, className, contain, radius = 0 }: { id: string; className?: string; contain?: boolean; radius?: number | string }) {
  const src = usePhotoSrc(id)
  return (
    <motion.div layoutId={photoLayoutId(id)} transition={SPRING} className={cn('overflow-hidden bg-white/5', className)} style={{ borderRadius: radius }}>
      {src && <img src={src} alt="" draggable={false} className={cn('size-full select-none', contain ? 'object-contain' : 'object-cover')} />}
    </motion.div>
  )
}

const fmtDate = (t?: number) => (t ? new Date(t).toLocaleDateString('de-DE', { dateStyle: 'medium' }) : '')

/**
 * Full-screen photo viewer: black background, swipe between photos (native scroll snapping, so
 * the photo follows the finger and rubber-bands at the ends), "Alle Bilder" shows a grid.
 * Photos fly from the avatar / grid tile to their place and back (shared layout animation).
 */
export function PhotoGallery({ thing, name, photos: all, startId, onClose, contain }: { thing: YThing; name: string; photos: PhotoInfo[]; startId?: string; onClose: () => void; contain?: boolean }) {
  const { doc, user } = useApp()
  // the profile photo first, then the newest
  const photos = [...all].sort((a, b) => Number(b.current) - Number(a.current))
  const { pick, fileInput } = usePhotoUpload(thing)
  const [index, setIndex] = useState(() => Math.max(0, photos.findIndex((p) => p.id === startId)))
  const [grid, setGrid] = useState(false)
  const scroller = useRef<HTMLDivElement | null>(null)
  const current = photos[Math.min(index, photos.length - 1)]
  const viewedId = useRef(current?.id)

  // keep showing the same photo when the order changes (new profile photo, upload, delete)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {
    const i = photos.findIndex((p) => p.id === viewedId.current)
    const el = scroller.current
    if (i >= 0 && i !== index) {
      setIndex(i)
      if (el) el.scrollLeft = i * el.clientWidth
    } else viewedId.current = photos[Math.min(index, photos.length - 1)]?.id
  })
  useEffect(() => {
    if (!all.length) onClose()
  }, [all.length, onClose])

  // position the strip on the open photo before anything is measured or painted
  const attachScroller = useCallback(
    (el: HTMLDivElement | null) => {
      scroller.current = el
      if (el) el.scrollLeft = index * el.clientWidth
    },
    // only on mount of the strip (it remounts when leaving the grid)
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [grid],
  )

  const go = (i: number) => {
    const el = scroller.current
    if (!el) return
    el.scrollTo({ left: Math.max(0, Math.min(photos.length - 1, i)) * el.clientWidth, behavior: 'smooth' })
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      } else if (!grid && e.key === 'ArrowRight') go(index + 1)
      else if (!grid && e.key === 'ArrowLeft') go(index - 1)
    }
    window.addEventListener('keydown', onKey, true)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', onKey, true)
      document.body.style.overflow = overflow
    }
  })

  if (!current) return null
  const caption = current.source ? `Von ${current.source.service} (${current.source.user})` : `Hinzugefügt am ${fmtDate(current.addedAt)}`

  const remove = () => {
    if (!confirm('Dieses Bild löschen? (In Server-Backups bleibt es noch eine Weile erhalten.)')) return
    const next = photos[index + 1] ?? photos[index - 1]
    viewedId.current = next?.id
    deletePhoto(doc, user, thing, current.id)
    // deleting the profile photo makes the next one the profile photo
    if (current.current && next) selectPhoto(doc, user, thing, next.id)
  }
  const pill = 'flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-sm transition hover:bg-white/20 disabled:opacity-60 disabled:hover:bg-white/10'

  return createPortal(
    <PhotoDropArea thing={thing} dark className="fixed inset-0 z-[200] text-white">
      {fileInput}
      <div role="dialog" aria-modal aria-label={`Bilder von ${name}`}>
      <motion.div className="absolute inset-0 bg-black" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} />

      {/* top bar */}
      <motion.div
        className="absolute inset-x-0 top-0 z-10 grid grid-cols-[1fr_auto_1fr] items-center gap-2 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
      >
        <button className="justify-self-start rounded-full bg-white/10 p-2 transition hover:bg-white/20" onClick={onClose} title="Schließen" aria-label="Schließen">
          <X className="size-5" />
        </button>
        <div className="min-w-0 text-center leading-tight">
          <div className="text-[11px] text-white/60">Bilder von</div>
          <div className="truncate text-sm font-semibold">{name}</div>
        </div>
        <div className="flex items-center gap-1.5 justify-self-end">
          <AnimatePresence initial={false} mode="popLayout">
            {!grid && (
              <motion.div key="actions" className="flex items-center gap-1.5" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.9 }}>
                <button className={cn(pill, 'px-2')} onClick={remove} title="Bild löschen" aria-label="Bild löschen">
                  <Trash2 className="size-4" />
                </button>
                <button
                  className={pill}
                  disabled={current.current}
                  onClick={() => selectPhoto(doc, user, thing, current.id)}
                  title={current.current ? 'Ist das Profilbild' : 'Als Profilbild verwenden'}
                >
                  <UserCheck className="size-4" />
                  <span className="hidden sm:inline">{current.current ? 'Profilbild' : 'Als Profilbild'}</span>
                </button>
                <button className={pill} onClick={() => setGrid(true)} title="Alle Bilder">
                  <span className="hidden sm:inline">Alle Bilder</span> <LayoutGrid className="size-4" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>

      {grid ? (
        <div className="absolute inset-0 overflow-y-auto pt-[calc(max(0.75rem,env(safe-area-inset-top))+3.5rem)] pb-[env(safe-area-inset-bottom)]">
          <div className="grid grid-cols-3 gap-0.5 sm:grid-cols-4 lg:grid-cols-6">
            <button className="group aspect-square p-1.5" onClick={pick} title="Bild hochladen">
              <span className="flex size-full flex-col items-center justify-center gap-1.5 rounded-2xl border-2 border-dashed border-white/35 text-white/70 transition group-hover:border-white/70 group-hover:text-white">
                <span className="relative">
                  <UserRound className="size-8" strokeWidth={1.5} />
                  <ImagePlus className="absolute -right-2 -bottom-1 size-4 rounded bg-black" />
                </span>
                <span className="text-xs font-medium">Bild hochladen</span>
              </span>
            </button>
            {photos.map((p, i) => (
              <button
                key={p.id}
                className="relative aspect-square"
                onClick={() => {
                  viewedId.current = p.id
                  setIndex(i)
                  setGrid(false)
                }}
              >
                <Img id={p.id} className="size-full" contain={contain} />
                {p.current && <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-1.5 py-0.5 text-[10px]">Profilbild</span>}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div
            ref={attachScroller}
            className="absolute inset-0 flex snap-x snap-mandatory overflow-x-auto overflow-y-hidden overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            onScroll={(e) => {
              const el = e.currentTarget
              const i = Math.round(el.scrollLeft / el.clientWidth)
              if (i !== index) {
                viewedId.current = photos[i]?.id
                setIndex(i)
              }
            }}
          >
            {photos.map((p) => (
              <div key={p.id} className="flex h-full w-full shrink-0 snap-center snap-always items-center justify-center">
                <Img id={p.id} className="aspect-square w-[min(100vw,calc(100dvh-9rem))]" contain={contain} />
              </div>
            ))}
          </div>
          <motion.div
            className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center gap-2 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] text-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <div className="text-xs text-white/60">
              {caption}
              {photos.length > 1 && ` · ${index + 1} von ${photos.length}`}
            </div>
            {current.current && <span className="rounded-full bg-white/10 px-3 py-1 text-xs text-white/70">Profilbild</span>}
          </motion.div>
        </>
      )}
      </div>
    </PhotoDropArea>,
    document.body,
  )
}

/** The big avatar in the editor: a shared element with the gallery, so the photo flies open. */
export function HeroPhoto({ id, size, contain, hidden }: { id: string; size: number; contain?: boolean; hidden?: boolean }) {
  const src = usePhotoSrc(id)
  if (hidden) return <span className="block" style={{ width: size, height: size }} />
  return (
    <motion.div layoutId={photoLayoutId(id)} transition={SPRING} className="overflow-hidden shadow-sm" style={{ width: size, height: size, borderRadius: contain ? size * 0.22 : size / 2 }}>
      {src && <img src={src} alt="" draggable={false} className={cn('size-full', contain ? 'object-contain' : 'object-cover')} />}
    </motion.div>
  )
}
