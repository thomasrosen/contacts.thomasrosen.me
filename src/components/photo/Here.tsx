import { tr } from '@/i18n'
import { Loader, LocateFixed } from '@/components/icons'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { cn } from '@/lib/utils'
import { metresText } from '@/model/area'
import type { LngLat } from '@/model/geoData'
import type { Media } from '@/model/media'
import { distance } from '@/model/placeFind'
import { edge, fromWorld, metresAt, onSheet, toWorld, type Fit, type XY } from '@/model/sheetFit'
import { fitOfMedia } from '@/model/sheetLaid'
import { floatSurface } from '../MainViewSwitch'
import { follow, mayFollow, useWhere } from '../whereAmI'

/*
 * One's own place on the picture of a map, as on the big map: walking with a photo of the board
 * at the car park. Works without a net, it only needs the picture and the location.
 */

/** Where that is in the picture, in percent; and how far from the map it is, when it is not on it. */
function spotOn(fit: Fit, at: LngLat): { spot: XY; away: number } {
  const spot = fit.from(toWorld(at))
  if (onSheet(fit.area, spot)) return { spot, away: 0 }
  return { spot, away: Math.min(...edge(fit.area, 4).map((p) => distance(fromWorld(fit.to(p)), at))) }
}

/** For the open photo: follows the device when that is allowed already, else once `locate` is asked. */
export function useHere(m: Media, centre: (spot: XY) => void) {
  const fit = fitOfMedia(m), { state, at } = useWhere()
  const stop = useRef<(() => void) | null>(null), wants = useRef(false)
  const start = useCallback(() => void (stop.current ??= follow()), [])
  const on = !!fit
  useEffect(() => {
    if (!on) return
    let alive = true
    void mayFollow().then((may) => may && alive && start())
    return () => {
      alive = false
      wants.current = false
      stop.current?.()
      stop.current = null
    }
  }, [on, m.id, start])
  const here = useMemo(() => (fit && at ? spotOn(fit, at) : null), [fit, at])
  useEffect(() => {
    if (!here || !wants.current) return
    wants.current = false
    if (!here.away) centre(here.spot)
  })
  const locate = () => {
    if (here && !here.away) return centre(here.spot)
    wants.current = true
    start()
  }
  return { fit, state, away: here?.away ?? 0, locate }
}

const rough = (m: number) => (m < 1000 ? Math.max(10, Math.round(m / 10) * 10) : m < 20_000 ? Math.round(m / 100) * 100 : Math.round(m / 1000) * 1000)
/** Everything about one's own place in one: how far the map is, or a tap brings the place to the middle (or asks for it first). */
export function HerePill({ state, away, locate, className }: ReturnType<typeof useHere> & { className?: string }) {
  const denied = state === 'denied'
  return (
    <button className={cn('flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium whitespace-nowrap tabular-nums', floatSurface, className)} title={denied ? tr('here.allow') : undefined} onClick={locate}>
      {state === 'asking' ? <Loader className="size-4 animate-spin" /> : <LocateFixed className={cn('size-4', denied ? 'text-muted-foreground' : 'text-[#0a84ff]')} />}
      {denied ? tr('common.location-denied') : away > 0 ? tr('here.away', { x: metresText(rough(away)) }) : tr('common.my-location')}
    </button>
  )
}

/** The blue dot, in a box as big as the picture. */
export function HereDot({ m }: { m: Media }) {
  const fit = fitOfMedia(m), { at, acc } = useWhere()
  if (!fit || !at) return null
  const { spot, away } = spotOn(fit, at)
  if (away) return null
  const [x, y] = toWorld(at), ratio = m.w && m.h ? m.w / m.h : 1.5
  const [u, v] = fit.from([x + acc / metresAt(y), y]), wide = 2 * Math.hypot(u - spot[0], (v - spot[1]) / ratio)
  return (
    <span className="absolute inset-0" role="img" aria-label={tr('common.my-location')}>
      <span className="absolute aspect-square -translate-1/2 rounded-full bg-[#0a84ff]/15" style={{ left: `${spot[0]}%`, top: `${spot[1]}%`, width: `${wide}%` }} />
      <span className="my-location absolute!" style={{ left: `${spot[0]}%`, top: `${spot[1]}%` }}>
        <span className="my-location-dot" />
      </span>
    </span>
  )
}
