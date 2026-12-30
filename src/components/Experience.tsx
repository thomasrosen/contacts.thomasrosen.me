import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { useApp } from '@/context'
import { experienceGroups } from '@/model/experience'
import { categoryOf, displayName, getThing, kindOf, linkApprox, linkLabel, val, type Link, dateVal } from '@/model/ops'
import { aboutThing } from '@/model/listFind'
import { formatPeriod, totalSpan } from '@/model/period'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { AddRow, useReadOnly } from './Grouped'
import { FindGroup } from './ListFind'
import { Markdown } from './Markdown'
import { ThingAvatar } from './ThingAvatar'

const lineClass = 'block text-sm text-muted-foreground'

/** Role (or, without one, how they are connected), period and comment of one connection. */
function Entry({ l, orgName, onOpen }: { l: Link; orgName?: string; onOpen: () => void }) {
  const { doc } = useApp()
  const role = wordText(doc, val(l.t, 'role').trim())
  const viewer = kindOf(getThing(doc, l.from)) === KIND.org ? l.to : l.from
  const cat = linkLabel(categoryOf(doc, l.category), l, viewer).text
  const period = formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l))
  const note = val(l.t, 'note').trim()
  // with a role: "Frontend Developer" / "Firma · arbeitet bei"; without: "Firma" / "arbeitet bei"
  const title = role || orgName || cat
  const sub = role ? [orgName, cat].filter(Boolean).join(' · ') : orgName ? cat : ''
  return (
    <button className="block w-full min-w-0 rounded-md text-left" onClick={onOpen} title={tr('experience.connection-open')}>
      <span className="block font-medium leading-snug">{title}</span>
      {sub && <span className="block text-sm">{sub}</span>}
      {period && <span className={lineClass}>{period}</span>}
      {note && <span className="mt-1 line-clamp-4 block text-sm whitespace-pre-wrap"><Markdown text={note} /></span>}
    </button>
  )
}

/**
 * A person's organisations as a CV-like list ("Experience"), what began last first. Several
 * connections to one organisation, and those to its sub-organisations and departments (these with
 * their own picture and name), are shown under it on a small timeline.
 */
export function ExperienceGroup({ id, onAdd }: { id: string; onAdd: () => void }) {
  const { doc, select, clickThing } = useApp()
  const groups = experienceGroups(doc, id)
  const count = new Set(groups.flatMap((g) => g.entries.map((e) => e.org))).size
  const name = (org: string) => displayName(getThing(doc, org))
  const avatar = (org: string, size: number, className?: string) => (
    <button className={cn('h-fit shrink-0 transition hover:scale-110', className)} onClick={() => clickThing(org, false)} title={tr('experience.org-open', { org: name(org) })}>
      <ThingAvatar thing={getThing(doc, org)} size={size} />
    </button>
  )
  const edit = (org: string) => select({ kind: 'pair', a: id, b: org })

  const about = (g: (typeof groups)[number]) => {
    const its = [...new Set([g.org, ...g.entries.map((e) => e.org)])].map((org) => aboutThing(doc, org))
    const kinds = g.entries.map(({ l }) => linkLabel(categoryOf(doc, l.category), l, id))
    return {
      text: [...its.map((x) => x.text), ...kinds.map((k) => k.text), ...g.entries.flatMap(({ l }) => [wordText(doc, val(l.t, 'role')), val(l.t, 'note')])].join('\n'),
      facets: [...kinds.map((k) => ({ of: 'links', key: k.text, label: k.text, color: k.color })), ...its.flatMap((x) => x.facets)],
    }
  }
  if (useReadOnly() && !count) return null
  return (
    <FindGroup help="life-story" title={tr('experience.title-n', { count })} items={groups} about={about} rows={(found) => found.map(({ org, entries }) => {
        if (entries.length === 1)
          return (
            <div key={org} data-person-menu={org} className="flex gap-3 px-3 py-3">
              {avatar(org, 40)}
              <div className="min-w-0 flex-1">
                <Entry l={entries[0].l} orgName={name(org)} onOpen={() => edit(org)} />
              </div>
            </div>
          )
        const span = totalSpan(entries.map(({ l }) => ({ start: dateVal(l.t, 'start'), end: dateVal(l.t, 'end') })))
        const own = entries.some((e) => e.org === org)
        // pictures of sub-organisations stand on the line and need more room than dots
        const pictures = entries.some((e) => e.org !== org)
        return (
          <div key={org} data-person-menu={org} className="flex gap-3 px-3 py-3">
            {avatar(org, 40)}
            <div className="min-w-0 flex-1">
              {/* not in the organisation itself, only in what is below it: there is nothing to edit, so it opens */}
              <button className="block w-full text-left" onClick={() => (own ? edit(org) : clickThing(org, false))} title={own ? tr('experience.connection-open') : tr('experience.org-open', { org: name(org) })}>
                <span className="block font-medium leading-snug">{name(org)}</span>
                {span && <span className={lineClass}>{span}</span>}
              </button>
              <ol className="mt-2">
                {entries.map((e, i) => (
                  <li key={e.l.id} data-person-menu={e.org} className={cn('relative pb-3 last:pb-0', pictures ? 'pl-9' : 'pl-5')}>
                    {i < entries.length - 1 && <span className={cn('absolute w-px bg-border', pictures ? 'top-3 -bottom-3 left-3' : 'top-4.5 bottom-0 left-[6.5px]')} />}
                    {e.org === org ? (
                      <span className={cn('absolute top-1.5 size-2 rounded-full bg-muted-foreground/40', pictures ? 'left-2' : 'left-0.5')} />
                    ) : (
                      avatar(e.org, 24, 'absolute top-0 left-0')
                    )}
                    <Entry l={e.l} orgName={e.org === org ? undefined : name(e.org)} onOpen={() => edit(e.org)} />
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )
      })}>
      <AddRow label={tr('common.org-add')} onClick={onAdd} />
    </FindGroup>
  )
}
