import { tr } from '@/i18n'
import { trx } from '@/i18n/rich'
import { Notice } from '@/components/Notice'
import { ListRow, RowText } from '@/components/ListRow'
import { ChevronDown, ChevronRight, ChevronUp, ListPlus, Merge, Trash, X } from '@/components/icons'
import { Fragment, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import {
  addDefaultLink,
  addProp,
  categoryFits,
  categoryOf,
  catSentence,
  connectAll,
  defaultDir,
  dirRelative,
  displayName,
  type EndKind,
  endKindOf,
  fitDir,
  fittingCategories,
  getThing,
  isDepartment,
  kindOf,
  type Link,
  linkEnded,
  linksBetween,
  linkNick,
  setLinkNick,
  liveLinks,
  memoDoc,
  mergeThings,
  personSubInfo,
  propsOf,
  propValue,
  setLinkCategory,
  setLinkDir,
  setVal,
  softDeleteThing,
  UNSET_CATEGORY,
  val,
} from '@/model/ops'
import { KIND, type Direction, type YThing } from '@/model/schema'
import { orgOrder } from '@/model/orgTree'
import { adjacency, shortestPath } from '@/model/stats'
import { Segmented } from './calendar/segmented'
import { CategoryPicker } from './Categories'
import { CoupleChildren } from './CoupleChildren'
import { DirectionArrow, DirectionRow } from './ConnectionDialog'
import { NoteRow } from './Fields'
import { LinkDetailRows } from './LinkDetails'
import { NicknameField } from './NicknameField'
import { AddRow, Group, RemoveButton } from './Grouped'
import { AvatarCluster, BulkEditDialog } from './BulkEdit'
import { KinshipInfo } from './KinshipInfo'
import { ParentMemberships } from './OrgStructure'
import { FactsSection } from './facts/FactsGroup'
import { ThingAvatar } from './ThingAvatar'
import { Markdown } from './Markdown'
import { pairId, UsageFooter } from './Usage'

const shortName = (t: YThing | undefined) => (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)

/** One connection of a pair; `single`: it is the only one, so its arrow sits between the big pictures on top. */
function LinkCard({ l, a, b, aName, bName, single }: { l: Link; a: string; b: string; aName: string; bName: string; single?: boolean }) {
  const { doc, user } = useApp()
  const cat = categoryOf(doc, l.category)
  const dir = dirRelative(l, a)
  const note = propsOf(l.t, 'note')[0]
  const ka = endKindOf(getThing(doc, a)), kb = endKindOf(getThing(doc, b))
  const past = linkEnded(l)
  // one organisation below another: a department of it, or one of its own
  const order = orgOrder(doc, l)
  const lower = order && getThing(doc, order.child)
  const sentence = (d: Direction) => catSentence(cat, past, aName, bName, d)
  return (
    <Group>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <RemoveButton title={tr('connectionEditor.remove')} onClick={() => softDeleteThing(doc, user, l.id)} />
        <CategoryPicker className="min-w-0 flex-1" ends={[ka, kb]} value={l.category} onChange={(id) => setLinkCategory(doc, user, l, id)} />
      </div>
      {!single && (
        <DirectionRow
          a={aName}
          b={bName}
          avatarA={<ThingAvatar thing={getThing(doc, a)} size={28} />}
          avatarB={<ThingAvatar thing={getThing(doc, b)} size={28} />}
          cat={cat}
          value={dir}
          allowed={categoryFits(cat, ka, kb)}
          onChange={(d) => setLinkDir(doc, user, l, a, d)}
        />
      )}
      <p className="px-3 py-2 text-sm text-muted-foreground">{l.category === UNSET_CATEGORY ? tr('connectionEditor.kind-open', { aName, bName }) : sentence(dir)}</p>
      {lower && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
          <span>{tr('connectionEditor.lower-is', { lower: displayName(lower) })}</span>
          <Segmented
            fit
            label={tr('common.type')}
            value={isDepartment(lower) ? 'department' : ''}
            onChange={(v) => setVal(doc, user, lower, 'orgKind', v)}
            options={[
              { value: '', label: tr('connectionEditor.independent') },
              { value: 'department', label: tr('connectionEditor.a-department') },
            ]}
          />
        </div>
      )}
      <LinkDetailRows l={l} target={ka === 'org' && kb === 'org' ? 'orgs' : kb === 'org' || ka === 'org' ? 'org' : 'person'} />
      {([[a, ka, aName], [b, kb, bName]] as const).map(
        ([id, kind, name]) =>
          kind === 'person' && (
            <div key={id} className="flex items-center gap-3 px-3 py-1.5">
              <span className="w-14 shrink-0 truncate text-sm text-muted-foreground">{name}</span>
              <NicknameField className="flex-1" who={id} nick={linkNick(doc, l, id)} onChange={(as) => setLinkNick(doc, user, l, id, as)} />
            </div>
          ),
      )}
      {note && typeof note[1].get('value') === 'object' ? (
        <NoteRow thing={l.t} propId={note[0]} prop={note[1]} removable={false} placeholder={tr('common.comment-connection-example')} />
      ) : (
        <AddRow
          label={note ? <span className="min-w-0 whitespace-pre-wrap">{tr('connectionEditor.comment-label')} <Markdown text={propValue(note[1])} /></span> : tr('connectionEditor.comment-add')}
          onClick={() => addProp(doc, user, l.t, 'note', { value: note ? propValue(note[1]) : '', text: true })}
        />
      )}
    </Group>
  )
}

/** The arrow of the only connection of a pair, between the two big pictures. */
function SingleArrow({ l, a, b, aName, bName }: { l: Link; a: string; b: string; aName: string; bName: string }) {
  const { doc, user } = useApp()
  const cat = categoryOf(doc, l.category)
  return (
    <DirectionArrow
      large
      cat={cat}
      value={dirRelative(l, a)}
      allowed={categoryFits(cat, endKindOf(getThing(doc, a)), endKindOf(getThing(doc, b)))}
      names={[aName, bName]}
      onChange={(d) => setLinkDir(doc, user, l, a, d)}
    />
  )
}

export function ConnectionEditor({ a, b }: { a: string; b: string }) {
  const { doc, user, select, clickThing } = useApp()
  const ta = getThing(doc, a), tb = getThing(doc, b)
  // show the person first when one side is an organisation ("Anna arbeitet bei Firma"), and the
  // lower one first when both are ("Volt Berlin gehört zu Volt Deutschland")
  if (kindOf(ta) === KIND.org && linksBetween(doc, a, b).some((l) => orgOrder(doc, l)?.parent === a) && !linksBetween(doc, a, b).some((l) => orgOrder(doc, l)?.child === a)) return <ConnectionEditor a={b} b={a} />
  if (kindOf(ta) === KIND.org && kindOf(tb) !== KIND.org) return <ConnectionEditor a={b} b={a} />
  // stable order (not by date), so a card does not jump away while its dates are typed
  const links = linksBetween(doc, a, b)
  const aName = shortName(ta), bName = shortName(tb)
  const single = links.length === 1 ? links[0] : undefined

  return (
    <div className="pb-8">
      <div className="flex items-center justify-center gap-2 px-4 pt-2 pb-4">
        {[a, b].map((pid, i) => (
          <Fragment key={pid}>
            {i === 1 && single && <SingleArrow l={single} a={a} b={b} aName={aName} bName={bName} />}
            <button data-person-menu={pid} className="flex w-28 flex-col items-center gap-1.5 rounded-xl p-1 text-center transition hover:scale-105 hover:bg-black/5 dark:hover:bg-white/10" title={tr('common.open')} onClick={() => clickThing(pid, false)}>
              <ThingAvatar thing={getThing(doc, pid)} size={64} />
              <span className="line-clamp-2 text-sm font-medium">{displayName(getThing(doc, pid))}</span>
            </button>
          </Fragment>
        ))}
      </div>
      <KinshipInfo a={a} b={b} />
      {links.map((l) => (
        <LinkCard key={l.id} l={l} a={a} b={b} aName={aName} bName={bName} single={!!single} />
      ))}
      <Group>
        <AddRow
          label={tr('connectionEditor.add')}
          onClick={() => addDefaultLink(doc, user, a, b)}
        />
      </Group>
      <FactsSection on={[a, b]} />
      <CoupleChildren a={a} b={b} />
      <ParentMemberships person={a} org={b} />
      {links.length > 0 && (
        <div className="flex justify-center">
          <Button
            variant="ghost"
            size="sm"
            className="text-destructive"
            onClick={() => {
              for (const l of links) softDeleteThing(doc, user, l.id)
              select({ kind: 'none' })
            }}
          >
            <Trash /> {tr('connectionEditor.delete-all')}
          </Button>
        </div>
      )}
      <UsageFooter id={pairId(a, b)} stamps={single?.t} changes={links.map((l) => l.id)} className="mt-3" />
    </div>
  )
}

/** How two people are connected: the shortest chain of contacts between them. */
function PathInfo({ a, b }: { a: string; b: string }) {
  const { doc, clickThing } = useApp()
  const adj = memoDoc(doc, 'adjacency', { links: true }, () => adjacency(liveLinks(doc).map((l) => ({ a: l.from, b: l.to }))))
  const path = shortestPath(adj, a, b)
  return (
    <Group title={tr('connectionEditor.way-between')}>
      <div className="px-3 py-2.5 text-sm">
        {!path ? (
          <span className="text-muted-foreground">{tr('connectionEditor.no-way')}</span>
        ) : (
          <>
            <span className="text-muted-foreground">{path.length - 1 === 1 ? tr('connectionEditor.direct') : tr('connectionEditor.n-steps', { x: path.length - 1 })}</span>
            {path.length > 2 &&
              path.map((id, i) => (
                <span key={id}>
                  {i > 0 && <span className="text-muted-foreground"> → </span>}
                  <button data-person-menu={id} className="font-medium hover:underline" onClick={() => clickThing(id, false)}>
                    {displayName(getThing(doc, id))}
                  </button>
                </span>
              ))}
          </>
        )}
      </div>
    </Group>
  )
}

const MERGE_KEYS: Record<string, string> = { givenName: tr('common.first-name'), familyName: tr('common.last-name'), nickname: tr('common.nickname'), date: tr('common.date'), org: tr('common.company'), name: tr('common.name') }

/** Panel for 2+ selected entries: connect them, or merge them into one. */
export function MultiPanel({ ids }: { ids: string[] }) {
  const { doc, user, select, clickThing, picked, clearPicked } = useApp()
  const [listOpen, setListOpen] = useState(false)
  // shown from the chosen people (Auswahl): once connected or merged, the choice is done
  const fromPicked = ids.every((id) => picked.includes(id))
  const done = () => fromPicked && clearPicked()
  const things = ids.map((id) => getThing(doc, id))
  const hasOrg = things.some((t) => kindOf(t) === KIND.org)
  const sameKind = new Set(things.map(kindOf)).size === 1
  // an organisation pair is always shown "person → org"
  const ordered = ids.length === 2 && kindOf(things[0]) === KIND.org && kindOf(things[1]) !== KIND.org ? [ids[1], ids[0]] : ids
  const ends: [EndKind, EndKind] = [endKindOf(getThing(doc, ordered[0])), hasOrg ? 'org' : 'person']
  const [category, setCategory] = useState(() => (hasOrg ? (fittingCategories(doc, ends[0], ends[1])[0]?.id ?? 'knows') : UNSET_CATEGORY))
  const cat = categoryOf(doc, category)
  const allowed = categoryFits(cat, ends[0], ends[1])
  const [dirChoice, setDir] = useState<Direction>(() => defaultDir(cat, ends[0], ends[1]))
  const dir = fitDir(cat, dirChoice, allowed)
  const [merging, setMerging] = useState(false)
  const [bulk, setBulk] = useState(false)
  const unpick = () => (fromPicked ? clearPicked() : select({ kind: 'none' }))
  const pairs = (ids.length * (ids.length - 1)) / 2
  const two = ids.length === 2
  const oldest = [...ids].sort((x, y) => ((getThing(doc, x)?.get('createdAt') as number) ?? 0) - ((getThing(doc, y)?.get('createdAt') as number) ?? 0))[0]
  const conflicts = new Set<string>()
  if (merging) {
    const seen = new Map<string, Set<string>>()
    for (const t of things)
      for (const [, p] of propsOf(t)) {
        const key = p.get('key') as string
        const v = propValue(p).trim().toLowerCase()
        if (!v || !MERGE_KEYS[key]) continue
        const k = `${key}|${p.get('label') ?? ''}`
        seen.set(k, new Set([...(seen.get(k) ?? []), v]))
      }
    for (const [k, vals] of seen) if (vals.size > 1) conflicts.add(MERGE_KEYS[k.split('|')[0]])
  }
  const nameOf = (i: number) => shortName(getThing(doc, ordered[i]))
  const sentence = (d: Direction) => catSentence(cat, false, nameOf(0), nameOf(1), d)

  return (
    <div className="pb-8">
      <div className="px-3 pt-1 pb-3">
        <Button variant="destructive" className="w-full bg-red-600 text-white hover:bg-red-700 dark:bg-red-600 dark:hover:bg-red-700" onClick={unpick}>
          <X /> {tr('common.clear-selection')}
        </Button>
      </div>
      {/* pictures, count and names are one button: it folds out the list of everyone chosen */}
      <div className="px-3 pb-4">
        <button
          className="w-full rounded-2xl px-2 pt-2 pb-3 text-center transition hover:bg-black/5 active:opacity-80 dark:hover:bg-white/10"
          aria-expanded={listOpen}
          title={listOpen ? tr('connectionEditor.list-collapse') : tr('connectionEditor.list-show-all')}
          onClick={() => setListOpen(!listOpen)}
        >
          <AvatarCluster ids={ids} />
          <span className="mt-2 flex items-center justify-center gap-1 text-lg font-semibold">
            {tr('common.n-selected', { n: ids.length })}
            <ChevronDown className={cn('size-4 text-muted-foreground transition-transform', listOpen && 'rotate-180')} />
          </span>
          <span className="line-clamp-2 text-sm text-muted-foreground">{things.map(shortName).join(', ')}</span>
        </button>
      </div>
      {listOpen && (
        <div className="animate-in duration-200 fade-in-0 slide-in-from-top-2">
          <Group>
            {ids.map((id) => {
              const t = getThing(doc, id)
              const sub = kindOf(t) === KIND.org ? tr('common.org') : personSubInfo(doc, id, t)
              return (
                <ListRow key={id} data-person-menu={id} onClick={() => clickThing(id, false)}>
                  <ThingAvatar thing={t} size={36} />
                  <RowText title={displayName(t)} sub={sub} />
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </ListRow>
              )
            })}
            <button className="flex w-full items-center justify-center gap-1 px-3 py-2.5 text-sm font-medium text-primary hover:bg-muted/50" onClick={() => setListOpen(false)}>
              <ChevronUp className="size-4" /> {tr('common.collapse')}
            </button>
          </Group>
        </div>
      )}

      {two && <KinshipInfo a={ids[0]} b={ids[1]} />}
      {!hasOrg && (
        <Group title={tr('connectionEditor.edit-together')}>
          <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('connectionEditor.edit-together-about', { n: ids.length })}</p>
          <div className="px-3 py-2.5">
            <Button variant="secondary" className="w-full" onClick={() => setBulk(true)}>
              <ListPlus /> {tr('connectionEditor.add-to-all')}
            </Button>
          </div>
        </Group>
      )}

      {two && <PathInfo a={ids[0]} b={ids[1]} />}

      <Group title={tr('connectionEditor.connect')}>
        <div className="flex items-center gap-2 px-3 py-2.5">
          <CategoryPicker className="min-w-0 flex-1" ends={ends} value={category} onChange={setCategory} />
        </div>
        {two && (
          <DirectionRow
            a={nameOf(0)}
            b={nameOf(1)}
            avatarA={<ThingAvatar thing={getThing(doc, ordered[0])} size={28} />}
            avatarB={<ThingAvatar thing={getThing(doc, ordered[1])} size={28} />}
            cat={cat}
            value={dir}
            allowed={allowed}
            onChange={setDir}
          />
        )}
        <p className="px-3 py-2 text-sm text-muted-foreground">{two ? sentence(dir) : tr(cat.directed ? 'connectionEditor.connect-pairs-mutual' : 'connectionEditor.connect-pairs', { pairs, label: cat.label })}</p>
        <div className="px-3 py-2.5">
          <Button
            className="w-full"
            onClick={() => {
              connectAll(doc, user, ordered, category, two ? dir : 'both')
              done()
              select(two ? { kind: 'pair', a: ordered[0], b: ordered[1] } : { kind: 'none' })
            }}
          >
            {tr('connectionEditor.connect')}
          </Button>
        </div>
      </Group>

      {sameKind && (
        <Group title={tr('common.merge')}>
          <p className="px-3 py-2.5 text-sm text-muted-foreground">{tr('connectionEditor.merge-about')}</p>
          <div className="px-3 py-2.5">
            <Button variant="secondary" className="w-full" onClick={() => setMerging(true)}>
              <Merge /> {tr('connectionEditor.merge-into-one')}
            </Button>
          </div>
        </Group>
      )}

      <BulkEditDialog ids={ids} open={bulk} onOpenChange={setBulk} />
      <Dialog open={merging} onOpenChange={setMerging}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{tr('connectionEditor.merge-confirm')}</DialogTitle>
            <DialogDescription>
              {trx('connectionEditor.merge-target', { x: <b>{displayName(getThing(doc, oldest))}</b> })}
            </DialogDescription>
          </DialogHeader>
          {conflicts.size > 0 ? (
            <Notice>
              {tr('connectionEditor.merge-differences', { x: [...conflicts].join(', ') })}
            </Notice>
          ) : (
            <p className="text-sm text-muted-foreground">{tr('connectionEditor.merge-no-differences')}</p>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setMerging(false)}>
              {tr('common.cancel')}
            </Button>
            <Button
              onClick={() => {
                const into = mergeThings(doc, user, ids)
                setMerging(false)
                done()
                select({ kind: 'things', ids: [into] })
              }}
            >
              {tr('common.merge')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
