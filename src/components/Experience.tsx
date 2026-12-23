import { useApp } from '@/context'
import { categoryOf, displayName, getThing, kindOf, linkApprox, linkLabel, linkPeriodKey, linksOf, sortByPeriod, val, type Link, dateVal } from '@/model/ops'
import { comparePeriods, formatPeriod, totalSpan } from '@/model/period'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { AddRow, Group } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

const lineClass = 'block text-sm text-muted-foreground'

/** Role (or, without one, how they are connected), period and comment of one connection. */
function Entry({ l, orgName, onOpen }: { l: Link; orgName?: string; onOpen: () => void }) {
  const { doc } = useApp()
  const role = val(l.t, 'role').trim()
  const viewer = kindOf(getThing(doc, l.from)) === KIND.org ? l.to : l.from
  const cat = linkLabel(categoryOf(doc, l.category), l, viewer).text
  const period = formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l))
  const note = val(l.t, 'note').trim()
  // with a role: "Frontend Developer" / "Firma · arbeitet bei"; without: "Firma" / "arbeitet bei"
  const title = role || orgName || cat
  const sub = role ? [orgName, cat].filter(Boolean).join(' · ') : orgName ? cat : ''
  return (
    <button className="block w-full min-w-0 rounded-md text-left" onClick={onOpen} title="Bearbeiten">
      <span className="block font-medium leading-snug">{title}</span>
      {sub && <span className="block text-sm">{sub}</span>}
      {period && <span className={lineClass}>{period}</span>}
      {note && <span className="mt-1 line-clamp-4 block text-sm whitespace-pre-wrap">{note}</span>}
    </button>
  )
}

/**
 * A person's organisations as a CV-like list ("Experience"): newest first, ongoing on top.
 * Several connections to one organisation are shown under it on a small timeline.
 */
export function ExperienceGroup({ id, onAdd }: { id: string; onAdd: () => void }) {
  const { doc, select, clickThing } = useApp()
  const byOrg = new Map<string, Link[]>()
  for (const l of linksOf(doc, id)) {
    const other = l.from === id ? l.to : l.from
    if (kindOf(getThing(doc, other)) !== KIND.org) continue
    byOrg.set(other, [...(byOrg.get(other) ?? []), l])
  }
  const groups = [...byOrg.entries()]
    .map(([orgId, links]) => ({ orgId, links: sortByPeriod(links), name: displayName(getThing(doc, orgId)) }))
    .sort((a, b) => comparePeriods(linkPeriodKey(a.links[0]), linkPeriodKey(b.links[0])) || a.name.localeCompare(b.name, 'de'))

  return (
    <Group title={`Experience (${groups.length})`}>
      {groups.map(({ orgId, links, name }) => {
        const open = () => select({ kind: 'pair', a: id, b: orgId })
        const span = links.length > 1 ? totalSpan(links.map((l) => ({ start: dateVal(l.t, 'start'), end: dateVal(l.t, 'end') }))) : ''
        return (
          <div key={orgId} data-person-menu={orgId} className="flex gap-3 px-3 py-3">
            <button className="h-fit shrink-0 transition hover:scale-110" onClick={() => clickThing(orgId, false)} title={`${name} öffnen`}>
              <ThingAvatar thing={getThing(doc, orgId)} size={40} />
            </button>
            <div className="min-w-0 flex-1">
              {links.length === 1 ? (
                <Entry l={links[0]} orgName={name} onOpen={open} />
              ) : (
                <>
                  <button className="block w-full text-left" onClick={open} title="Bearbeiten">
                    <span className="block font-medium leading-snug">{name}</span>
                    {span && <span className={lineClass}>{span}</span>}
                  </button>
                  <ol className="mt-2">
                    {links.map((l, i) => (
                      <li key={l.id} className="relative pb-3 pl-5 last:pb-0">
                        <span className="absolute top-1.5 left-0.5 size-2 rounded-full bg-muted-foreground/40" />
                        {i < links.length - 1 && <span className={cn('absolute top-4.5 bottom-0 left-[6.5px] w-px bg-border')} />}
                        <Entry l={l} onOpen={open} />
                      </li>
                    ))}
                  </ol>
                </>
              )}
            </div>
          </div>
        )
      })}
      <AddRow label="Organisation hinzufügen" onClick={onAdd} />
    </Group>
  )
}
