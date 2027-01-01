import { useMemo } from 'react'
import { tr } from '@/i18n'
import { GridView as GridIcon, Stacks as StacksIcon } from '@/components/icons'
import { GlassButton } from '@/components/glass/GlassButton'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { pictureIn, pileIn } from '@/model/filter'
import { pileNames } from '@/model/pileNames'
import { PILES_BY, type Heap, type PilesBy } from '@/model/piles'
import { GRID_DEFAULTS, type GridView } from '@/model/gridViews'
import { setLook, useLook, useUi } from '@/state/ui'
import { ChoiceRow, SwitchRow } from '../calendar/setting-row'

/* What the photos view and the files have to say about their stacks: whether there are any, and what they are made by. */

/** So many stacks are remembered in which everything lies side by side. */
const FLAT = 200
/** Whether what is open lies on stacks, all of it or one of its stacks. Each has a switch of its own. `grid`: in the address book, the files …, else among the photos. */
export function useStacked(grid?: GridView): [on: boolean, set: (on: boolean) => void] {
  const { filter } = useApp(), pile = pileIn(filter), look = useLook(grid ?? 'contacts')
  const on = useUi((u) => (pile ? !u.pilesFlat.includes(pile) : grid ? look.stacks : u.photoStacks))
  return [on, (on) => {
    const ui = useUi.getState(), rest = ui.pilesFlat.filter((id) => id !== pile)
    if (grid && !pile) setLook(grid, { stacks: on }, false)
    else ui.set(pile ? { pilesFlat: on ? rest : [pile, ...rest].slice(0, FLAT) } : { photoStacks: on })
  }]
}

/** What the stacks next to each other are called. */
export function usePileNames(heaps: Map<string, Heap<unknown>>) {
  const { doc } = useApp(), version = useDocVersion(doc, { throttleMs: 2000 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => pileNames(doc, [...heaps.values()].map((h) => h.pile)), [doc, heaps, version])
}

/** All photos in what is open side by side, or on stacks. Only where there are some (`shown`). */
export function StacksButton({ shown }: { shown: boolean }) {
  const { view, filter } = useApp(), [on, set] = useStacked()
  if (view === 'trash' || pictureIn(filter) || (on && !shown)) return null
  const label = on ? tr('photos.stacks-hide') : tr('photos.stacks-show')
  return (
    <GlassButton className="size-(--ctl)" title={label} aria-label={label} aria-pressed={on} onClick={() => set(!on)}>
      {on ? <GridIcon className="size-5" /> : <StacksIcon className="size-5" />}
    </GlassButton>
  )
}

const LABELS: Record<PilesBy, string> = { date: tr('common.date'), type: tr('piles.by-type'), labels: tr('common.labels'), match: tr('piles.by-match') }
function useMadeBy(grid?: GridView) {
  const look = useLook(grid ?? 'contacts'), photos = useUi((u) => u.photosBy)
  return grid ? look.piles : photos
}
/** What of that is not as it was at first, and the way back to it. `own`: what they are made by is not chosen here. */
export function useStackChanges(grid?: GridView, own = false): { changed: boolean[]; reset: () => void } {
  const { view, filter } = useApp(), [on, set] = useStacked(grid), by = useMadeBy(grid), usual = !grid || !!pileIn(filter) || GRID_DEFAULTS[grid].stacks
  if (view === 'trash' || pictureIn(filter)) return { changed: [], reset: () => {} }
  return {
    changed: [on !== usual, !own && !pileIn(filter) && by !== 'date'],
    reset: () => {
      set(usual)
      if (pileIn(filter)) return
      if (grid) setLook(grid, { piles: 'date' })
      else useUi.getState().set({ photosBy: 'date' })
    },
  }
}
/** In the options of a view: whether everything lies on stacks, and what they are made by. Not the latter in one of them, or where the grid is grouped by something (`own`): there it is said already. */
export function StackRows({ grid, own }: { grid?: GridView; own?: boolean }) {
  const { view, filter } = useApp(), [on, set] = useStacked(grid), by = useMadeBy(grid)
  if (view === 'trash' || pictureIn(filter)) return null
  const pick = (by: PilesBy) => (grid ? setLook(grid, { piles: by }) : useUi.getState().set({ photosBy: by, photoScroll: 0 }))
  return (
    <>
      <SwitchRow label={tr('photos.stacks')} checked={on} onChange={set} />
      {on && !own && !pileIn(filter) && <ChoiceRow label={tr('piles.by')} value={by} options={PILES_BY.map((value) => ({ value, label: grid && value === 'type' ? tr('common.type') : LABELS[value] }))} onChange={pick} />}
    </>
  )
}
