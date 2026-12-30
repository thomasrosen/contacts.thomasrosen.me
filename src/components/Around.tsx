import { tr } from '@/i18n'
import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { CalendarDays, Ellipsis, Lightbulb } from '@/components/icons'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { aroundOf, fitsIn, isBig, roomOf, spotsAround, type AroundItem, type Blank, type Room, type Spot } from '@/model/around'
import { docTitle } from '@/model/documents'
import { spotOn } from '@/model/faceOf'
import { lifeMark, lifeText } from '@/model/life'
import { useMediaVersion } from '@/model/mediaStore'
import { displayName, getThing, kindOf } from '@/model/ops'
import { placeMark } from '@/model/places'
import { KIND } from '@/model/schema'
import { selectionOf } from '@/state/ui'
import { DocThumb } from './doc/DocThumb'
import { openDocument } from './doc/Documents'
import { lifeTarget } from './lifeTarget'
import { MediaCrop } from './photo/MediaView'
import { usePhotoList, useThingPhotos } from './photo/PhotoStrip'
import { MarkTile } from './PlaceParts'
import { ThingAvatar } from './ThingAvatar'

/** Whose page it is and which picture is in its middle. */
export type AroundOf = { id: string; /** only in this identity */ as?: string; /** the picture in the middle, it does not stand around itself */ shown?: string; /** the picture has corners (an organisation, a thing) */ square?: boolean }

/** A phone and the panel: everything a little smaller, fewer of them, and only beside and above the picture. */
const TIGHT = 560, TIGHT_MOST = 12
/** The room around a picture of this width: a page with room also has some next to the name. */
const roomFor = (tight: boolean, face: number, square: boolean): Room => ({ face, square, ...(tight ? { ring: 12, gap: 11, above: 88, below: 0, text: 240, half: 182, loose: 12 } : { ring: 18, gap: 14, above: 96, below: 76, text: 240, half: 640, loose: 28 }) })
const sizeOf = (tight: boolean, x: AroundItem) => (isBig(x) ? (tight ? 50 : 68) : tight ? 36 : 46)

type Placed = { item: AroundItem; spot: Spot }
/**
 * What has room around the picture of a page that is `width` wide (`layer`, to lie under the picture), and how much
 * it needs above the picture and below its lower edge. `top`: where the picture begins when nothing is above it.
 */
export function useAround(of: AroundOf | undefined, { wide, face, width, top }: { wide: boolean; face: number; width: number; top: number }): { layer: ReactNode; above: number; below: number } {
  const { doc, user } = useApp()
  const version = useDocVersion(doc, { throttleMs: 150, enabled: !!of }), media = useMediaVersion()
  const { id, as, shown, square = false } = of ?? { id: '' }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const items = useMemo(() => (id ? aroundOf(doc, id, { as, shown, me: user }) : []), [doc, id, as, shown, user, version, media])
  const tight = !wide || width < TIGHT, sizes = items.slice(0, tight ? TIGHT_MOST : undefined).map((x) => sizeOf(tight, x)), key = sizes.join()
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const spots = useMemo(() => spotsAround(id, sizes, roomFor(tight, face, square)), [id, key, tight, face, square])
  const placed = items.flatMap((item, i) => (spots[i] && width && fitsIn(spots[i], width) ? [{ item, spot: spots[i] }] : []))
  // grey shapes alone say nothing
  if (!of || !placed.some((p) => p.item.kind !== 'blank')) return { layer: null, above: 0, below: 0 }
  const room = roomOf(placed.map((p) => p.spot), face)
  return { layer: <Around of={of} placed={placed} top={top + room.above + face / 2} />, ...room }
}

const tile = 'pointer-events-auto absolute flex -translate-1/2 rotate-(--turn) items-center justify-center'
const lively = 'transition duration-200 ease-out hover:z-10 hover:scale-112 hover:rotate-0 active:scale-95'
const card = 'bg-background shadow-sm ring-1 ring-black/5 dark:ring-white/10'
const BLANK: Record<Blank, string> = { photo: 'size-full rounded-xl', person: 'size-full rounded-full', org: 'size-full rounded-[22%]', file: 'h-full w-[76%] rounded-md' }

/** Everything around the picture, each at its place from the middle of the picture (`top`: where that is). */
function Around({ of, placed, top }: { of: AroundOf; placed: Placed[]; top: number }) {
  const { doc, select } = useApp()
  const open = useThingPhotos(of.id), { list, n } = usePhotoList(of.id, of.as)
  const more = n - placed.filter((p) => p.item.kind === 'photo').length - (of.shown ? 1 : 0)
  const at = (s: Spot, round = false): CSSProperties => ({ left: `calc(50% + ${s.x}px)`, top: top + s.y, width: s.size, height: s.size, '--turn': `${round ? 0 : s.turn}deg` }) as CSSProperties
  const button = (key: string, s: Spot, title: string, onClick: (el: HTMLElement) => void, children: ReactNode, { round = false, media }: { round?: boolean; media?: string } = {}) => (
    <button key={key} type="button" data-media={media} className={cn(tile, lively)} style={at(s, round)} title={title} aria-label={title} onClick={(e) => onClick(e.currentTarget)}>
      {children}
    </button>
  )
  return (
    <div className="pointer-events-none absolute inset-0">
      {placed.map(({ item: x, spot: s }, i) => {
        if (x.kind === 'blank') return <span key={`blank-${i}`} aria-hidden className={cn(tile)} style={at(s, x.shape === 'person')}><span className={cn('bg-foreground/6', BLANK[x.shape])} /></span>
        if (x.kind === 'photo') return button(x.m.id, s, x.m.props.title || tr('common.photo-open'), (el) => open(x.m.id, el, of.as, list), <MediaCrop m={x.m} shape={spotOn(doc, x.m, of.id)} size={s.size} className={cn('size-full rounded-xl', card)} />, { media: x.m.id })
        if (x.kind === 'photos')
          return button('photos', s, tr('common.all-photos', { n }), () => open(undefined, undefined, of.as), (
            <span className="flex size-full items-center justify-center rounded-full bg-black/5 text-xs font-medium text-muted-foreground tabular-nums transition-colors hover:bg-black/10 dark:bg-white/10 dark:hover:bg-white/15">
              {more > 0 && more < 1000 ? `+${more}` : <Ellipsis className="size-5" />}
            </span>
          ), { round: true })
        if (x.kind === 'file') return button(x.m.id, s, docTitle(x.m), () => openDocument(x.m), <DocThumb m={x.m} className={cn('h-full w-[76%] rounded-md', card)} />)
        if (x.kind === 'spot') {
          const to = lifeTarget(doc, x.e, of.id), name = lifeText(doc, x.e).title
          return button(x.e.id, s, name, () => to && select(to), <MarkTile mark={lifeMark(doc, x.e)} size={s.size} className={card} />, { round: true })
        }
        const t = getThing(doc, x.id), kind = kindOf(t), avatar = kind === KIND.person || kind === KIND.org
        const Icon = kind === KIND.event ? CalendarDays : Lightbulb
        return button(x.id, s, displayName(t), () => select(selectionOf(kind, x.id)), avatar ? (
          <ThingAvatar thing={t} size={s.size} mark={false} className="shadow-sm" />
        ) : kind === KIND.place ? (
          <MarkTile mark={placeMark(t)} size={s.size} className={card} />
        ) : (
          <span className={cn('flex size-full items-center justify-center rounded-full text-muted-foreground', card)}><Icon className="size-1/2" /></span>
        ), { round: kind !== KIND.org })
      })}
    </div>
  )
}
