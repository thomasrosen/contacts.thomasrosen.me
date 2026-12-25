import { Loader2, LocateFixed } from 'lucide-react'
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
  return { spot, away: Math.min(...edge(fit.area, 24).map((p) => distance(fromWorld(fit.to(p)), at))) }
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

export function HereButton({ state, away, locate }: ReturnType<typeof useHere>) {
  return (
    <button className={cn(state === 'on' && !away && 'text-[#0a84ff]', state === 'denied' && 'opacity-50')} title={state === 'denied' ? 'Standort nicht erlaubt (in den Browser-Einstellungen freigeben)' : 'Mein Standort'} aria-label="Mein Standort" onClick={locate}>
      {state === 'asking' ? <Loader2 className="animate-spin" /> : <LocateFixed />}
    </button>
  )
}

const rough = (m: number) => (m < 1000 ? Math.max(10, Math.round(m / 10) * 10) : m < 20_000 ? Math.round(m / 100) * 100 : Math.round(m / 1000) * 1000)
/** Not on this map: how far it is to it. */
export const AwayPill = ({ away, className }: { away: number; className?: string }) =>
  away > 0 && (
    <span className={cn('flex h-9 items-center gap-2 rounded-full px-3.5 text-sm font-medium tabular-nums', floatSurface, className)}>
      <LocateFixed className="size-4 text-[#0a84ff]" /> {metresText(rough(away))} entfernt
    </span>
  )

/** The blue dot, in a box as big as the picture. */
export function HereDot({ m }: { m: Media }) {
  const fit = fitOfMedia(m), { at, acc } = useWhere()
  if (!fit || !at) return null
  const { spot, away } = spotOn(fit, at)
  if (away) return null
  const [x, y] = toWorld(at), ratio = m.w && m.h ? m.w / m.h : 1.5
  const [u, v] = fit.from([x + acc / metresAt(y), y]), wide = 2 * Math.hypot(u - spot[0], (v - spot[1]) / ratio)
  return (
    <span className="absolute inset-0" role="img" aria-label="Mein Standort">
      <span className="absolute aspect-square -translate-1/2 rounded-full bg-[#0a84ff]/15" style={{ left: `${spot[0]}%`, top: `${spot[1]}%`, width: `${wide}%` }} />
      <span className="my-location absolute!" style={{ left: `${spot[0]}%`, top: `${spot[1]}%` }}>
        <span className="my-location-dot" />
      </span>
    </span>
  )
}
