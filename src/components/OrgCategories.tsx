import { tr } from '@/i18n'
import { Plus } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { kindOf, removeProp } from '@/model/ops'
import { addOrgCategory, categoriesOf, entryPeriod, labelsFor, orgsByCategory, peopleByCategory, placesByCategory, tasksByCategory, type LabelFor, type OrgCategoryEntry } from '@/model/places'
import { KIND, type YThing } from '@/model/schema'
import { useReadOnly } from './Grouped'
import { cn } from '@/lib/utils'
import { Mark } from './Mark'
import { PeriodFields } from './PeriodFields'
import { CategoryPicker } from './PlaceParts'

/** One label at the top of an organisation, person or place; a tap says from when to when, and leads to all that have it. */
function CategoryBadge({ thing, entry }: { thing: YThing; entry: OrgCategoryEntry }) {
  const { doc, user, select } = useApp()
  const [open, setOpen] = useState(false)
  const { prop, propId } = entry
  const [span] = entryPeriod(entry).split(' · ')
  const n = [orgsByCategory, peopleByCategory, placesByCategory, tasksByCategory].reduce((sum, by) => sum + (by(doc).get(entry.id)?.length ?? 0), 0)
  const read = useReadOnly()
  const chip = (
    <>
      <span className="flex h-8 max-w-full items-center gap-1.5 rounded-full bg-background px-3 text-sm shadow-xs ring-1 ring-black/5 transition hover:brightness-95 dark:ring-white/10">
        <Mark mark={entry.mark} className="text-base leading-none" />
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
          <Mark mark={entry.mark} className="text-lg leading-none" /> {entry.label}
        </p>
        {/* a task has it or not, without from and to */}
        {kindOf(thing) !== KIND.task && (
          <div className="grid gap-1 px-3 py-2">
            <PeriodFields thing={thing} propId={propId} prop={prop} />
          </div>
        )}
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

/**
 * What an organisation is, or a person, a place or a task, under the name. People only have this once there are labels for them.
 * A place nothing is kept about yet has no thing: `make` makes it when it gets its first label.
 */
export function OrgCategoriesRow({ thing, make }: { thing: YThing | undefined; make?: () => YThing }) {
  const { doc, user } = useApp()
  const categories = categoriesOf(doc, thing)
  const read = useReadOnly()
  const kind = kindOf(thing), use: LabelFor = !thing || kind === KIND.place ? 'place' : kind === KIND.person ? 'person' : kind === KIND.task ? 'task' : 'org'
  if (!categories.length && (read || (use === 'person' && !labelsFor(doc, use).length))) return null
  return (
    <div className="mt-2 flex max-w-full flex-wrap items-start justify-center gap-2">
      {thing && categories.map((c) => (
        <CategoryBadge key={c.propId} thing={thing} entry={c} />
      ))}
      {!read && <CategoryPicker
        use={use}
        // one it had before can come back: only what it is now is taken
        exclude={categories.filter((c) => !c.past).map((c) => c.id)}
        onPick={(c) => (thing ?? make) && addOrgCategory(doc, user, thing ?? make!(), c)}
        className={cn('flex h-8 items-center gap-1 rounded-full text-sm text-primary hover:bg-black/5 dark:hover:bg-white/10', categories.length ? 'w-8 justify-center' : 'px-3')}
      >
        <Plus className="size-4" aria-label={tr('common.category-add')} />
        {!categories.length && tr('common.category-add')}
      </CategoryPicker>}
    </div>
  )
}
