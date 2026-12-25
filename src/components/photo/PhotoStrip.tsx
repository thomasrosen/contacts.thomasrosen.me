import { Ellipsis } from 'lucide-react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { isDocument, isPicture } from '@/model/media'
import { identityOn } from '@/model/identities'
import { mediaWith, useMediaVersion } from '@/model/mediaStore'
import { getThing } from '@/model/ops'
import { spotOn } from '@/model/faceOf'
import { profileMedia } from '@/model/profilePhoto'
import { useUi } from '@/state/ui'
import { identityPhoto } from '../Identities'
import { MediaCrop } from './MediaView'
import { showPhoto } from './open'

/** The photos view with what shows this person, organisation or place; with `photo` that one is open. */
export function useThingPhotos(id: string) {
  const { filter, setFilter, setView, compact, setListOpen, setSheetSnap } = useApp()
  /** `as`: only in this identity */
  return (photo?: string, from?: HTMLElement, as?: string) => {
    setView('all')
    setFilter({ ...filter, query: '', tokens: [{ k: 'thing', id, ...(as === undefined ? {} : { as }) }] })
    useUi.getState().set({ mainView: 'photos', photoPage: 'all', photoScroll: 0, openPhoto: '' })
    if (compact) {
      setListOpen(false)
      if (!photo) setSheetSnap('peek')
    }
    if (photo) showPhoto(photo, { from })
  }
}

/** One row over the whole width: up to three more pictures, cut to the face, and the way to all of them. */
export function PhotoStrip({ id, as, className }: { id: string; /** only in this identity */ as?: string; className?: string }) {
  const { doc } = useApp()
  useMediaVersion()
  const open = useThingPhotos(id)
  const all = mediaWith(doc, id).filter((m) => !isDocument(m)).filter((m) => as === undefined || identityOn(doc, m, id) === as)
  if (!all.length) return null
  const profile = as ? identityPhoto(doc, id, as)?.m.id : profileMedia(getThing(doc, id))
  const shown = all.filter((m) => m.id !== profile && isPicture(m)).slice(0, 3)
  return (
    <div className={cn('grid w-full grid-cols-4 gap-2', className)}>
      {shown.map((m) => (
        <button key={m.id} data-media={m.id} className="aspect-square overflow-hidden rounded-xl shadow-xs transition hover:scale-[1.03] active:scale-95" title={m.props.title || 'Foto öffnen'} onClick={(e) => open(m.id, e.currentTarget, as)}>
          <MediaCrop m={m} shape={spotOn(doc, m, id)} size={96} className="size-full" />
        </button>
      ))}
      <button className="flex aspect-square items-center justify-center rounded-xl bg-black/5 transition hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15" title={`Alle Fotos (${all.length})`} aria-label={`Alle Fotos (${all.length})`} onClick={() => open(undefined, undefined, as)}>
        <Ellipsis className="size-6" />
      </button>
    </div>
  )
}
