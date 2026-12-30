import { tr } from '@/i18n'
import { Ellipsis } from '@/components/icons'
import { useApp } from '@/context'
import { useWide } from '@/hooks/useEditing'
import { cn } from '@/lib/utils'
import { hasPicture } from '@/model/media'
import { stays } from '@/model/mediaFar'
import { photosWith } from '@/model/around'
import { photosAs, useFound, useNicksOn } from '@/model/mediaMany'
import { useMediaVersion } from '@/model/mediaStore'
import { EMPTY_FILTER, type Filter } from '@/model/filter'
import { getThing } from '@/model/ops'
import { spotOn } from '@/model/faceOf'
import { profileMedia } from '@/model/profilePhoto'
import { useUi } from '@/state/ui'
import { identityPhoto } from '../Identities'
import { MediaCrop } from './MediaView'
import { showPhoto } from './open'

const showing = photosWith

/** Without `photo` the photos view with everything they are on; else that photo, over what is open. `all`: those that follow it. */
export function useThingPhotos(id: string) {
  const { doc, filter, setView } = useApp()
  /** `as`: only in this identity */
  return (photo?: string, from?: HTMLElement, as?: string, all?: string[]) => {
    if (photo) return showPhoto(photo, { from, list: all ?? showing(doc, id, as).map((m) => m.id) })
    const only: Filter = { ...EMPTY_FILTER, sort: filter.sort, showOrgs: filter.showOrgs, tokens: [{ k: 'thing', id, ...(as === undefined ? { role: 'on' } : { as }) }] }
    setView('all')
    useUi.getState().go({ view: 'photos', photoPage: 'all', filter: only })
  }
}

/** All photos they are on, also those that are not in memory when there are very many (`list` to page through them, `n` how many). */
export function usePhotoList(id: string, as?: string) {
  const { doc } = useApp()
  useMediaVersion()
  const all = showing(doc, id, as), far = useFound(photosAs(doc, id, as, useNicksOn(doc, id)))
  const list = far ? [...all.filter((m) => stays(m)).map((m) => m.id), ...far] : undefined
  return { all, list, n: list?.length ?? all.length }
}

/** One row over the whole width: up to three more pictures, cut to the face, and the way to all of them. */
export function PhotoStrip({ id, as, className }: { id: string; /** only in this identity */ as?: string; className?: string }) {
  const { doc } = useApp()
  useMediaVersion()
  const open = useThingPhotos(id), wide = useWide()
  const { all, list, n } = usePhotoList(id, as)
  if (!all.length) return null
  const profile = as ? identityPhoto(doc, id, as)?.m.id : profileMedia(getThing(doc, id))
  const shown = all.filter((m) => m.id !== profile && hasPicture(m)).slice(0, wide ? 7 : 3)
  return (
    <div className={cn('grid w-full grid-cols-4 gap-2', wide && '@xl/page:grid-cols-6 @3xl/page:grid-cols-8', className)}>
      {shown.map((m, i) => (
        <button key={m.id} data-media={m.id} className={cn('aspect-square overflow-hidden rounded-xl shadow-xs transition hover:scale-[1.03] active:scale-95', i > 4 ? 'hidden @3xl/page:block' : i > 2 && 'hidden @xl/page:block')} title={m.props.title || tr('common.photo-open')} onClick={(e) => open(m.id, e.currentTarget, as, list)}>
          <MediaCrop m={m} shape={spotOn(doc, m, id)} size={wide ? 160 : 96} className="size-full" />
        </button>
      ))}
      <button className="flex aspect-square items-center justify-center rounded-xl bg-black/5 transition hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15" title={tr('common.all-photos', { n })} aria-label={tr('common.all-photos', { n })} onClick={() => open(undefined, undefined, as)}>
        <Ellipsis className="size-6" />
      </button>
    </div>
  )
}
