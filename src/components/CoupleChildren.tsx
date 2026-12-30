import { tr } from '@/i18n'
import { ListRow, RowText } from '@/components/ListRow'
import { ChevronRight } from '@/components/icons'
import { useApp } from '@/context'
import { categoryOf, displayName, getThing, kindOf, linksBetween, personSubInfo, shortName } from '@/model/ops'
import { addParent, addRelative, childrenOfPair } from '@/model/relatives'
import { KIND } from '@/model/schema'
import { appleGreen, Group } from './Grouped'
import { PersonPicker } from './PersonPicker'
import { ThingAvatar } from './ThingAvatar'
import { cn } from '@/lib/utils'

/**
 * On the connection of a couple (also a past one): the children they have together. Adding one
 * makes both their parents; children only one of them is entered for are offered.
 */
export function CoupleChildren({ a, b }: { a: string; b: string }) {
  const { doc, user, clickThing } = useApp()
  if ([a, b].some((id) => kindOf(getThing(doc, id)) !== KIND.person)) return null
  const { shared, only } = childrenOfPair(doc, a, b)
  const couple = linksBetween(doc, a, b).some((l) => categoryOf(doc, l.category).type === 'couple')
  if (!couple && !shared.length) return null
  const parents = [a, b]
  return (
    <Group help="family" title={shared.length ? tr('coupleChildren.title-n', { n: shared.length }) : tr('coupleChildren.title')}>
      {shared.map((id) => {
        const sub = personSubInfo(doc, id, getThing(doc, id))
        return (
          <ListRow key={id} data-person-menu={id} onClick={() => clickThing(id, false)}>
            <ThingAvatar thing={getThing(doc, id)} size={36} />
            <RowText title={displayName(getThing(doc, id))} sub={sub} />
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </ListRow>
        )
      })}
      {only.map(({ child, parent }) => {
        const missing = parent === a ? b : a
        return (
          <div key={child} className="flex items-center gap-3 px-3 py-2">
            <button className="shrink-0 opacity-60 transition hover:scale-110" title={tr('common.open')} onClick={() => clickThing(child, false)}>
              <ThingAvatar thing={getThing(doc, child)} size={36} />
            </button>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm font-medium">{displayName(getThing(doc, child))}</span>
              <span className="block text-xs text-muted-foreground">{tr('coupleChildren.only-child-of', { parent: shortName(doc, parent) })}</span>
            </span>
            <button className={cn('shrink-0 rounded-full px-3 py-1.5 text-xs font-medium', appleGreen)} onClick={() => addParent(doc, user, missing, child)}>
              {tr('coupleChildren.also-of', { missing: shortName(doc, missing) })}
            </button>
          </div>
        )
      })}
      <PersonPicker
        label={tr('common.child-add')}
        exclude={[a, b, ...shared]}
        kinds={[KIND.person]}
        onPick={(id) => addRelative(doc, user, { kind: 'child', parents }, { id })}
        onCreate={(name) => addRelative(doc, user, { kind: 'child', parents }, { name })}
      />
    </Group>
  )
}
