import { tr } from '@/i18n'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { WAY_COLORS, type Item } from '@/model/journey'
import type { Shown } from '@/model/mediaMany'
import { stacks, type JourneySheet as Sheet } from '@/model/journeySheets'
import type { Media } from '@/model/media'
import type { XY } from '@/model/sheetFit'
import { EVENT_MARK } from '@/model/mark'
import { PlaceSign } from './PlaceSign'
import { foldsOf, knownOpened, lean, openedSize, openedSrc } from './openedMap'
import { printsEl } from './prints'

const pct = (n: number) => `${n * 100}%`

/** A paper map with the way and the photos of the event on it, each where it belongs (openedMap.ts draws the paper). */
export function JourneySheet({ sheet: { l, marks, way }, by, onPhotos, onStop }: { sheet: Sheet; by: string[]; onPhotos: (list: Shown[], el: HTMLElement) => void; onStop: (key: string) => void }) {
  // on a phone the big map stands above it: all of it is to be seen below
  const { compact } = useApp()
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [near, setNear] = useState(false)
  const [src, setSrc] = useState(() => knownOpened(l))
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const size = useMemo(() => openedSize(l), [l.key])
  const folds = foldsOf(size.w, size.h)

  useEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { root: el.closest('[data-page],[data-panel]'), rootMargin: '600px' })
    ro.observe(el)
    io.observe(el)
    return () => {
      ro.disconnect()
      io.disconnect()
    }
  }, [])
  useEffect(() => {
    if (!near) return
    let here = true
    void openedSrc(l).then((s) => here && setSrc(s))
    return () => {
      here = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [near, l.key])

  /** a spot of the map on the paper, which leans a little to and fro */
  const on = ([x, y]: XY): XY => {
    const [dx, dy] = lean([x, y], folds)
    return [x + dx / size.w, y + dy / size.h]
  }
  const w = width * size.map.width, h = w * (size.h / size.w)
  const side = Math.round(Math.min(68, Math.max(38, Math.min(w, h * 1.4) * 0.11)))
  const prints = useMemo(() => (w ? stacks(marks, w, h, side) : []), [marks, w, h, side])
  const pins = marks.flatMap(({ at, item }) => (item.k === 'photo' ? [] : [{ at, item }])).filter((p, i, all) => !all.slice(0, i).some((q) => Math.hypot((p.at[0] - q.at[0]) * w, (p.at[1] - q.at[1]) * h) < 24))

  return (
    <div ref={ref} data-sheet={l.m.id} className="journey-sheet relative mx-auto w-full" style={{ aspectRatio: size.W / size.H, maxWidth: `calc(${compact ? 58 : 82}dvh * ${size.W / size.H})` }}>
      {src ? (
        <button data-media={l.m.id} className="absolute inset-0 cursor-pointer" title={tr('journeySheet.open-map')} onClick={(e) => onPhotos([l.m], e.currentTarget)}>
          <img src={src} alt="" draggable={false} className="size-full" />
        </button>
      ) : (
        <span className="absolute bg-foreground/5" style={{ left: pct(size.map.left), top: pct(size.map.top), width: pct(size.map.width), height: pct(size.map.height) }} />
      )}
      {src && w > 0 && (
        <div className="journey-things pointer-events-none absolute" style={{ left: pct(size.map.left), top: pct(size.map.top), width: pct(size.map.width), height: pct(size.map.height) }}>
          <svg viewBox={`0 0 ${w} ${h}`} className="absolute inset-0 size-full overflow-hidden" fill="none" strokeLinecap="round" aria-hidden>
            {[0, 1].map((top) =>
              way.map((leg, i) => {
                const [a, b] = [on(leg.from), on(leg.to)], color = WAY_COLORS[Math.max(0, by.indexOf(leg.by)) % WAY_COLORS.length]
                return <path key={`${top}${i}`} d={`M${a[0] * w} ${a[1] * h}L${b[0] * w} ${b[1] * h}`} stroke={top ? color : '#fff'} strokeOpacity={top ? 1 : 0.8} strokeWidth={top ? 3 : 6} />
              }),
            )}
          </svg>
          {/* the number on a stack is not to be covered */}
          {[...prints].sort((a, b) => Math.min(2, a.list.length) - Math.min(2, b.list.length)).map((p) => (
            <Prints key={p.list[0].id} at={on(p.at)} list={p.list} side={side} onPhotos={onPhotos} />
          ))}
          {pins.map(({ at, item }) => (
            <Pin key={item.key} at={on(at)} item={item} names={w > 420} onClick={() => onStop(item.key)} />
          ))}
        </div>
      )}
    </div>
  )
}

const spotClass = 'absolute flex size-0 items-center justify-center'

function Prints({ at, list, side, onPhotos }: { at: XY; list: Media[]; side: number; onPhotos: (list: Shown[], el: HTMLElement) => void }) {
  const ref = useRef<HTMLDivElement>(null), on = useRef(onPhotos)
  useEffect(() => {
    on.current = onPhotos
  })
  const sig = `${side}|${list.length}|${list.slice(0, 3).map((m) => `${m.id}${m.preview}${m.props.edits?.turn ?? 0}`).join()}`
  useEffect(() => {
    ref.current?.replaceChildren(printsEl(list, list.length, (img) => on.current(list, img), side))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sig])
  return <div ref={ref} className={cn(spotClass, 'hover:z-10')} style={{ left: pct(at[0]), top: pct(at[1]) }} />
}

function Pin({ at, item, names, onClick }: { at: XY; item: Exclude<Item, { k: 'photo' }>; names: boolean; onClick: () => void }) {
  const name = item.k === 'event' ? item.e.title : item.name
  return (
    <div className={spotClass} style={{ left: pct(at[0]), top: pct(at[1]) }}>
      <button className="map-pin pointer-events-auto" title={name} onClick={onClick}>
        <PlaceSign mark={item.k === 'event' ? EVENT_MARK : ''} size={22} className="rounded-full bg-white p-[1.6px] shadow-[0_1px_4px_rgb(0_0_0/0.4)]" />
        {names && <span className="map-label is-on-paper">{name}</span>}
      </button>
    </div>
  )
}
