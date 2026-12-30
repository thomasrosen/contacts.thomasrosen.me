import { createContext, useContext, type CSSProperties } from 'react'
import type { YThing } from '@/model/schema'
import { currentPhoto, initials, kindOf, thingIdOf } from '@/model/ops'
import { markOf, readMark } from '@/model/mark'
import { shadeVars, signMark } from '@/model/sign'
import { useUi } from '@/state/ui'
import { usePhotoSrc } from '@/hooks/usePhoto'
import { cn } from '@/lib/utils'
import { Mark } from './Mark'

/** Whether pictures of chosen people get a ring; off where the chosen people themselves are listed. */
export const MarkPicked = createContext(true)
/** The ring around whoever is chosen (Auswahl), everywhere the same. An outline follows the shape and moves nothing. */
export const pickedRing = 'outline-2 outline-offset-2 outline-blue-600'
export const usePicked = (id: string | undefined) => useUi((u) => !!id && u.picked.includes(id))

/**
 * People: round photo or initials (Apple Contacts style).
 * Organisations: slightly rounded square; a logo is shown whole ("contain") without background,
 * without one the symbol of what it is ("Cafés") on its colour, the same as on the map (model/sign.ts).
 */
export function ThingAvatar({ thing, size = 32, className, mark = true }: { thing: YThing | undefined; size?: number; className?: string; /** false: the place around it shows who is chosen */ mark?: boolean }) {
  const src = usePhotoSrc(currentPhoto(thing))
  const org = kindOf(thing) === 'org'
  const sign = !src && org && thing?.doc ? signMark(thing.doc, thing) : '', { icon, emoji } = readMark(sign), shown = emoji || markOf(icon, '')
  const marked = useContext(MarkPicked) && mark
  const picked = usePicked(thingIdOf(thing)) && marked
  return (
    <span
      // right click or long press: its menu (PersonMenus)
      data-person-menu={mark ? thingIdOf(thing) : undefined}
      className={cn(
        // align-top: with a photo inside, a button or frame around it would else grow by the room below the line
        'inline-flex shrink-0 items-center justify-center overflow-hidden font-semibold text-white select-none align-top',
        org ? 'rounded-[22%]' : 'rounded-full',
        !src && (sign ? 'place-sign bg-linear-to-b from-(--top) to-(--bottom) text-(--ink)' : org ? 'bg-linear-to-b from-slate-400 to-slate-600' : 'bg-linear-to-b from-zinc-300 to-zinc-500'),
        src && org && 'bg-transparent',
        className,
        picked && cn(pickedRing, size < 30 && 'outline-offset-1'),
      )}
      style={{ width: size, height: size, fontSize: size * (shown ? 0.55 : 0.38), ...(sign && shadeVars(sign)) } as CSSProperties}
    >
      {src ? <img src={src} alt="" className={cn('size-full', org ? 'object-contain' : 'object-cover')} draggable={false} /> : shown ? <Mark mark={shown} /> : initials(thing)}
    </span>
  )
}
