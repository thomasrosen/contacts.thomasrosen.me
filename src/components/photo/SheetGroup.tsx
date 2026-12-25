import { Loader2, Map as MapIcon, Move, X } from 'lucide-react'
import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { isPicture, type Media } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { placeSheet, SHEET_VERSION } from '@/model/sheetFind'
import { fromWorld } from '@/model/sheetFit'
import { fitOfMedia } from '@/model/sheetLaid'
import { Group } from '../Grouped'

const SheetEditor = lazy(() => import('./SheetEditor'))
const row = 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50'

/** A picture of a map: where it lies on the big one. */
export function SheetGroup({ m }: { m: Media }) {
  const { user, openMap, compact } = useApp()
  const [editing, setEditing] = useState(false)
  const fit = fitOfMedia(m)
  if (!fit) return null
  const show = () => {
    const [w, n, e, s] = fit.box
    // as big as fits, with some air around it
    const zoom = Math.log2(Math.min((innerWidth * (compact ? 0.9 : 0.5)) / (e - w), (innerHeight * (compact ? 0.6 : 0.8)) / (s - n)) / 512)
    openMap({ center: fromWorld([(w + e) / 2, (n + s) / 2]), zoom: Math.min(17, zoom) })
  }
  return (
    <Group title="Karte">
      <button className={row} onClick={show}>
        <MapIcon className="size-4" /> Auf der Karte zeigen
      </button>
      <button className={row} onClick={() => setEditing(true)}>
        <Move className="size-4" /> Ausrichten
      </button>
      <button className={row} onClick={() => patchMedia(m.id, { by: user, props: { sheet: null, sheetBy: SHEET_VERSION } })}>
        <X className="size-4" /> Von der Karte nehmen
      </button>
      {editing && (
        <Suspense>
          <SheetEditor m={m} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </Group>
  )
}

/** For any other picture: looks for its place, and lets it be shown by hand when there is none to be found. */
export function LayOnMap({ m }: { m: Media }) {
  const { user, accessKey } = useApp()
  const [state, setState] = useState<'' | 'looking' | 'editing'>('')
  const there = useRef(true)
  useEffect(() => {
    there.current = true
    return () => void (there.current = false)
  }, [])
  if (!isPicture(m) || m.deletedAt || fitOfMedia(m)) return null
  const look = async () => {
    setState('looking')
    const { found } = await placeSheet(m, user, accessKey, true)
    if (there.current) setState((s) => (s !== 'looking' ? s : found ? '' : 'editing'))
  }
  return (
    <div className="flex items-center">
      <button className={cn(row, 'min-w-0 flex-1')} disabled={state === 'looking'} onClick={() => void look()}>
        {state === 'looking' ? <Loader2 className="size-4 animate-spin" /> : <MapIcon className="size-4" />} {state === 'looking' ? 'Position wird gesucht …' : 'Auf die Karte legen'}
      </button>
      {state === 'looking' && (
        <button className="px-3 py-2.5 text-sm font-medium text-blue-600" onClick={() => setState('editing')}>
          Von Hand
        </button>
      )}
      {state === 'editing' && (
        <Suspense>
          <SheetEditor m={m} onClose={() => setState('')} />
        </Suspense>
      )}
    </div>
  )
}
