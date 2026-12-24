import { Ellipsis } from 'lucide-react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { isPicture, type Media } from '@/model/media'
import { mediaWith, useMediaVersion } from '@/model/mediaStore'
import { getThing, resolveWho } from '@/model/ops'
import { profileMedia } from '@/model/profilePhoto'
import { useUi } from '@/state/ui'
import { MediaCrop } from './MediaView'
import { showPhoto } from './open'

/** The photos view with what shows this person, organisation or place; with `photo` that one is open. */
export function useThingPhotos(id: string) {
  const { filter, setFilter, setView, compact, setListOpen, setSheetSnap } = useApp()
  return (photo?: string, from?: HTMLElement) => {
    setView('all')
    setFilter({ ...filter, query: '', tokens: [{ k: 'thing', id }] })
    useUi.getState().set({ mainView: 'photos', photoPage: 'all', photoScroll: 0 })
    if (compact) {
      setListOpen(false)
      if (!photo) setSheetSnap('peek')
    }
    if (photo) showPhoto(photo, { from })
  }
}

/** Up to three more pictures, cut to the face, and the way to all of them. */
export function PhotoStrip({ id, size = 56, className }: { id: string; size?: number; className?: string }) {
  const { doc } = useApp()
  useMediaVersion()
  const open = useThingPhotos(id)
  const all = mediaWith(doc, id)
  if (!all.length) return null
  const profile = profileMedia(getThing(doc, id))
  const shown = all.filter((m) => m.id !== profile && isPicture(m)).slice(0, 3)
  const spot = (m: Media) => m.links.find((l) => resolveWho(doc, l.thing) === id && l.shape)?.shape
  return (
    <div className={cn('flex items-center justify-center gap-2', className)}>
      {shown.map((m) => (
        <button key={m.id} data-media={m.id} className="overflow-hidden rounded-xl shadow-xs transition hover:scale-105 active:scale-95" style={{ width: size, height: size }} title={m.props.title || 'Foto öffnen'} onClick={(e) => open(m.id, e.currentTarget)}>
          <MediaCrop m={m} shape={spot(m)} size={size} className="size-full" />
        </button>
      ))}
      <button className="flex items-center justify-center rounded-full bg-black/5 transition hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15" style={{ width: size * 0.75, height: size * 0.75 }} title={`Alle Fotos (${all.length})`} aria-label={`Alle Fotos (${all.length})`} onClick={() => open()}>
        <Ellipsis className="size-5" />
      </button>
    </div>
  )
}
