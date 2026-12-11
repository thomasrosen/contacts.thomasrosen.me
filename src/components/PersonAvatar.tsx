import type { YPerson } from '@/model/schema'
import { currentPhoto, initials } from '@/model/ops'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { cn } from '@/lib/utils'

/** Round avatar: the person's photo, or their initials on a grey gradient (like Apple Contacts). */
export function PersonAvatar({ person, size = 32, className }: { person: YPerson | undefined; size?: number; className?: string }) {
  const src = usePhotoSrc(currentPhoto(person))
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-linear-to-b from-zinc-300 to-zinc-500 font-semibold text-white select-none',
        className,
      )}
      style={{ width: size, height: size, fontSize: size * 0.38 }}
    >
      {src ? <img src={src} alt="" className="size-full object-cover" draggable={false} /> : initials(person)}
    </span>
  )
}
