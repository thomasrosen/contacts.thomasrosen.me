import { Fragment, useState, type CSSProperties } from 'react'
import { useAnySrc } from '@/hooks/useMedia'
import { cn } from '@/lib/utils'
import { guideOf } from '@/model/documents'
import type { Guide } from '@/model/guide'
import { docKind, isCode, isNote, isPacked, type Media } from '@/model/media'
import { INKS, inksIn, languageOf, type Ink } from '@/model/codeInks'
import { beginning } from '@/model/longText'
import { textNow } from '@/model/mediaText'
import { readable } from '@/model/markdown'
import { WAVE_BARS } from '@/model/wave'
import { Lightbulb } from '@/components/icons'
import { MONTHS_TINY } from '@/i18n/when'
import { splitWhen, weekday, type Dated } from '@/model/events'
import type { TaskInfo } from '@/model/tasks'
import { TaskCircle } from '../tasks/parts'
import type { Fact } from '@/model/facts'
import { parseDateParts } from '@/model/period'
import type { PlaceInfo } from '@/model/places'
import type { YThing } from '@/model/schema'
import { PlaceSign } from '../PlaceSign'
import { fileType } from '../photo/MediaView'
import { PostIt, sheetCut } from '../PostIt'
import { ThingAvatar } from '../ThingAvatar'
import { coverOf, GUIDE_ICONS } from './DocThumb'

/*
 * How a file looks among all the others: each kind as the thing it is, in a square. `cqw` is a
 * hundredth of that square's width. The drawings share the shades in `TileDefs`.
 * The grid shows everything else in the same squares (at the end of this file): people and organisations
 * with their picture, a place as a spot, an event as a leaf of a calendar, a fact as what somebody said, a thing as an idea.
 */

/** As large as fits into the square. */
const fitted = (ratio: number): CSSProperties => ({ aspectRatio: ratio, ...(ratio >= 1 ? { width: '100%' } : { height: '100%' }) })

/** The preview and its shape; some entries came without a size, then the picture tells it. */
function usePicture(m: Media, otherwise: number) {
  const src = useAnySrc(m, 400)
  const [own, setOwn] = useState<{ id: string; ratio: number }>()
  const img = src && <img src={src} alt="" draggable={false} className="size-full object-cover" onLoad={({ currentTarget: i }) => /* the smallest one is too coarse to tell */ Math.max(i.naturalWidth, i.naturalHeight) > 64 && setOwn({ id: m.id, ratio: i.naturalWidth / i.naturalHeight })} />
  return { img, ratio: own?.id === m.id ? own.ratio : m.w && m.h ? m.w / m.h : otherwise }
}

/** The same shadow under every tile, falling a little downwards; twice, for boxes and for drawings (there half the blur says the same). */
const boxShadow = 'shadow-[0_1.5px_6px_rgb(0_0_0/0.2)]', drawnShadow = '[filter:drop-shadow(0_1.5px_3px_rgb(0_0_0/0.2))]'

/** The same edge and rounding for every tile: one pixel inside, light in the dark and dark in the light. */
const edge = 'after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-black/10 after:ring-inset dark:after:ring-white/25'
const print = cn('relative block overflow-hidden rounded-[3.6cqw]', boxShadow, edge)
/** White paper on a light page: a line inside would blur into the shadow, so it ends hard and the hairline is around it. */
const paper = cn(print, 'bg-white shadow-[0_0_0_0.5px_rgb(0_0_0/0.12),0_1.5px_6px_rgb(0_0_0/0.2)] after:ring-transparent')

/** That edge along the outline of a drawing; the half that lies outside is cut off. */
const Edge = ({ d, clip, className = 'stroke-black/10 dark:stroke-white/25' }: { d: string; clip: string; className?: string }) => <path d={d} clipPath={`url(#${clip})`} fill="none" strokeWidth="2" vectorEffect="non-scaling-stroke" className={className} />

/** Says that it can be played; the tap opens it. Frosted glass: what is behind it shines through, an even grey, bright at its rim above and below, dark at the sides (measured on the buttons of macOS). */
const PlaySign = () => (
  <span className="absolute inset-0 m-auto flex size-[28cqw] items-center justify-center rounded-full bg-[rgb(140_140_140/0.4)] shadow-[0_0_4px_rgb(0_0_0/0.12)] backdrop-blur-[2.8cqw]">
    {/* the middle of its weight lies in the middle of the circle, so all three corners are as far from the rim */}
    <svg aria-hidden viewBox="-14 -14 28 28" className="size-full">
      <circle r="14" fill="url(#tile-glass)" />
      <circle r="13.7" fill="none" stroke="url(#tile-glass-rim)" strokeWidth="0.6" />
      <path d="M5.8 0L-2.9 5.02V-5.02Z" fill="#fff" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
    </svg>
  </span>
)

function Picture({ m, film }: { m: Media; film: boolean }) {
  const { img, ratio } = usePicture(m, 1)
  return (
    <span data-media={m.id} className={cn(print, 'bg-neutral-200 dark:bg-neutral-800')} style={fitted(ratio)}>
      {img}
      {film && <PlaySign />}
    </span>
  )
}

/** Once on the page, for all tiles. */
export const TileDefs = () => (
  <svg aria-hidden className="absolute size-0">
    <defs>
      {/* the back of the paper: in the shade at the crease, bright where it stands up */}
      <linearGradient id="tile-flap" x1="0.52" y1="0.48" x2="0.1" y2="0.9">
        <stop offset="0" stopColor="#dedede" />
        <stop offset="0.35" stopColor="#f1f1f1" />
        <stop offset="0.75" stopColor="#fff" />
      </linearGradient>
      <linearGradient id="tile-paper" x1="1" y1="0" x2="0.35" y2="0.75">
        <stop offset="0.1" stopColor="#e6e6e6" />
        <stop offset="0.55" stopColor="#f8f8f8" />
        <stop offset="1" stopColor="#fff" />
      </linearGradient>
      <filter id="tile-soft" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="3.5" />
      </filter>
      <clipPath id="tile-sheet">
        <path d={SHEET} />
      </clipPath>
      <linearGradient id="tile-glass-rim" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity="0.44" />
        <stop offset="0.14" stopColor="#fff" stopOpacity="0.24" />
        <stop offset="0.27" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.27" stopColor="#000" stopOpacity="0" />
        <stop offset="0.42" stopColor="#000" stopOpacity="0.17" />
        <stop offset="0.58" stopColor="#000" stopOpacity="0.17" />
        <stop offset="0.73" stopColor="#000" stopOpacity="0" />
        <stop offset="0.73" stopColor="#fff" stopOpacity="0" />
        <stop offset="0.86" stopColor="#fff" stopOpacity="0.24" />
        <stop offset="1" stopColor="#fff" stopOpacity="0.44" />
      </linearGradient>
      {/* the dark of the sides reaches a little into the glass */}
      <linearGradient id="tile-glass">
        <stop offset="0" stopColor="#000" stopOpacity="0.13" />
        <stop offset="0.13" stopColor="#000" stopOpacity="0" />
        <stop offset="0.87" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity="0.13" />
      </linearGradient>
      <linearGradient id="tile-strip" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3f3f42" />
        <stop offset="1" stopColor="#29292b" />
      </linearGradient>
      <clipPath id="tile-strip-cut">
        <path d={STRIP} />
      </clipPath>
      <clipPath id="tile-box">
        <path d={BOX} />
      </clipPath>
      <linearGradient id="tile-box-front" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d8ad7b" />
        <stop offset="1" stopColor="#c2935f" />
      </linearGradient>
      <linearGradient id="tile-box-top" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#d9b382" />
        <stop offset="1" stopColor="#eccda0" />
      </linearGradient>
      <linearGradient id="tile-box-tape" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0" stopColor="#f3dfbd" />
        <stop offset="0.35" stopColor="#fbefd8" />
        <stop offset="1" stopColor="#ecd4ab" />
      </linearGradient>
      {/* the waves inside the cardboard press through a little */}
      <pattern id="tile-box-waves" width="2.4" height="10" patternUnits="userSpaceOnUse">
        <rect width="1.2" height="10" fill="#7a4f22" opacity="0.055" />
      </pattern>
    </defs>
  </svg>
)

/** The corner that is folded over, in a box of 100 × 100 whose diagonal is the crease; both ends run out in a small curve. */
const FLAP = 'M0 0C6 5 9 11 9 21V77Q9 91 23 91H79C89 91 95 94 100 100Z'
const Flap = () => (
  <>
    <path d={FLAP} transform="translate(-3 4)" fill="#000" opacity="0.34" filter="url(#tile-soft)" />
    <path d={FLAP} fill="url(#tile-flap)" />
  </>
)

/** The first page as it is; the corner lies on it, and what is under the corner is in the shade. */
function Pdf({ m }: { m: Media }) {
  const { img, ratio } = usePicture(m, 210 / 297)
  return (
    <span className={paper} style={fitted(ratio)}>
      {img || <Label>PDF</Label>}
      <svg aria-hidden viewBox="0 0 100 100" className="absolute top-0 right-0 size-[23cqw] overflow-visible">
        <path d="M0 0H100V100Z" fill="#000" opacity="0.07" />
        <Flap />
      </svg>
    </span>
  )
}
const Label = ({ children }: { children: string }) => <span className="absolute inset-x-0 bottom-[8cqw] text-center text-[13cqw] leading-none font-light text-neutral-400">{children}</span>

/** A square sheet without its upper right corner. */
const SHEET = 'M3.6 0H70C72 0 73.6 0.7 75 2.1L97.9 25C99.3 26.4 100 28 100 30V96.4A3.6 3.6 0 0 1 96.4 100H3.6A3.6 3.6 0 0 1 0 96.4V3.6A3.6 3.6 0 0 1 3.6 0Z'
const PAPER_INKS = Object.fromEntries(Object.entries({ ...INKS, comment: 'text-neutral-500', sign: 'text-neutral-400', error: 'text-red-600' }).map(([ink, look]) => [ink, look.split(' ').filter((c) => !c.startsWith('dark:')).join(' ')])) as Record<Ink, string>
/** The words in it, as they stand on a small sheet. */
function wordsIn(m: Media) {
  const text = beginning(textNow(m.id)?.parts ?? [], 5000)
  return (isCode(m) ? text : readable(text)).slice(0, 900).trim()
}
/** A note: the yellow sheet it is everywhere, square and with the corner of a document. */
const Note = ({ m }: { m: Media }) => (
  <PostIt corner="30cqw" round="3.6cqw" className="block size-full">
    <span className="absolute inset-0 overflow-hidden" style={sheetCut('30cqw', '3.6cqw')}>
      <span className="absolute inset-0 overflow-hidden p-[9cqw] text-[6.4cqw] leading-[1.4] break-words whitespace-pre-wrap [mask-image:linear-gradient(black_78%,transparent_94%)]">{wordsIn(m)}</span>
    </span>
  </PostIt>
)
/** Paper is white in the dark too: always the colours for light. */
function Colored({ m, text }: { m: Media; text: string }) {
  let at = 0
  return (
    <>
      {inksIn(text, languageOf(m, text)).map((p) => {
        const before = text.slice(at, p.from)
        at = p.to
        return (
          <Fragment key={p.from}>
            {before}
            <span className={PAPER_INKS[p.ink]}>{text.slice(p.from, p.to)}</span>
          </Fragment>
        )
      })}
      {text.slice(at)}
    </>
  )
}
function Sheet({ m, name }: { m: Media; /** what stands on it when nothing could be read */ name?: string }) {
  const text = wordsIn(m)
  return (
    <span className="relative block size-full text-neutral-700">
      <svg aria-hidden viewBox="0 0 100 100" className={cn('absolute inset-0 size-full overflow-visible', drawnShadow)}>
        <path d={SHEET} fill="none" stroke="#000" strokeOpacity="0.12" strokeWidth="1" vectorEffect="non-scaling-stroke" />
        <path d={SHEET} fill="url(#tile-paper)" />
        <g clipPath="url(#tile-sheet)">
          <g transform="translate(72.5 0) scale(0.275)">
            <Flap />
          </g>
        </g>
      </svg>
      {text ? <span className={cn('absolute inset-0 overflow-hidden p-[9cqw] pr-[29cqw] text-[5.2cqw] leading-[1.5] break-words whitespace-pre-wrap', isCode(m) && 'font-mono text-[4.6cqw]')}>{isCode(m) ? <Colored m={m} text={text} /> : text}</span> : name && <Label>{name}</Label>}
    </span>
  )
}

/** The upper left corner of a table; it goes on to the right and below. */
function Table({ m }: { m: Media }) {
  const { table } = m.props
  const rows = table ? [table.columns.map((c) => c.name), ...table.sample] : []
  return (
    <span className={cn(paper, 'size-full dark:bg-neutral-800')}>
      <span className="absolute top-0 left-0 grid w-[122cqw] grid-cols-[11cqw_repeat(3,37cqw)] text-[5.3cqw] leading-none">
        {Array.from({ length: 6 }, (_, i) => [
          <span key={`${i}`} className="flex h-[18cqw] items-center justify-center border-r border-b bg-muted text-[5cqw] dark:bg-neutral-700 text-muted-foreground tabular-nums">{i || ''}</span>,
          ...Array.from({ length: 3 }, (_, j) => (
            <span key={`${i} ${j}`} className={cn('flex h-[18cqw] min-w-0 items-center border-r border-b px-[2.6cqw]', !i && 'bg-muted font-semibold dark:bg-neutral-700')}>
              <span className="truncate leading-[1.4]">{rows[i]?.[j]}</span>
            </span>
          )),
        ])}
      </span>
    </span>
  )
}

/** A piece of a tape, 100 × 56: rounded where it begins, torn off where it goes on. */
const STRIP = `M3.6 0H97${Array.from({ length: 7 }, (_, i) => `L${i % 2 ? 97 : 100} ${(i + 1) * 7}`).join('')}L97 56H3.6A3.6 3.6 0 0 1 0 52.4V3.6A3.6 3.6 0 0 1 3.6 0Z`
const BARS = 19
/** How loud it is from its start to its end; flat until a device listened to it. The last bar is torn off with the tape. */
function Audio({ m }: { m: Media }) {
  const { wave = [] } = m.props, at = (i: number) => Math.round((i * WAVE_BARS) / BARS), bars = Array.from({ length: BARS }, (_, i) => Math.max(0, ...wave.slice(at(i), at(i + 1))))
  return (
    <span className="relative block w-full">
      <svg aria-hidden viewBox="0 0 100 56" className={cn('block w-full overflow-visible', drawnShadow)}>
        <path d={STRIP} fill="url(#tile-strip)" />
        <g clipPath="url(#tile-strip-cut)">
          {bars.map((v, i) => {
            // the playhead stands between two of them
            const h = Math.max(3.2, v * 0.4)
            return <rect key={i} x={6.2 + i * 5} y={28 - h / 2} width="3.2" height={h} rx="1.6" fill="#ff453a" />
          })}
          {/* the playhead */}
          <rect x="49.8" width="0.8" height="56" fill="#fff" />
        </g>
        <Edge d={STRIP} clip="tile-strip-cut" className="stroke-white/16" />
      </svg>
      <PlaySign />
    </span>
  )
}

const BOX = 'M19.5 14H80.5Q82 14 82.8 15.4L94 35V88.4A3.6 3.6 0 0 1 90.4 92H9.6A3.6 3.6 0 0 1 6 88.4V35L17.2 15.4Q18 14 19.5 14Z'
/** Something packed: a box of cardboard, taped shut. */
function Box({ name }: { name: string }) {
  return (
    <svg aria-hidden viewBox="0 0 100 100" className={cn('size-full overflow-visible', drawnShadow)}>
      <path d="M19.5 14H80.5Q82 14 82.8 15.4L94 35H6L17.2 15.4Q18 14 19.5 14Z" fill="url(#tile-box-top)" />
      {/* the two halves of the lid meet under the tape */}
      <path d="M44.8 14H55.2L57 35H43Z" fill="url(#tile-box-tape)" />
      <path d="M50 14V35" stroke="#a97b48" strokeOpacity="0.35" strokeWidth="0.6" />
      <path d="M6 35H94V88.4A3.6 3.6 0 0 1 90.4 92H9.6A3.6 3.6 0 0 1 6 88.4Z" fill="url(#tile-box-front)" />
      <path d="M6 35H94V88.4A3.6 3.6 0 0 1 90.4 92H9.6A3.6 3.6 0 0 1 6 88.4Z" fill="url(#tile-box-waves)" />
      {/* light on the edge, and the shade right below it */}
      <path d="M6 35.4H94" stroke="#f6dfba" strokeWidth="0.9" />
      <path d="M6 36.4H94" stroke="#8a5c2c" strokeOpacity="0.18" strokeWidth="1.2" />
      <path d="M43 35H57V52L55.25 50.4 53.5 52 51.75 50.4 50 52 48.25 50.4 46.5 52 44.75 50.4 43 52Z" fill="#6b431a" opacity="0.18" transform="translate(0 0.8)" />
      <path d="M43 35H57V52L55.25 50.4 53.5 52 51.75 50.4 50 52 48.25 50.4 46.5 52 44.75 50.4 43 52Z" fill="url(#tile-box-tape)" />
      <text x="50" y="80" textAnchor="middle" fontSize="15" fontWeight="500" letterSpacing="0.5" fill="#7d5226" fillOpacity="0.8">
        {name}
      </text>
      <Edge d={BOX} clip="tile-box" />
    </svg>
  )
}

/** A recipe or instructions: the finished dish, or a sheet of its paper with the sign for what it is. */
function GuideTile({ guide }: { guide: Guide }) {
  const cover = coverOf(guide), src = useAnySrc(cover, 400), Icon = GUIDE_ICONS[guide.kind]
  return (
    <span className={cn(print, 'size-full bg-(--guide-paper)')}>
      {src ? (
        <>
          <img src={src} alt="" draggable={false} className="size-full object-cover" />
          <span className="absolute bottom-[5cqw] left-[5cqw] flex size-[22cqw] items-center justify-center rounded-full bg-(--guide-paper) shadow-[0_1px_4px_rgb(0_0_0/0.3)]">
            <Icon filled className="size-[13cqw]" />
          </span>
        </>
      ) : (
        <Icon filled className="absolute inset-0 m-auto size-[46cqw] opacity-80" />
      )}
    </span>
  )
}

/** A tile as wide as its column. */
export function FileTile({ m }: { m: Media }) {
  const kind = docKind(m), name = fileType(m).slice(0, 5), guide = guideOf(m)
  return (
    <span className="@container flex aspect-square w-full items-center justify-center">
      {guide ? <GuideTile guide={guide} /> : isNote(m) ? <Note m={m} /> : kind === 'image' || kind === 'video' ? <Picture m={m} film={kind === 'video'} /> : kind === 'pdf' ? <Pdf m={m} /> : kind === 'table' ? <Table m={m} /> : kind === 'audio' ? <Audio m={m} /> : isPacked(m) ? <Box name={name} /> : <Sheet m={m} name={kind === 'text' && !isCode(m) ? undefined : name} />}
    </span>
  )
}

// ---------------------------------------------------------------- what is no file

const square = '@container flex aspect-square w-full items-center justify-center'

/** A person or organisation: their picture as everywhere, only large. `side`: the width of the column in px. */
export const PersonTile = ({ thing, side }: { thing: YThing; side: number }) => (
  <span className={square}>
    <ThingAvatar thing={thing} size={Math.round(side * 0.8)} className={boxShadow} />
  </span>
)

/** A place: its needle, as on the map. */
export const PlaceTile = ({ place }: { place: PlaceInfo }) => (
  <span className={square}>
    <PlaceSign id={place.id} size="88%" className={drawnShadow} />
  </span>
)

/** An event: the leaf of a calendar with its day; what is not known is left out. */
export function EventTile({ event }: { event: Dated }) {
  const p = parseDateParts(splitWhen(event.start || event.end).date)
  return (
    <span className={square}>
      <span className={cn(paper, 'flex size-[78%] flex-col rounded-[14%] text-neutral-900')}>
        <span className="flex h-[25%] shrink-0 items-center justify-center bg-red-500 text-[8.6cqw] leading-none font-semibold tracking-wide text-white uppercase">{[p.m ? MONTHS_TINY[p.m - 1].replace('.', '') : '', p.y].filter(Boolean).join(' ')}</span>
        <span className="flex min-h-0 flex-1 flex-col items-center justify-center gap-[2cqw] leading-none">
          <span className="text-[30cqw] font-semibold tabular-nums">{p.d ?? (p.m || p.y ? '' : '?')}</span>
          {weekday(p) && <span className="text-[8cqw] text-neutral-500">{weekday(p).replace('.', '')}</span>}
        </span>
      </span>
    </span>
  )
}

/** A fact: what somebody said, in a bubble. */
export const FactTile = ({ fact }: { fact: Fact }) => (
  <span className={square}>
    <span className="relative block size-[86%]">
      <span aria-hidden className={cn('absolute bottom-[6.5%] left-[13%] size-[13cqw] rotate-45 rounded-[2.4cqw] bg-white', boxShadow)} />
      <span className={cn(paper, 'absolute inset-x-0 top-0 bottom-[12%] rounded-[13%] after:hidden')}>
        <span className="absolute inset-0 overflow-hidden p-[8cqw] text-[8.4cqw] leading-[1.35] break-words text-neutral-800 [mask-image:linear-gradient(black_76%,transparent_94%)]">{fact.text}</span>
      </span>
      {/* the bubble covers the upper half of its tip */}
      <span aria-hidden className="absolute bottom-[12%] left-[10%] h-[8cqw] w-[20cqw] bg-white" />
    </span>
  </span>
)

/** A task: its circle and title on a slip of paper. */
export const TaskTile = ({ task }: { task: TaskInfo }) => (
  <span className={square}>
    <span className={cn(paper, 'flex size-[78%] flex-col gap-[4cqw] rounded-[14%] p-[8cqw]')}>
      <TaskCircle done={!!task.done} className="size-[17cqw]" />
      <span className={cn('line-clamp-3 text-[8.4cqw] leading-[1.3] break-words text-neutral-800', task.done && 'text-neutral-400')}>{task.title}</span>
    </span>
  </span>
)

/** A thing or subject that facts and photos name. */
export const TopicTile = () => (
  <span className={square}>
    <span className={cn(print, 'flex size-[78%] items-center justify-center rounded-[22%] bg-[#fdecc0] text-amber-600')}>
      <Lightbulb className="size-[40cqw]" />
    </span>
  </span>
)
