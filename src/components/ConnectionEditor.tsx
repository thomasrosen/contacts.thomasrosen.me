import { ChevronDown, ChevronRight, ChevronUp, ListPlus, Merge, Trash2, X } from 'lucide-react'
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
import { CategoryPicker } from './Categories'
import { CoupleChildren } from './CoupleChildren'
import { DirectionArrow, DirectionRow } from './ConnectionDialog'
import { NoteRow } from './Fields'
import { LinkDetailRows } from './LinkDetails'
import { NicknameField } from './NicknameField'
import { AddRow, Group, RemoveButton } from './Grouped'
import { AvatarCluster, BulkEditDialog } from './BulkEdit'
import { KinshipInfo } from './KinshipInfo'
import { Choice } from './OrgDetails'
import { ParentMemberships } from './OrgStructure'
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
        <RemoveButton title="Beziehung entfernen" onClick={() => softDeleteThing(doc, user, l.id)} />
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
      <p className="px-3 py-2 text-sm text-muted-foreground">{l.category === UNSET_CATEGORY ? `${aName} und ${bName} sind verbunden. Solange die Art offen ist, zählt das z. B. nicht im Stammbaum.` : sentence(dir)}</p>
      {lower && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm">
          <span>{displayName(lower)} ist</span>
          <Choice
            label="Art"
            value={isDepartment(lower) ? 'department' : ''}
            onChange={(v) => setVal(doc, user, lower, 'orgKind', v)}
            options={[
              ['', 'eigenständig'],
              ['department', 'eine Abteilung'],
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
        <NoteRow thing={l.t} propId={note[0]} prop={note[1]} removable={false} placeholder="Kommentar, z. B. wobei, woher, …" />
      ) : (
        <AddRow
          label={note ? <span className="min-w-0 whitespace-pre-wrap">Kommentar: <Markdown text={propValue(note[1])} /></span> : 'Kommentar hinzufügen'}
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
            <button data-person-menu={pid} className="flex w-28 flex-col items-center gap-1.5 rounded-xl p-1 text-center transition hover:scale-105 hover:bg-black/5 dark:hover:bg-white/10" title="Öffnen" onClick={() => clickThing(pid, false)}>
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
          label="Beziehung hinzufügen"
          onClick={() => addDefaultLink(doc, user, a, b)}
        />
      </Group>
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
            <Trash2 /> Alle Beziehungen löschen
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
    <Group title="Weg zwischen den beiden">
      <div className="px-3 py-2.5 text-sm">
        {!path ? (
          <span className="text-muted-foreground">Keine Verbindung über andere Kontakte.</span>
        ) : (
          <>
            <span className="text-muted-foreground">{path.length - 1 === 1 ? 'Direkt verbunden' : `${path.length - 1} Schritte: `}</span>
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

const MERGE_KEYS: Record<string, string> = { givenName: 'Vorname', familyName: 'Nachname', nickname: 'Spitzname', date: 'Datum', org: 'Firma', name: 'Name' }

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
          <X /> Auswahl aufheben
        </Button>
      </div>
      {/* pictures, count and names are one button: it folds out the list of everyone chosen */}
      <div className="px-3 pb-4">
        <button
          className="w-full rounded-2xl px-2 pt-2 pb-3 text-center transition hover:bg-black/5 active:opacity-80 dark:hover:bg-white/10"
          aria-expanded={listOpen}
          title={listOpen ? 'Liste einklappen' : 'Alle Ausgewählten anzeigen'}
          onClick={() => setListOpen(!listOpen)}
        >
          <AvatarCluster ids={ids} />
          <span className="mt-2 flex items-center justify-center gap-1 text-lg font-semibold">
            {ids.length} ausgewählt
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
              const sub = kindOf(t) === KIND.org ? 'Organisation' : personSubInfo(doc, id, t)
              return (
                <button key={id} data-person-menu={id} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-muted/50" onClick={() => clickThing(id, false)}>
                  <ThingAvatar thing={t} size={36} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{displayName(t)}</span>
                    {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              )
            })}
            <button className="flex w-full items-center justify-center gap-1 px-3 py-2.5 text-sm font-medium text-primary hover:bg-muted/50" onClick={() => setListOpen(false)}>
              <ChevronUp className="size-4" /> Einklappen
            </button>
          </Group>
        </div>
      )}

      {two && <KinshipInfo a={ids[0]} b={ids[1]} />}
      {!hasOrg && (
        <Group title="Gemeinsam bearbeiten">
          <p className="px-3 py-2.5 text-sm text-muted-foreground">Orte, Sprachen oder Organisationen bei allen {ids.length} hinzufügen.</p>
          <div className="px-3 py-2.5">
            <Button variant="secondary" className="w-full" onClick={() => setBulk(true)}>
              <ListPlus /> Bei allen hinzufügen…
            </Button>
          </div>
        </Group>
      )}

      {two && <PathInfo a={ids[0]} b={ids[1]} />}

      <Group title="Verbinden">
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
        <p className="px-3 py-2 text-sm text-muted-foreground">{two ? sentence(dir) : `Alle ${pairs} Paare: „${cat.label}“${cat.directed ? ', gegenseitig' : ''}`}</p>
        <div className="px-3 py-2.5">
          <Button
            className="w-full"
            onClick={() => {
              connectAll(doc, user, ordered, category, two ? dir : 'both')
              done()
              select(two ? { kind: 'pair', a: ordered[0], b: ordered[1] } : { kind: 'none' })
            }}
          >
            Verbinden
          </Button>
        </div>
      </Group>

      {sameKind && (
        <Group title="Zusammenführen">
          <p className="px-3 py-2.5 text-sm text-muted-foreground">Für doppelt angelegte Einträge. Alle Angaben, Fotos und Verbindungen landen in einem.</p>
          <div className="px-3 py-2.5">
            <Button variant="secondary" className="w-full" onClick={() => setMerging(true)}>
              <Merge /> Zu einem Eintrag zusammenführen
            </Button>
          </div>
        </Group>
      )}

      <BulkEditDialog ids={ids} open={bulk} onOpenChange={setBulk} />
      <Dialog open={merging} onOpenChange={setMerging}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Zusammenführen?</DialogTitle>
            <DialogDescription>
              Alles wird in <b>{displayName(getThing(doc, oldest))}</b> (den ältesten Eintrag) übernommen, die anderen kommen in den Papierkorb.
            </DialogDescription>
          </DialogHeader>
          {conflicts.size > 0 ? (
            <p className="rounded-md bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-300">
              Unterschiedliche Werte bei {[...conflicts].join(', ')}: Beide bleiben erhalten – den falschen kannst du danach löschen.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Keine widersprüchlichen Angaben. Doppelte Werte werden zusammengefasst.</p>
          )}
          <DialogFooter>
            <Button variant="secondary" onClick={() => setMerging(false)}>
              Abbrechen
            </Button>
            <Button
              onClick={() => {
                const into = mergeThings(doc, user, ids)
                setMerging(false)
                done()
                select({ kind: 'things', ids: [into] })
              }}
            >
              Zusammenführen
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
