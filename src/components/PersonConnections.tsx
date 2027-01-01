import { tr } from '@/i18n'
import { Tree, Users } from '@/components/icons'
import { MoreRow } from '@/components/ListRow'
import { useState } from 'react'
import type * as Y from 'yjs'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { FAMILY_FIRST, familyOrder, firstOf, firstOthers, tiesOf, whyOf, type Kin, type Tie, type Why } from '@/model/closest'
import { generationName, personInTree } from '@/model/familyTree'
import { aboutThing } from '@/model/listFind'
import { useAlsoOn } from '@/model/mediaMany'
import { mediaWith } from '@/model/mediaStore'
import { matters } from '@/model/matters'
import { categoryOf, collator, dateVal, getThing, linkLabel, linkPeriodKey, personSubInfo, resolveWho, val, shortName } from '@/model/ops'
import { comparePeriods, totalSpan } from '@/model/period'
import { byTogether, sortPeople, togetherWith } from '@/model/together'
import { wordText } from '@/model/words'
import { useUi } from '@/state/ui'
import { ConnectionAddDialog } from './ConnectionAdd'
import { ThingAreas } from './AreaPicker'
import { AddRow, useReadOnly } from './Grouped'
import { LinkSummary } from './LinkSummary'
import { FindGroup } from './ListFind'
import { LinkMark } from './Mark'
import { PeopleSortButton } from './SortButton'
import { ThingAvatar } from './ThingAvatar'

const WHY: Partial<Record<Why, string>> = { me: tr('closest.me'), newest: tr('closest.newest'), oldest: tr('closest.oldest') }

/**
 * Somebody a person or an organisation (`id`) is connected with, like in the contact list: picture, name, kind of
 * connection, role and period. The picture opens them, the rest the connection. `why`: what brought them to the top.
 */
export function ConnectionRow({ id, tie: { other, links, name }, why }: { id: string; tie: Tie; why?: Why }) {
  const { doc, select, clickThing } = useApp()
  const ot = getThing(doc, other)
  const sub = personSubInfo(doc, other, ot)
  const open = () => select({ kind: 'pair', a: id, b: other })
  const span = links.length > 1 ? totalSpan(links.map((l) => ({ start: dateVal(l.t, 'start'), end: dateVal(l.t, 'end') }))) : ''
  return (
    <div data-person-menu={other} className={cn('flex gap-3 px-3 py-2 hover:bg-muted/50', links.length === 1 && 'items-center')}>
      <button className="h-fit shrink-0 transition hover:scale-110" onClick={() => clickThing(other, false)} title={tr('common.open')}>
        <ThingAvatar thing={ot} size={36} />
      </button>
      <div className="min-w-0 flex-1">
        <button className="block w-full min-w-0 text-left" onClick={open}>
          <span className="flex items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
            {why && WHY[why] && <span className="shrink-0 text-2xs text-muted-foreground">{WHY[why]}</span>}
          </span>
          {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
          {links.length === 1 ? <LinkSummary l={links[0]} id={id} /> : span && <span className="block truncate text-xs text-muted-foreground">{span}</span>}
        </button>
        {links.length > 1 && (
          // several connections to one person: a small timeline, each dot in its connection's colour
          <ol className="mt-1.5">
            {links.map((l, i) => (
              <li key={l.id} className="relative pb-2 pl-4 last:pb-0">
                <LinkMark c={{ color: categoryOf(doc, l.category).color, icon: '' }} className="absolute top-2 left-0 size-2" />
                {i < links.length - 1 && <span className="absolute top-[18px] bottom-0 left-[3.5px] w-px bg-border" />}
                <span className="flex items-center gap-2">
                  <button className="block min-w-0 flex-1 text-left" onClick={open}>
                    <LinkSummary l={l} id={id} dot={false} />
                  </button>
                  <ThingAreas thing={l.t} about={tr('common.connection')} size="sm" />
                </span>
              </li>
            ))}
          </ol>
        )}
      </div>
      {links.length === 1 && <ThingAreas thing={links[0].t} about={tr('common.connection')} size="sm" />}
    </div>
  )
}

/** What the search of a list of connections goes by: who it is, the kinds of connection and the roles. */
export function useAboutTie(id: string) {
  const { doc } = useApp()
  return (x: Tie) => {
    const it = aboutThing(doc, x.other)
    const kinds = x.links.map((l) => linkLabel(categoryOf(doc, l.category), l, id))
    return { text: [it.text, ...kinds.map((k) => k.text), ...x.links.map((l) => wordText(doc, val(l.t, 'role')))].join('\n'), facets: [...kinds.map((k) => ({ of: 'links', key: k.text, label: k.text, color: k.color })), ...it.facets] }
  }
}

/** The first names of a few, for what a line leads to. */
const names = (doc: Y.Doc, ids: string[]) => ids.slice(0, 8).map((x) => shortName(doc, x)).join(', ')

/**
 * The people a person is connected with, in two short lists: the family, with the family tree for everybody in it,
 * and friends with everybody else, of whom the first few stand there until all are asked for (model/closest.ts).
 */
export function PersonConnections({ id }: { id: string }) {
  const { doc, user } = useApp()
  const { family, others } = tiesOf(doc, id)
  // whom they have most to do with, and a little who matters to you now
  const closer = byTogether(doc, id, togetherWith(doc, id, mediaWith(doc, id), useAlsoOn(doc, id)), [...family, ...others].map((t) => t.other), matters(doc, resolveWho(doc, user)).of)
  return (
    <>
      <FamilyGroup id={id} family={family} closer={closer} />
      <FriendsGroup key={id} id={id} others={others} closer={closer} />
    </>
  )
}

type Closer = (a: string, b: string) => number

function FamilyGroup({ id, family, closer }: { id: string; family: (Tie & { kin: Kin })[]; closer: Closer }) {
  const { doc, user, openTree } = useApp()
  const [adding, setAdding] = useState(false)
  const read = useReadOnly(), about = useAboutTie(id)
  const inTree = personInTree(doc, id, useUi((u) => u.treeOptions))
  const all = familyOrder(family, user, closer)
  if (read && !all.length && !inTree) return null
  // without a tree to look at, all of them stand here
  const first = inTree ? firstOf(all, FAMILY_FIRST) : all
  const rest = all.slice(first.length).map((t) => t.other)
  return (
    <FindGroup help="family" title={tr('common.family')} least={FAMILY_FIRST + 2} items={all} about={about} rows={(found, finding) => (<>
      {(finding ? found : first).map((t) => <ConnectionRow key={t.other} id={id} tie={t} why={t.other === user ? 'me' : undefined} />)}
      {!finding && inTree && (
        <MoreRow
          icon={<Tree />}
          title={tr('thing.view-in-tree')}
          sub={rest.length ? names(doc, rest) : [inTree.family.name, inTree.generations > 1 && tr('treeScene.generation-n', { gen: generationName(inTree.gen) })].filter(Boolean).join(' · ')}
          onClick={() => openTree(id)}
        />
      )}
    </>)}>
      <AddRow label={tr('connectionAdd.family-title')} onClick={() => setAdding(true)} />
      <ConnectionAddDialog family ends={[id, ['person']]} open={adding} onOpenChange={setAdding} />
    </FindGroup>
  )
}

function FriendsGroup({ id, others, closer }: { id: string; others: Tie[]; closer: Closer }) {
  const { doc, user } = useApp()
  const [adding, setAdding] = useState(false), [open, setOpen] = useState(false)
  const read = useReadOnly(), about = useAboutTie(id)
  const sort = useUi((u) => u.connectionSort)
  // you first, then whom they have most to do with; the same much: newest connection first (ongoing on top), undated ones after, then by name
  const byCloseness = [...others].sort((a, b) => Number(b.other === user) - Number(a.other === user) || closer(a.other, b.other) || comparePeriods(linkPeriodKey(a.links[0]), linkPeriodKey(b.links[0])) || collator.compare(a.name, b.name))
  if (read && !others.length) return null
  const first = firstOthers(doc, byCloseness, user), few = first.length === others.length
  const all = sortPeople(byCloseness, sort, (t) => t.name)
  const shown = new Set(first.map((x) => x.tie))
  return (
    <FindGroup help="connections" title={tr('closest.others-title')} sort={(open || few) && others.length > 1 && <PeopleSortButton list="connectionSort" />} items={all} about={about} rows={(found, finding) => (<>
      {finding || open || few
        ? found.map((t) => <ConnectionRow key={t.other} id={id} tie={t} why={whyOf(doc, t, user)} />)
        : first.map(({ tie, why }) => <ConnectionRow key={tie.other} id={id} tie={tie} why={why} />)}
      {!finding && !few && !open && <MoreRow down icon={<Users />} title={tr('common.show-all-n', { n: others.length })} sub={names(doc, byCloseness.filter((t) => !shown.has(t)).map((t) => t.other))} onClick={() => setOpen(true)} />}
      {!finding && !few && open && (
        <button className="w-full px-3 py-2.5 text-center text-sm text-primary hover:bg-muted/50" onClick={() => setOpen(false)}>
          {tr('common.show-less')}
        </button>
      )}
    </>)}>
      <AddRow label={tr('closest.others-add')} onClick={() => setAdding(true)} />
      <ConnectionAddDialog ends={[id, ['person']]} open={adding} onOpenChange={setAdding} />
    </FindGroup>
  )
}
