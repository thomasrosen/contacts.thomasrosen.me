import { ThingAreas } from './AreaPicker'
import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { Check, ChevronRight, Network } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { orgKindInfo } from '@/model/legalForms'
import { addLink, catSentence, categoryOf, collator, createThing, displayName, getThing, isDepartment, kindOf, linkApprox, linkEnded, linkPeriodKey, linksBetween, linksOf, liveCategories, propValue, sortByPeriod, val, type Link, dateVal, nextTo } from '@/model/ops'
import { orgCharts } from '@/model/orgChart'
import { addPartOf, copyMembership, endOnDissolved, leadsOf, membershipIn, openAfterDissolved, orgOrder, orgsAbove, orgsBelow, orgStructure, parentMemberships } from '@/model/orgTree'
import { comparePeriods, formatApproxDate, formatPeriod, parseApprox, parseDateParts } from '@/model/period'
import { KIND } from '@/model/schema'
import { cn } from '@/lib/utils'
import { useUi } from '@/state/ui'
import { AddRowContent, addRowClass, Group, useReadOnly } from './Grouped'
import { LinkSummary } from './LinkSummary'
import { PersonPicker } from './PersonPicker'
import { ThingAvatar } from './ThingAvatar'

/** One linked organisation, like a person in the list of connections. */
function OrgRow({ id, other, links }: { id: string; other: string; links: Link[] }) {
  const { doc, select, clickThing } = useApp()
  const t = getThing(doc, other)
  const below = orgStructure(doc).below.get(other)?.filter((s) => !linkEnded(s.l) && s.id !== id).length ?? 0
  const leads = leadsOf(doc, other).map((p) => displayName(getThing(doc, p)))
  const sub = [orgKindInfo(t), leads.length > 0 && tr('orgStructure.lead', { leads: leads.join(', ') }), below > 0 && tr('orgStructure.below', { n: below })].filter(Boolean).join(' · ')
  return (
    <div data-person-menu={other} className="flex items-center gap-3 px-3 py-2 hover:bg-muted/50">
      <button className="h-fit shrink-0 transition hover:scale-110" onClick={() => clickThing(other, false)} title={tr('common.open')}>
        <ThingAvatar thing={t} size={36} />
      </button>
      <button className="block min-w-0 flex-1 text-left" onClick={() => select({ kind: 'pair', a: id, b: other })} title={tr('orgStructure.connection-edit')}>
        <span className="block text-sm font-medium">{displayName(t)}</span>
        <span className="block text-xs text-muted-foreground">{sub}</span>
        {links.map((l) => {
          // above and below are said by the heading already: only what it is there, and since when
          const order = orgOrder(doc, l)
          if (!order) return <LinkSummary key={l.id} l={l} id={id} />
          const role = wordText(doc, val(l.t, 'role').trim())
          const text = [role && (order.child === id ? tr('linkDetails.as', { name: role }) : role), formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l))].filter(Boolean).join(' · ')
          return text ? (
            <span key={l.id} className="mt-0.5 block text-xs text-muted-foreground">
              {text}
            </span>
          ) : null
        })}
      </button>
      {links.map((l) => <ThingAreas key={l.id} thing={l.t} about={tr('common.connection')} size="sm" />)}
    </div>
  )
}

/** Where an organisation sits: everything above it, from the top ("Chorverband › Stadtchor"). */
function PathAbove({ id }: { id: string }) {
  const { doc, clickThing } = useApp()
  const path = orgsAbove(doc, id).reverse()
  if (path.length < 2) return null
  return (
    <p className="flex flex-wrap items-center gap-x-1 px-3 py-2 text-xs text-muted-foreground">
      {path.map((x) => (
        <span key={x} className="flex items-center gap-1">
          <button data-person-menu={x} className="text-left hover:text-foreground hover:underline" onClick={() => clickThing(x, false)}>
            {displayName(getThing(doc, x))}
          </button>
          <ChevronRight className="size-3 shrink-0" />
        </span>
      ))}
      <span className="font-medium text-foreground">{displayName(getThing(doc, id))}</span>
    </p>
  )
}

/** Part of a chart: jump to the organisation there. */
function ChartRow({ id }: { id: string }) {
  const { doc, openOrgChart } = useApp()
  const former = useUi((u) => u.orgOptions.former)
  const chart = orgCharts(doc, former).byOrg.get(id)
  if (!chart) return null
  return (
    <button className={cn(addRowClass, 'py-2')} onClick={() => openOrgChart(id)}>
      <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-[#0a84ff] text-white">
        <Network className="size-3" bold />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block">{tr('orgStructure.view-in-chart')}</span>
        {chart.id !== id && <span className="block text-xs text-muted-foreground">{chart.root.name}</span>}
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

/**
 * An organisation's connections to other organisations: above it, below it (departments as well),
 * and any other. Those are rare: their group only shows once there is one, or while one is being
 * added ("Feld hinzufügen").
 */
export function OrgLinksGroup({ id, adding, onAdded }: { id: string; adding: boolean; onAdded: () => void }) {
  const { doc, user, select } = useApp()
  const byOther = new Map<string, Link[]>()
  for (const l of linksOf(doc, id)) {
    const other = l.from === id ? l.to : l.from
    if (kindOf(getThing(doc, other)) !== KIND.org) continue
    byOther.set(other, [...(byOther.get(other) ?? []), l])
  }
  const above: [string, Link[]][] = [], below: [string, Link[]][] = [], rest: [string, Link[]][] = []
  for (const [other, all] of byOther) {
    const links = sortByPeriod(all)
    const orders = links.map((l) => orgOrder(doc, l))
    if (orders.some((o) => o?.child === id)) above.push([other, links])
    else if (orders.some((o) => o?.parent === id)) below.push([other, links])
    else rest.push([other, links])
  }
  const name = (x: string) => displayName(getThing(doc, x))
  // departments first: they are its own parts
  const own = (x: string) => Number(!isDepartment(getThing(doc, x)))
  for (const list of [above, below, rest]) list.sort((a, b) => own(a[0]) - own(b[0]) || comparePeriods(linkPeriodKey(a[1][0]), linkPeriodKey(b[1][0])) || collator.compare(name(a[0]), name(b[0])))
  const cats = liveCategories(doc)
  const loose = cats.find((c) => c.type === 'together') ?? cats.find((c) => !c.directed && c.fromKinds.length === 1 && c.fromKinds[0] === 'org')
  const structured = cats.some((c) => c.type === 'part-of' || c.type === 'umbrella')
  // a part of this organisation, or what it is a part of: it goes where this one is
  const newOrg = (n: string) => nextTo(doc, [id], () => createThing(doc, user, KIND.org, [{ key: 'name', value: n }]))
  // straight to the connection: what it is ("Landesverband") and since when
  const add = (connect: (other: string) => unknown) => ({
    kinds: [KIND.org],
    onPick: (other: string) => {
      connect(other)
      select({ kind: 'pair', a: id, b: other })
    },
    onCreate: (n: string) => {
      const other = newOrg(n)
      connect(other)
      select({ kind: 'pair', a: id, b: other })
    },
  })
  const read = useReadOnly(), inChart = !!orgCharts(doc, useUi.getState().orgOptions.former).byOrg.get(id)
  return (
    <>
      {(!read || inChart || above.length > 0) && <Group help="org-charts" title={tr('common.belongs-to')}>
        <ChartRow id={id} />
        <PathAbove id={id} />
        {above.map(([other, links]) => (
          <OrgRow key={other} id={id} other={other} links={links} />
        ))}
        {structured && <PersonPicker label={tr('orgStructure.umbrella-add')} exclude={[id, ...orgsBelow(doc, id), ...above.map((x) => x[0])]} {...add((other) => addPartOf(doc, user, id, other))} />}
      </Group>}
      {(!read || below.length > 0) && <Group title={tr('orgStructure.parts-n', { n: below.length })}>
        {below.map(([other, links]) => (
          <OrgRow key={other} id={id} other={other} links={links} />
        ))}
        {structured && <PersonPicker label={tr('orgStructure.part-add')} exclude={[id, ...orgsAbove(doc, id), ...below.map((x) => x[0])]} {...add((other) => addPartOf(doc, user, other, id))} />}
      </Group>}
      {(rest.length > 0 || adding) && (
        <div ref={(el) => void (adding && el?.scrollIntoView({ block: 'nearest' }))}>
          <Group title={tr('orgStructure.other-connections')}>
            {rest.map(([other, links]) => (
              <OrgRow key={other} id={id} other={other} links={links} />
            ))}
            {loose && (
              <PersonPicker
                key={String(adding)}
                defaultOpen={adding}
                onClose={onAdded}
                label={tr('common.connection-add')}
                exclude={[id, ...byOther.keys()]}
                {...add((other) => linksBetween(doc, id, other).length || addLink(doc, user, id, other, loose.id))}
              />
            )}
          </Group>
        </div>
      )}
    </>
  )
}

/**
 * For a person connected to a sub-organisation: the organisations above it, each connected with
 * one tap (same kind and period). Only offered, never done silently.
 */
export function ParentMemberships({ person, org }: { person: string; org: string }) {
  const { doc, user, select } = useApp()
  const l = membershipIn(doc, person, org)
  if (!l || kindOf(getThing(doc, person)) !== KIND.person || kindOf(getThing(doc, org)) !== KIND.org) return null
  const parents = parentMemberships(doc, person, org)
  if (!parents.length) return null
  const who = val(getThing(doc, person), 'givenName') || displayName(getThing(doc, person))
  const missing = parents.filter((p) => !p.l)
  const sentence = (x: Link, other: string) => catSentence(categoryOf(doc, x.category), linkEnded(x), who, displayName(getThing(doc, other)), (x.from === person) === (x.dir === 'ab') ? 'ab' : 'ba')
  const period = formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l))
  return (
    <Group title={tr('orgStructure.also-above')}>
      {parents.map((p) =>
        p.l ? (
          <button key={p.id} className={addRowClass} onClick={() => select({ kind: 'pair', a: person, b: p.id })}>
            <Check className="size-5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 text-muted-foreground">{sentence(p.l, p.id)}</span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ) : (
          <button key={p.id} className={addRowClass} onClick={() => copyMembership(doc, user, l, person, p.id)}>
            <AddRowContent label={catSentence(categoryOf(doc, l.category), linkEnded(l), who, displayName(getThing(doc, p.id)), 'ab')} />
          </button>
        ),
      )}
      {missing.length > 1 && (
        <button className={cn(addRowClass, 'font-medium text-primary')} onClick={() => doc.transact(() => missing.forEach((p) => copyMembership(doc, user, l, person, p.id)))}>
          {tr('orgStructure.add-all', { n: missing.length })}
        </button>
      )}
      {missing.length > 0 && period && <p className="px-3 py-2 text-xs text-muted-foreground">{tr('orgStructure.same-period', { period })}</p>}
    </Group>
  )
}

/** Once an organisation is dissolved: ask whether those still connected to it stopped on the same day. */
export function DissolvedRoles({ id }: { id: string }) {
  const { doc, user, select } = useApp()
  const [left, setLeft] = useState(false)
  const open = openAfterDissolved(doc, id)
  if (!open || left) return null
  const { date, links } = open
  const day = formatApproxDate(parseDateParts(propValue(date)), parseApprox(String(date.get('approx') ?? ''), -1))
  return (
    <Group help="org-charts" title={tr('orgStructure.end-roles')}>
      <p className="px-3 py-2.5 text-sm">
        {tr('orgStructure.end-roles-about', { id: displayName(getThing(doc, id)), day, x: links.length === 1 ? tr('orgStructure.one-role-runs') : tr('orgStructure.n-roles-run', { n: links.length }) })}
      </p>
      {links.map(({ l, person }) => (
        <div key={l.id} data-person-menu={person} className="flex items-center gap-3 px-3 py-2">
          <ThingAvatar thing={getThing(doc, person)} size={32} />
          <button className="min-w-0 flex-1 text-left" onClick={() => select({ kind: 'pair', a: person, b: id })} title={tr('orgStructure.connection-edit')}>
            <span className="block text-sm font-medium">{displayName(getThing(doc, person))}</span>
            <span className="block text-xs text-muted-foreground">{[categoryOf(doc, l.category).label, wordText(doc, val(l.t, 'role').trim())].filter(Boolean).join(' · ')}</span>
          </button>
          <Button size="sm" variant="secondary" onClick={() => endOnDissolved(doc, user, date, [l])}>
            {tr('orgStructure.end')}
          </Button>
        </div>
      ))}
      <div className="flex flex-wrap justify-end gap-2 px-3 py-2.5">
        <Button size="sm" variant="ghost" onClick={() => setLeft(true)}>
          {tr('orgStructure.leave')}
        </Button>
        <Button size="sm" onClick={() => endOnDissolved(doc, user, date, links.map((x) => x.l))}>
          {tr('orgStructure.end-same-day', { n: links.length })}
        </Button>
      </div>
    </Group>
  )
}
