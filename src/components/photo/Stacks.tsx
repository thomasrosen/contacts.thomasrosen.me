import { useMemo } from 'react'
import { tr } from '@/i18n'
import { Check, GridView, Stacks as StacksIcon, Workspaces } from '@/components/icons'
import { GlassButton } from '@/components/glass/GlassButton'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { pictureIn, pileIn } from '@/model/filter'
import { pileNames } from '@/model/pileNames'
import { PILES_BY, type Heap, type PilesBy } from '@/model/piles'
import { useUi } from '@/state/ui'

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

/** Everything in what is open side by side, or on stacks. Only where there are some (`shown`). */
export function StacksButton({ files, shown }: { files?: boolean; shown: boolean }) {
  const { view, filter } = useApp(), [on, set] = useStacked(files)
  if (view === 'trash' || pictureIn(filter) || (on && !shown)) return null
  const label = on ? tr('photos.stacks-hide') : tr('photos.stacks-show')
  return (
    <GlassButton className="size-(--ctl)" title={label} aria-label={label} aria-pressed={on} onClick={() => set(!on)}>
      {on ? <GridView className="size-5" /> : <StacksIcon className="size-5" />}
    </GlassButton>
  )
}

const LABELS: Record<PilesBy, string> = { date: tr('common.date'), type: tr('piles.by-type'), labels: tr('common.labels'), match: tr('piles.by-match') }
/** What the stacks are made by. Not in one of them: there it is said already. */
export function StacksBy({ files }: { files?: boolean }) {
  const { view, filter } = useApp(), [on] = useStacked(files), by = useUi((u) => (files ? u.docsBy : u.photosBy))
  if (!on || view === 'trash' || pictureIn(filter) || pileIn(filter)) return null
  const pick = (by: PilesBy) => useUi.getState().set(files ? { docsBy: by, docScroll: 0 } : { photosBy: by, photoScroll: 0 })
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<GlassButton />} className="h-(--ctl) gap-2 px-3 text-sm font-medium sm:pr-4 sm:pl-3.5" title={tr('piles.by')} aria-label={`${tr('piles.by')}: ${LABELS[by]}`}>
        <Workspaces className="size-5" /> <span className="max-sm:hidden">{LABELS[by]}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {PILES_BY.map((x) => (
          <MenuItem key={x} onClick={() => pick(x)}>
            <span className="flex w-4 justify-center">{by === x && <Check />}</span>
            {LABELS[x]}
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
