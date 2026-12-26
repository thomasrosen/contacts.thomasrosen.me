import { tr } from '@/i18n'
import { Plus } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { approxKey, commentKey } from '@/model/address'
import { kindOf, removeProp, setProp } from '@/model/ops'
import { addOrgCategory, categoriesOf, entryPeriod, labelsFor, orgsByCategory, peopleByCategory, type OrgCategoryEntry } from '@/model/places'
import { KIND, type YThing } from '@/model/schema'
import { useReadOnly } from './Grouped'
import { cn } from '@/lib/utils'
import { DateRow } from './AddressRow'
import { CategoryPicker } from './PlaceParts'

/** One label at the top of an organisation or person; a tap says from when to when, and leads to all that have it. */
function CategoryBadge({ thing, entry }: { thing: YThing; entry: OrgCategoryEntry }) {
  const { doc, user, select } = useApp()
  const [open, setOpen] = useState(false)
  const { prop, propId } = entry
  const get = (k: string) => String(prop.get(k) ?? '')
  const set = (k: string) => (v: string) => setProp(doc, user, thing, propId, k, v)
  const period = entryPeriod(entry), [span] = period.split(' · ')
  const n = (orgsByCategory(doc).get(entry.id)?.length ?? 0) + (peopleByCategory(doc).get(entry.id)?.length ?? 0)
  const read = useReadOnly()
  const chip = (
    <>
      <span className="flex h-8 max-w-full items-center gap-1.5 rounded-full bg-background px-3 text-sm shadow-xs ring-1 ring-black/5 transition hover:brightness-95 dark:ring-white/10">
        <span className="text-base leading-none">{entry.emoji}</span>
        <span className="truncate">{entry.label}</span>
      </span>
      {span && <span className="mt-1 text-2xs leading-none text-muted-foreground tabular-nums">{span}</span>}
    </>
  )
  const chipClass = cn('flex max-w-full flex-col items-center rounded-2xl outline-none focus-visible:ring-2 focus-visible:ring-ring/40', entry.past && 'opacity-60')
  if (read)
    return (
      <button className={chipClass} onClick={() => select({ kind: 'orgCategory', id: entry.id })}>
        {chip}
      </button>
    )
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={chipClass} title={tr('common.edit-named', { name: entry.label })}>
        {chip}
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-1.5rem)] gap-0 p-0">
        <p className="flex items-center gap-2 px-3 pt-3 pb-1 font-medium">
          <span className="text-lg leading-none">{entry.emoji}</span> {entry.label}
        </p>
        <div className="grid gap-1 px-3 py-2">
          {(['start', 'end'] as const).map((k) => (
            <DateRow
              key={k}
              label={k === 'start' ? tr('common.from') : tr('common.to')}
              value={get(k)}
              placeholder={k === 'end' && get('start') ? tr('common.today-lower') : tr('common.year-placeholder')}
              onChange={set(k)}
              comment={get(commentKey(k))}
              onComment={set(commentKey(k))}
              approx={get(approxKey(k))}
              onApprox={set(approxKey(k))}
            />
          ))}
          {period && <p className="pl-10 text-xs text-muted-foreground">{period}</p>}
        </div>
        <div className="flex items-center justify-between gap-2 border-t p-1.5">
          <Button size="sm" variant="ghost" onClick={() => select({ kind: 'orgCategory', id: entry.id })}>
            {tr('orgCategories.show-all', { n })}
          </Button>
          <Button size="sm" variant="ghost" className="text-destructive" onClick={() => removeProp(doc, user, thing, propId)}>
            {tr('common.remove')}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** What an organisation is, or a person, under the name. People only have this once there are labels for them. */
export function OrgCategoriesRow({ thing }: { thing: YThing }) {
  const { doc, user } = useApp()
  const categories = categoriesOf(doc, thing)
  const read = useReadOnly()
  const use = kindOf(thing) === KIND.person ? 'person' : 'org'
  if (!categories.length && (read || (use === 'person' && !labelsFor(doc, use).length))) return null
  return (
    <div className="mt-2 flex max-w-full flex-wrap items-start justify-center gap-2">
      {categories.map((c) => (
        <CategoryBadge key={c.propId} thing={thing} entry={c} />
      ))}
      {!read && <CategoryPicker
        use={use}
        // one it had before can come back: only what it is now is taken
        exclude={categories.filter((c) => !c.past).map((c) => c.id)}
        onPick={(c) => addOrgCategory(doc, user, thing, c)}
        className={cn('flex h-8 items-center gap-1 rounded-full text-sm text-primary hover:bg-black/5 dark:hover:bg-white/10', categories.length ? 'w-8 justify-center' : 'px-3')}
      >
        <Plus className="size-4" aria-label={tr('common.label-add')} />
        {!categories.length && tr('common.label-add')}
      </CategoryPicker>}
    </div>
  )
}
