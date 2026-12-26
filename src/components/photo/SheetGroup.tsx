import { locale, tr } from '@/i18n'
import { Map as MapIcon, Move, X } from '@/components/icons'
import { lazy, Suspense, useState } from 'react'
import { useApp } from '@/context'
import { isPdf, isPicture, type Media } from '@/model/media'
import { patchMedia } from '@/model/mediaStore'
import { straight } from '@/model/sheetDraw'
import { SHEET_VERSION } from '@/model/sheetFind'
import { fromWorld, metresAt } from '@/model/sheetFit'
import { laid, type Laid } from '@/model/sheetLaid'
import { useUi } from '@/state/ui'
import { SwitchRow } from '../calendar/setting-row'
import { FoldedMap } from './FoldedMap'

const SheetEditor = lazy(() => import('./SheetEditor'))
const row = 'flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm hover:bg-muted/50'
const km = (m: number) => (m / 1000).toLocaleString(locale, { maximumFractionDigits: m < 10_000 ? 1 : 0 })
/** "4,2 × 3,1 km" */
function sizeText({ fit }: Laid) {
  const { w, h, middle } = straight(fit), m = metresAt(middle[1])
  return `${km(w * m)} × ${km(h * m)} km`
}

/** Shows a picture of a map on the big one, unfolded. */
export function useShowSheet() {
  const { user, openMap, compact } = useApp()
  return ({ m, fit }: Laid) => {
    const [w, n, e, s] = fit.box, { openSheets, mapShow, set } = useUi.getState()
    if (m.props.sheetOff) patchMedia(m.id, { by: user, props: { sheetOff: null } })
    set({ openSheets: { ...openSheets, [m.id]: openSheets[m.id] ?? 'over' }, mapShow: { ...mapShow, sheets: true } })
    // as big as fits, with some air around it
    const zoom = Math.log2(Math.min((innerWidth * (compact ? 0.9 : 0.5)) / (e - w), (innerHeight * (compact ? 0.6 : 0.8)) / (s - n)) / 512)
    openMap({ center: fromWorld([(w + e) / 2, (n + s) / 2]), zoom: Math.min(17, zoom) })
  }
}

/** Rows below where a picture was taken: the map on it, or the way to lay it on the big one. */
export function SheetRows({ m }: { m: Media }) {
  const { user } = useApp()
  const show = useShowSheet()
  const [editing, setEditing] = useState(false)
  const l = laid(m)
  if (!l && (!(isPicture(m) || isPdf(m)) || m.deletedAt)) return null
  return (
    <>
      {l ? (
        <>
          <button className={row} onClick={() => show(l)}>
            <FoldedMap l={l} size={40} />
            <span className="min-w-0">
              <span className="block font-medium">{tr('common.show-on-map')}</span>
              <span className="block text-xs text-muted-foreground tabular-nums">{sizeText(l)}</span>
            </span>
          </button>
          <SwitchRow label={tr('sheetGroup.on-big-map')} checked={!m.props.sheetOff} onChange={(on) => patchMedia(m.id, { by: user, props: { sheetOff: on ? null : true } })} />
          <button className={row} onClick={() => setEditing(true)}>
            <Move className="size-4" /> {tr('sheetGroup.adjust')}
          </button>
          <button className={row} onClick={() => patchMedia(m.id, { by: user, props: { sheet: null, sheetOff: null, sheetBy: SHEET_VERSION } })}>
            <X className="size-4" /> {tr('sheetGroup.take-off')}
          </button>
        </>
      ) : (
        <button className={row} onClick={() => setEditing(true)}>
          <MapIcon className="size-4" /> {tr('sheetGroup.lay-on')}
        </button>
      )}
      {editing && (
        <Suspense>
          <SheetEditor m={m} onClose={() => setEditing(false)} />
        </Suspense>
      )}
    </>
  )
}
