import type { YThing } from '@/model/schema'
import { currentPhoto, initials, kindOf } from '@/model/ops'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { cn } from '@/lib/utils'

/**
 * People: round photo or initials (Apple Contacts style).
 * Organisations: slightly rounded square; a logo is shown whole ("contain") without background.
 */
export function ThingAvatar({ thing, size = 32, className }: { thing: YThing | undefined; size?: number; className?: string }) {
  const src = usePhotoSrc(currentPhoto(thing))
  const org = kindOf(thing) === 'org'
  return (
    <span
      className={cn(
        // align-top: with a photo inside, a button or frame around it would else grow by the room below the line
        'inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold text-white select-none align-top',
        org ? 'rounded-[22%]' : 'rounded-full',
        !src && (org ? 'bg-linear-to-b from-slate-400 to-slate-600' : 'bg-linear-to-b from-zinc-300 to-zinc-500'),
        src && org && 'bg-transparent',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? <img src={src} alt="" className={cn('size-full', org ? 'object-contain' : 'object-cover')} draggable={false} /> : initials(thing)}
    </span>
  )
}
