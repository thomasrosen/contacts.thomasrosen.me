import { useId, type CSSProperties } from 'react'
import { useApp } from '@/context'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { useAnySrc } from '@/hooks/useMedia'
import { readMark } from '@/model/mark'
import { mediaOf } from '@/model/mediaStore'
import { getThing } from '@/model/ops'
import { needlePath, POINT, shadeVars, signOf } from '@/model/sign'
import { cn } from '@/lib/utils'
import { symbolPath } from './symbols'

/** Below this many px there is no room for the point: only the round head. */
const SMALL = 28
const NEEDLE = needlePath(false, 100), TALL = 100 * (1 + POINT)

/**
 * A place where it does not stand on a map: the needle it has there once it is chosen (model/sign.ts), in its colour,
 * with its symbol or a photo of it. `id`: which one; `mark`: what it is shown with, where it has nothing of its own.
 */
export function PlaceSign({ id = '', mark = '', size = 36, className }: { id?: string; mark?: string; /** px, or a share of what is around it */ size?: number | string; className?: string }) {
  const { doc } = useApp()
  const t = id ? getThing(doc, id) : undefined, sign = t && signOf(doc, id, t)
  const portrait = usePhotoSrc(sign?.photo), photo = useAnySrc(sign?.media ? mediaOf(sign.media) : undefined, 400), src = portrait ?? photo
  const shown = sign?.mark || mark, { icon, emoji } = readMark(shown), path = icon && symbolPath(icon)
  const key = useId(), small = typeof size === 'number' && size < SMALL
  return (
    <span aria-hidden className={cn('place-sign flex shrink-0 items-center justify-center', className)} style={{ width: size, height: size, ...shadeVars(shown) } as CSSProperties}>
      <svg viewBox={small ? '-50 -50 100 100' : `${-TALL / 2} -50 ${TALL} ${TALL}`} className="size-full!">
        <defs>
          <linearGradient id={`${key}g`} gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="-50" y2="50">
            <stop stopColor="var(--top)" />
            <stop offset="1" stopColor="var(--bottom)" />
          </linearGradient>
          {src && (
            <clipPath id={`${key}c`}>
              <circle r="44" />
            </clipPath>
          )}
        </defs>
        {small ? <circle r="50" fill={`url(#${key}g)`} /> : <path d={NEEDLE} fill={`url(#${key}g)`} />}
        {src ? (
          <image href={src} x="-44" y="-44" width="88" height="88" preserveAspectRatio="xMidYMid slice" clipPath={`url(#${key}c)`} />
        ) : path ? (
          <svg x="-33" y="-33" width="66" height="66" viewBox="0 -960 960 960">
            <path d={path} fill="var(--ink)" />
          </svg>
        ) : emoji ? (
          <text textAnchor="middle" dominantBaseline="central" fontSize="52">
            {emoji}
          </text>
        ) : (
          <circle r="14" fill="var(--ink)" />
        )}
      </svg>
    </span>
  )
}
