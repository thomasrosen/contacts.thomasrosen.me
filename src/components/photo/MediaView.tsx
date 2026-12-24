import { FileText, Film, Music } from 'lucide-react'
import { useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { cropSquare, isPicture, mediaKind, type Media, type Shape } from '@/model/media'

/** Stands for a file without a picture. */
export function FileIcon({ m, className }: { m: Media; className?: string }) {
  const kind = mediaKind(m), Icon = kind === 'video' ? Film : kind === 'audio' ? Music : FileText
  return <Icon className={className} strokeWidth={1.5} />
}

/** "MOV" */
export const fileType = (m: Media) => (/\.([a-z0-9]{1,5})$/i.exec(m.name)?.[1] ?? m.mime.split('/')[1] ?? '').toUpperCase().replace('JPEG', 'JPG')

/** A square cut out of a picture: around a spot with some air, else its middle. */
export function MediaCrop({ m, shape, size, className }: { m: Media; shape?: Shape; size: number; className?: string }) {
  const known = !!m.w && !!m.h
  const crop = shape && known ? cropSquare(shape, m.w!, m.h!, 1.7) : undefined
  const zoom = crop ? Math.min(m.w!, m.h!) / crop.side : 1
  const src = useMediaSrc(m, size * zoom * Math.min(devicePixelRatio, 2) > 420 ? 1600 : 400, isPicture(m))
  // while the bigger one loads
  const small = useMediaSrc(m, 400, isPicture(m) && !src)
  const show = src ?? small
  return (
    <span className={cn('relative flex items-center justify-center overflow-hidden bg-foreground/5 text-muted-foreground', className)}>
      {show ? (
        crop ? (
          <img src={show} alt="" draggable={false} className="absolute max-w-none" style={{ width: `${(m.w! / crop.side) * 100}%`, left: `${(-crop.x / crop.side) * 100}%`, top: `${(-crop.y / crop.side) * 100}%` }} />
        ) : (
          <img src={show} alt="" draggable={false} className="size-full object-cover" />
        )
      ) : (
        !isPicture(m) && <FileIcon m={m} className="size-1/3" />
      )}
    </span>
  )
}
