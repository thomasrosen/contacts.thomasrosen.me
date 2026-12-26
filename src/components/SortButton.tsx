import { ArrowDownWideNarrow, ArrowUpNarrowWide } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { FactSort } from '@/model/factOrder'
import { useUi, type PeopleSort } from '@/state/ui'

type Sort<K extends string> = { by: K; desc: boolean }

/** At the right of a list's heading, as small as the heading itself: what the list is sorted by, and which way. `up`: starts with the smallest (A before Z). */
export function SortButton<K extends string>({ labels, up, value: { by, desc }, onChange }: { labels: Record<K, string>; up: K; value: Sort<K>; onChange: (next: Sort<K>) => void }) {
  const Icon = desc ? ArrowDownWideNarrow : ArrowUpNarrowWide
  return (
    <DropdownMenu>
      {/* the padding only makes it easier to hit */}
      <DropdownMenuTrigger className="-my-2 -mr-2 flex shrink-0 items-center gap-1 rounded-md p-2 text-xs font-medium text-muted-foreground transition hover:text-foreground" aria-label={`Sortiert nach ${labels[by]}, ${desc ? 'absteigend' : 'aufsteigend'}`}>
        {labels[by]}
        <Icon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {/* each starts the way one expects: most relevant first, A before Z */}
        <DropdownMenuRadioGroup value={by} onValueChange={(v: K) => v !== by && onChange({ by: v, desc: v !== up })}>
          {(Object.keys(labels) as K[]).map((v) => (
            <DropdownMenuRadioItem key={v} value={v}>
              {labels[v]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={desc ? 'desc' : 'asc'} onValueChange={(v: string) => onChange({ by, desc: v === 'desc' })}>
          <DropdownMenuRadioItem value="desc">Absteigend</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="asc">Aufsteigend</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const PEOPLE: Record<PeopleSort['by'], string> = { relevant: 'Relevanz', name: 'Alphabet' }
export function PeopleSortButton({ list }: { list: 'connectionSort' | 'relevantSort' }) {
  const value = useUi((u) => u[list])
  return <SortButton labels={PEOPLE} up="name" value={value} onChange={(next) => useUi.getState().set({ [list]: next })} />
}

const FACTS: Record<FactSort['by'], string> = { relevant: 'Relevanz', created: 'Hinzugefügt', text: 'Alphabet' }
export function FactSortButton() {
  const value = useUi((u) => u.factOrder)
  return <SortButton labels={FACTS} up="text" value={value} onChange={(factOrder) => useUi.getState().set({ factOrder })} />
}
