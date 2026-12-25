import { FileText, Film, Music } from 'lucide-react'
import { useState } from 'react'
import { useFrameSrc, useMediaSrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { cropAlone, cropSquare, hasPicture, mediaKind, type Media, spotsOf, type Shape } from '@/model/media'

/** Stands for a file without a picture. */
export function FileIcon({ m, className }: { m: Media; className?: string }) {
  const kind = mediaKind(m), Icon = kind === 'video' ? Film : kind === 'audio' ? Music : FileText
  return <Icon className={className} strokeWidth={1.5} />
}

/** "MOV" */
export const fileType = (m: Media) => (/\.([a-z0-9]{1,5})$/i.exec(m.name)?.[1] ?? m.mime.split('/')[1] ?? '').toUpperCase().replace('JPEG', 'JPG')

/** A square cut out of a picture: around a spot with some air (`alone`: closer, without anybody next to it), else its middle. */
export function MediaCrop({ m, shape, alone = false, size, className }: { m: Media; shape?: Shape; alone?: boolean; size: number; className?: string }) {
  // some entries came without a size: the picture tells it
  const [own, setOwn] = useState<{ id: string; w: number; h: number }>()
  const { w, h } = m.w && m.h ? { w: m.w, h: m.h } : own?.id === m.id ? own : { w: 0, h: 0 }
  const crop = shape && w ? (alone ? cropAlone(shape, spotsOf(m), w, h) : cropSquare(shape, w, h)) : undefined
  const zoom = crop ? Math.min(w, h) / crop.side : 1
  // in a video: the picture it was found on
  const at = shape?.at, frame = useFrameSrc(m, at)
  const src = useMediaSrc(m, size * zoom * Math.min(devicePixelRatio, 2) > 420 ? 1600 : 400, hasPicture(m) && at === undefined)
  // while the bigger one loads
  const small = useMediaSrc(m, 400, hasPicture(m) && at === undefined && !src)
  const show = at === undefined ? (src ?? small) : frame
  return (
    <span className={cn('relative flex items-center justify-center overflow-hidden bg-foreground/5 text-muted-foreground', className)}>
      {show ? (
        crop ? (
          <img src={show} alt="" draggable={false} className="absolute max-w-none" style={{ width: `${(w / crop.side) * 100}%`, left: `${(-crop.x / crop.side) * 100}%`, top: `${(-crop.y / crop.side) * 100}%` }} />
        ) : (
          <img src={show} alt="" draggable={false} className="size-full object-cover" onLoad={shape && !w ? (e) => setOwn({ id: m.id, w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight }) : undefined} />
        )
      ) : (
        (!hasPicture(m) || (mediaKind(m) === 'video' && at === undefined)) && <FileIcon m={m} className="size-1/3" />
      )}
    </span>
  )
}
