import { SortDown, SortUp } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuRadioGroup, MenuRadioItem, MenuSeparator } from '@/components/ui/menu'
import { useUi, type PeopleSort } from '@/state/ui'

const LABELS: Record<PeopleSort['by'], string> = { relevant: 'Relevanz', name: 'Alphabet' }

/** At the right of a list's heading, as small as the heading itself: what the list is sorted by, and which way. */
export function PeopleSortButton({ list }: { list: 'connectionSort' | 'relevantSort' }) {
  const { by, desc } = useUi((u) => u[list])
  const set = (next: PeopleSort) => useUi.getState().set({ [list]: next })
  const Icon = desc ? SortDown : SortUp
  return (
    <DropdownMenu>
      {/* the padding only makes it easier to hit */}
      <DropdownMenuTrigger className="-my-2 -mr-2 flex shrink-0 items-center gap-1 rounded-md p-2 text-xs font-medium text-muted-foreground transition hover:text-foreground" aria-label={`Sortiert nach ${LABELS[by]}, ${desc ? 'absteigend' : 'aufsteigend'}`}>
        {LABELS[by]}
        <Icon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {/* each starts the way one expects: most relevant first, A before Z */}
        <MenuRadioGroup value={by} onValueChange={(v: PeopleSort['by']) => v !== by && set({ by: v, desc: v === 'relevant' })}>
          {(['relevant', 'name'] as const).map((v) => (
            <MenuRadioItem key={v} value={v}>
              {LABELS[v]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        <MenuSeparator />
        <MenuRadioGroup value={desc ? 'desc' : 'asc'} onValueChange={(v: string) => set({ by, desc: v === 'desc' })}>
          <MenuRadioItem value="desc">Absteigend</MenuRadioItem>
          <MenuRadioItem value="asc">Aufsteigend</MenuRadioItem>
        </MenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
