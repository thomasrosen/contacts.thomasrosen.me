import { tr } from '@/i18n'
import { SortDown, SortUp } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, MenuRadioGroup, MenuRadioItem, MenuSeparator, DropdownMenuTrigger } from '@/components/ui/menu'
import type { FactSort } from '@/model/factOrder'
import { useUi, type PeopleSort, type RecipeSort } from '@/state/ui'

/** without `desc` it has only one way */
type Sort<K extends string> = { by: K; desc?: boolean }

/** At the right of a list's heading, as small as the heading itself: what the list is sorted by, and which way. `up`: starts with the smallest (A before Z). */
export function SortButton<K extends string>({ labels, up, value: { by, desc }, onChange }: { labels: Record<K, string>; up?: K; value: Sort<K>; onChange: (next: { by: K; desc: boolean }) => void }) {
  const Icon = desc === false ? SortUp : SortDown
  return (
    <DropdownMenu>
      {/* the padding only makes it easier to hit */}
      <DropdownMenuTrigger className="-my-2 -mr-2 flex shrink-0 items-center gap-1 rounded-md p-2 text-xs font-medium text-muted-foreground transition hover:text-foreground" aria-label={desc === undefined ? tr('sort.by', { by: labels[by] }) : tr('sort.sorted-by', { by: labels[by], direction: desc ? tr('sort.descending') : tr('sort.ascending') })}>
        {labels[by]}
        <Icon className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {/* each starts the way one expects: most relevant first, A before Z */}
        <MenuRadioGroup value={by} onValueChange={(v: K) => v !== by && onChange({ by: v, desc: v !== up })}>
          {(Object.keys(labels) as K[]).map((v) => (
            <MenuRadioItem key={v} value={v}>
              {labels[v]}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
        {desc !== undefined && (
          <>
            <MenuSeparator />
            <MenuRadioGroup value={desc ? 'desc' : 'asc'} onValueChange={(v: string) => onChange({ by, desc: v === 'desc' })}>
              <MenuRadioItem value="desc">{tr('common.descending')}</MenuRadioItem>
              <MenuRadioItem value="asc">{tr('common.ascending')}</MenuRadioItem>
            </MenuRadioGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const PEOPLE: Record<PeopleSort['by'], string> = { relevant: tr('sort.relevance'), name: tr('common.alphabet') }
export function PeopleSortButton({ list }: { list: 'connectionSort' | 'relevantSort' }) {
  const value = useUi((u) => u[list])
  return <SortButton labels={PEOPLE} up="name" value={value} onChange={(next) => useUi.getState().set({ [list]: next })} />
}

const FACTS: Record<FactSort['by'], string> = { relevant: tr('sort.relevance'), created: tr('common.added'), changed: tr('common.changed'), text: tr('common.alphabet') }
export function FactSortButton() {
  const value = useUi((u) => u.factOrder)
  return <SortButton labels={FACTS} up="text" value={value} onChange={(factOrder) => useUi.getState().set({ factOrder })} />
}

const RECIPES: Record<RecipeSort['by'], string> = { name: tr('common.alphabet'), added: tr('common.date'), relevant: tr('sort.relevance') }
export function RecipeSortButton() {
  const value = useUi((u) => u.recipeSort)
  return <SortButton labels={RECIPES} up="name" value={value} onChange={(recipeSort) => useUi.getState().set({ recipeSort })} />
}
