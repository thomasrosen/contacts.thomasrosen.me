import { tr } from '@/i18n'
import { PickRow } from '@/components/ListRow'
import { Plus } from '@/components/icons'
import { useState } from 'react'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { Switch } from '@/components/ui/switch'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { thingRank } from '@/model/fuzzy'
import { collator, displayName, liveThings, personSubInfo } from '@/model/ops'
import { aboutOf, addRelative, canAdd, nameList, parentsOf, partnersOf, shortName, type Relative } from '@/model/relatives'
import { KIND } from '@/model/schema'
import { appleGreen } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

/** Someone is being added in the family tree: what they become, and where (in the drawing). */
export type Adding = { r: Relative; x: number; y: number }

const TITLE = { parent: tr('treeAdd.parent-of'), child: tr('treeAdd.child-of'), sibling: tr('treeAdd.sibling-of'), partner: tr('treeAdd.partner-of') }

/**
 * Opens at a person of the family tree: who the new relative is. A new person (its editor opens, already
 * connected) or someone from the address book.
 */
export function TreeAdd({ adding, anchor, onClose, onAdded }: { adding: Adding | null; anchor: React.RefObject<HTMLElement | null>; onClose: () => void; onAdded: (id: string) => void }) {
  return (
    <Popover open={!!adding} onOpenChange={(o) => !o && onClose()}>
      <PopoverContent anchor={anchor} side="bottom" sideOffset={16} className="w-80 max-w-[calc(100vw-1.5rem)] gap-0 p-2.5" data-tree-ui>
        {adding && <AddForm key={JSON.stringify(adding.r)} start={adding.r} onClose={onClose} onAdded={onAdded} />}
      </PopoverContent>
    </Popover>
  )
}

/** Two or more choices next to each other. */
function Choices<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <div className="mb-2 flex flex-wrap gap-0.5 rounded-lg bg-muted p-0.5">
      {options.map(([v, label]) => (
        <button key={v} className={cn('min-w-0 flex-1 truncate rounded-md px-2.5 py-1.5 text-sm text-muted-foreground', v === value && 'bg-background text-foreground shadow-xs')} onClick={() => onChange(v)}>
          {label}
        </button>
      ))}
    </div>
  )
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

function AddForm({ start, onClose, onAdded }: { start: Relative; onClose: () => void; onAdded: (id: string) => void }) {
  const { doc, user, select } = useApp()
  const [q, setQ] = useState('')
  const [r, setR] = useState(start)
  const can = canAdd(doc)
  // someone without parents: the new one may be a brother or sister instead
  const single = start.kind === 'parent' && start.children.length === 1 ? start.children[0] : null
  const known = single ? parentsOf(doc, single) : []
  // brothers and sisters with the same parents: the new one may be theirs, too (most likely if it is only the second)
  const siblings = single && known.length ? liveThings(doc, KIND.person).map(([id]) => id).filter((id) => id !== single && sameSet(parentsOf(doc, id), known)) : []
  const [withSiblings, setWithSiblings] = useState(known.length === 1)
  // a child of one person: together with whom
  const alone = start.kind === 'child' && start.parents.length === 1 ? start.parents[0] : null
  const partners = alone ? partnersOf(doc, alone) : []
  const [other, setOther] = useState('')

  const what: Relative = r.kind === 'parent' && siblings.length && withSiblings ? { kind: 'parent', children: [...r.children, ...siblings] } : r.kind === 'child' && other ? { kind: 'child', parents: [...r.parents, other] } : r
  const about = aboutOf(what)
  const taken = new Set([...about, ...(what.kind === 'parent' ? what.children.flatMap((c) => parentsOf(doc, c)) : what.kind === 'partner' ? partnersOf(doc, what.of) : [])])
  // the most likely ones first: the partner of the parent already known
  const likely = new Set(single ? known.flatMap((p) => partnersOf(doc, p)) : [])
  const name = q.trim().replace(/\s+/g, ' ')
  const people = liveThings(doc, KIND.person)
    .filter(([id]) => !taken.has(id) && (what.kind !== 'child' || !what.parents.every((p) => parentsOf(doc, id).includes(p))))
    .flatMap(([id, t]) => {
      const rank = thingRank(t, q)
      return rank === null ? [] : [{ id, t, rank, name: displayName(t) }]
    })
    .sort((a, b) => a.rank - b.rank || Number(likely.has(b.id)) - Number(likely.has(a.id)) || collator.compare(a.name, b.name))
    .slice(0, 40)

  const add = (who: { id: string } | { name: string }) => {
    const { id, link } = addRelative(doc, user, what, who)
    onClose()
    onAdded(id)
    if ('name' in who) select({ kind: 'things', ids: [id], origin: { id: about[0], link } })
    else select({ kind: 'pair', a: about[0], b: id })
  }
  return (
    <>
      <p className="mb-2 px-1 text-sm font-medium">
        {TITLE[what.kind]} {nameList(doc, about)}
      </p>
      {single && !known.length && can.sibling && (
        <Choices
          value={r.kind}
          options={[
            ['parent', tr('treeAdd.parent')],
            ['sibling', tr('treeAdd.sibling')],
          ]}
          onChange={(k) => setR(k === 'sibling' ? { kind: 'sibling', of: single } : start)}
        />
      )}
      {alone && partners.length > 0 && <Choices value={other} options={[...partners.map((p): [string, string] => [p, tr('treeAdd.with', { name: shortName(doc, p) })]), ['', tr('treeAdd.only', { name: shortName(doc, alone) })]]} onChange={setOther} />}
      {siblings.length > 0 && (
        <label className="mb-2 flex cursor-pointer items-center justify-between gap-3 px-1 text-sm">
          <span className="min-w-0">{tr('treeAdd.also-for', { siblings: nameList(doc, siblings) })}</span>
          <Switch checked={withSiblings} onCheckedChange={setWithSiblings} />
        </label>
      )}
      <Input
        autoFocus
        value={q}
        placeholder={tr('common.name')}
        className="mb-1.5 h-9"
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && name) add({ name })
        }}
      />
      <PickRow className="font-medium" onClick={() => add({ name })}>
        <span className={cn('flex size-6 shrink-0 items-center justify-center rounded-full', appleGreen)}>
          <Plus className="size-4" />
        </span>
        <span className="min-w-0 break-words">{name ? tr('common.create-named', { name }) : tr('treeAdd.create-person')}</span>
      </PickRow>
      {people.length > 0 && <p className="px-2 pt-2 pb-1 text-xs text-muted-foreground">{tr('treeAdd.already-there')}</p>}
      <div className="max-h-52 overflow-y-auto">
        {people.map(({ id, t, name }) => {
          const sub = personSubInfo(doc, id, t)
          return (
            <PickRow key={id} onClick={() => add({ id })}>
              <ThingAvatar thing={t} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block truncate">{name}</span>
                {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
              </span>
            </PickRow>
          )
        })}
      </div>
    </>
  )
}
