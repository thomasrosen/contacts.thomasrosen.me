import type { MouseEvent } from 'react'
import { ChefHat } from '@/components/icons'
import { useApp } from '@/context'
import { useAnySrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { docTitle, guideOf } from '@/model/documents'
import { guideTime, topOf } from '@/model/guide'
import { readable } from '@/model/markdown'
import { hasPicture, type Media } from '@/model/media'
import { makersOf } from '@/model/mediaFilter'
import { displayName, getThing } from '@/model/ops'
import { filePick } from '@/model/picks'
import { UploadRing } from '../photo/Steps'
import { coverOf } from './DocThumb'
import { spanText } from './format'

/** A recipe as a square: the dish, on it its name, how long it takes and what it is about, as much of it as there is room for. The smallest are only the picture. Where there is more than recipes, they look like all others (FileTile). */
export function RecipeTile({ m, onOpen }: { m: Media; onOpen: (e: MouseEvent<HTMLElement>) => void }) {
  const { doc } = useApp()
  const guide = guideOf(m), time = guide && guideTime(guide), title = docTitle(m), cover = guide ? coverOf(guide) : hasPicture(m) ? m : undefined, src = useAnySrc(cover, 1600)
  const about = guide && topOf(guide).about, facts = [...makersOf(doc, m).map((id) => displayName(getThing(doc, id))), time && spanText(time)].filter(Boolean).join(' · ')
  return (
    <button data-pick={m.deletedAt ? undefined : filePick(m.id)} title={title} aria-label={title} className="@container/tile group relative block aspect-square w-full min-w-0 overflow-hidden rounded-3xl bg-(--guide-paper) text-left [--pick-gap:3px]" onClick={onOpen}>
      {cover ? (
        <>
          {src && <img src={src} alt="" draggable={false} className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-103" />}
          <span aria-hidden className="absolute inset-0 hidden bg-linear-to-t from-black/75 via-black/20 via-45% to-transparent to-70% @min-[8rem]/tile:block" />
        </>
      ) : (
        <ChefHat className="absolute inset-0 m-auto size-1/3 text-foreground/15 @min-[8rem]/tile:top-[9%] @min-[8rem]/tile:left-[9%] @min-[8rem]/tile:m-0" />
      )}
      <span className={cn('absolute inset-x-0 bottom-0 hidden gap-0.5 p-3.5 @min-[8rem]/tile:grid @min-[14rem]/tile:p-5 @min-[22rem]/tile:gap-1.5 @min-[22rem]/tile:p-7', cover && 'text-white')}>
        <span className="line-clamp-2 text-base leading-tight font-semibold wrap-anywhere @min-[14rem]/tile:text-xl @min-[22rem]/tile:text-3xl @min-[22rem]/tile:tracking-tight">{title}</span>
        {facts && <span className={cn('truncate text-sm @min-[22rem]/tile:text-lg', cover ? 'text-white/80' : 'text-muted-foreground')}>{facts}</span>}
        {about && <span className="hidden text-sm leading-snug @min-[14rem]/tile:line-clamp-2 @min-[22rem]/tile:line-clamp-3 @min-[22rem]/tile:text-lg">{readable(about)}</span>}
      </span>
      <UploadRing id={m.id} className="absolute top-2.5 right-2.5" />
    </button>
  )
}
