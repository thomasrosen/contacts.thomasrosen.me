import { useMemo } from 'react'
import { tr } from '@/i18n'
import { GridView, Stacks as StacksIcon } from '@/components/icons'
import { GlassButton } from '@/components/glass/GlassButton'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { pictureIn, pileIn } from '@/model/filter'
import { pileNames } from '@/model/pileNames'
import { PILES_BY, type Heap, type PilesBy } from '@/model/piles'
import { useUi } from '@/state/ui'
import { ChoiceRow, SwitchRow } from '../calendar/setting-row'

/* What the photos view and the files have to say about their stacks: whether there are any, and what they are made by. */

/** So many stacks are remembered in which everything lies side by side. */
const FLAT = 200
/** Whether what is open lies on stacks, all of it or one of its stacks. Each has a switch of its own. */
export function useStacked(files = false): [on: boolean, set: (on: boolean) => void] {
  const { filter } = useApp(), pile = pileIn(filter)
  const on = useUi((u) => (pile ? !u.pilesFlat.includes(pile) : files ? u.docStacks : u.photoStacks))
  return [on, (on) => {
    const ui = useUi.getState(), rest = ui.pilesFlat.filter((id) => id !== pile)
    ui.set(pile ? { pilesFlat: on ? rest : [pile, ...rest].slice(0, FLAT) } : files ? { docStacks: on } : { photoStacks: on })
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
      {on ? <GridView className="size-5" /> : <StacksIcon className="size-5" />}
    </GlassButton>
  )
}

const LABELS: Record<PilesBy, string> = { date: tr('common.date'), type: tr('piles.by-type'), labels: tr('common.labels'), match: tr('piles.by-match') }
/** What of that is not as it was at first, and the way back to it. `own`: what they are made by is not chosen here. */
export function useStackChanges(files = false, own = false): { changed: boolean[]; reset: () => void } {
  const { view, filter } = useApp(), [on, set] = useStacked(files), by = useUi((u) => (files ? u.docsBy : u.photosBy))
  if (view === 'trash' || pictureIn(filter)) return { changed: [], reset: () => {} }
  return {
    changed: [!on, !own && !pileIn(filter) && by !== 'date'],
    reset: () => {
      set(true)
      if (!pileIn(filter)) useUi.getState().set(files ? { docsBy: 'date' } : { photosBy: 'date' })
    },
  }
}
/** In the options of a view: whether everything lies on stacks, and what they are made by. Not the latter in one of them, or where the grid is grouped by something (`own`): there it is said already. */
export function StackRows({ files, own }: { files?: boolean; own?: boolean }) {
  const { view, filter } = useApp(), [on, set] = useStacked(files), by = useUi((u) => (files ? u.docsBy : u.photosBy))
  if (view === 'trash' || pictureIn(filter)) return null
  const pick = (by: PilesBy) => useUi.getState().set(files ? { docsBy: by, docScroll: 0 } : { photosBy: by, photoScroll: 0 })
  return (
    <>
      <SwitchRow label={tr('photos.stacks')} checked={on} onChange={set} />
      {on && !own && !pileIn(filter) && <ChoiceRow label={tr('piles.by')} value={by} options={PILES_BY.map((value) => ({ value, label: files && value === 'type' ? tr('common.type') : LABELS[value] }))} onChange={pick} />}
    </>
  )
}
