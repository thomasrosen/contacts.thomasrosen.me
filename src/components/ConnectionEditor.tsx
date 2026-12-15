import { ArrowLeft, ArrowLeftRight, ArrowRight, Merge, Trash2, X } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import {
  addLink,
  addProp,
  categoryOf,
  connectAll,
  dirRelative,
  displayName,
  getThing,
  kindOf,
  linksBetween,
  liveCategories,
  liveLinks,
  memoDoc,
  mergeThings,
  propsOf,
  propValue,
  setLinkDir,
  setVal,
  softDeleteThing,
  val,
  type Link,
} from '@/model/ops'
import { KIND, type Direction, type YThing } from '@/model/schema'
import { adjacency, shortestPath } from '@/model/stats'
import { cn } from '@/lib/utils'
import { CategoryPicker } from './Categories'
import { NoteRow } from './Fields'
import { LinkDetailRows } from './LinkDetails'
import { AddRow, Group, RemoveButton } from './Grouped'
import { ThingAvatar } from './ThingAvatar'

const shortName = (t: YThing | undefined) => (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)

/** Segmented control: A → B · A ↔ B · B → A */
function DirectionPicker({ a, b, value, onChange }: { a: string; b: string; value: Direction; onChange: (d: Direction) => void }) {
  const opts: { d: Direction; icon: typeof ArrowRight; title: string }[] = [
    { d: 'ab', icon: ArrowRight, title: `${a} → ${b}` },
    { d: 'both', icon: ArrowLeftRight, title: 'gegenseitig' },
    { d: 'ba', icon: ArrowLeft, title: `${b} → ${a}` },
  ]
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5">
      {opts.map(({ d, icon: Icon, title }) => (
        <button
          key={d}
          title={title}
          className={cn('flex items-center rounded-md px-2.5 py-1 text-muted-foreground', value === d && 'bg-background text-foreground shadow-xs')}
          onClick={() => onChange(d)}
        >
          <Icon className="size-4" />
        </button>
      ))}
    </div>
  )
}

function sentence(a: string, b: string, label: string, d: Direction) {
  if (d === 'ab') return `${a} ${label} ${b}`
  if (d === 'ba') return `${b} ${label} ${a}`
  return `${a} ${label} ${b} – und umgekehrt`
}

const targetOf = (ta: YThing | undefined, tb: YThing | undefined) => (kindOf(ta) === KIND.org || kindOf(tb) === KIND.org ? 'org' : 'person')

function LinkCard({ l, a, aName, bName, target }: { l: Link; a: string; aName: string; bName: string; target: 'person' | 'org' }) {
  const { doc, user } = useApp()
  const cat = categoryOf(doc, l.category)
  const dir = dirRelative(l, a)
  const note = propsOf(l.t, 'note')[0]
  return (
    <Group>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <RemoveButton title="Beziehung entfernen" onClick={() => softDeleteThing(doc, user, l.id)} />
        <CategoryPicker className="max-w-52" target={target} value={l.category} onChange={(id) => setVal(doc, user, l.t, 'category', id)} />
        <DirectionPicker a={aName} b={bName} value={dir} onChange={(d) => setLinkDir(doc, user, l, a, d)} />
      </div>
      <p className="px-3 py-2 text-sm text-muted-foreground">{sentence(aName, bName, cat.label, dir)}</p>
      <LinkDetailRows l={l} target={target} />
      {note && typeof note[1].get('value') === 'object' ? (
        <NoteRow thing={l.t} propId={note[0]} prop={note[1]} removable={false} placeholder="Kommentar, z. B. wobei, woher, …" />
      ) : (
        <AddRow
          label={note ? `Kommentar: ${propValue(note[1])}` : 'Kommentar hinzufügen'}
          onClick={() => addProp(doc, user, l.t, 'note', { value: note ? propValue(note[1]) : '', text: true })}
        />
      )}
    </Group>
  )
}

export function ConnectionEditor({ a, b }: { a: string; b: string }) {
  const { doc, user, select, clickThing } = useApp()
  const ta = getThing(doc, a), tb = getThing(doc, b)
  // show the person first when one side is an organisation ("Anna arbeitet bei Firma")
  if (kindOf(ta) === KIND.org && kindOf(tb) !== KIND.org) return <ConnectionEditor a={b} b={a} />
  // stable order (not by date), so a card does not jump away while its dates are typed
  const links = linksBetween(doc, a, b)
  const aName = shortName(ta), bName = shortName(tb)
  const target = targetOf(ta, tb)

  return (
    <div className="pb-8">
      <div className="flex items-center justify-center gap-4 px-4 pt-2 pb-4">
        {[a, b].map((pid) => (
          <button key={pid} className="flex w-28 flex-col items-center gap-1.5 rounded-xl p-1 text-center transition hover:scale-105 hover:bg-black/5 dark:hover:bg-white/10" title="Öffnen" onClick={() => clickThing(pid, false)}>
            <ThingAvatar thing={getThing(doc, pid)} size={64} />
            <span className="line-clamp-2 text-sm font-medium">{displayName(getThing(doc, pid))}</span>
          </button>
        ))}
      </div>
      {links.map((l) => (
        <LinkCard key={l.id} l={l} a={a} aName={aName} bName={bName} target={target} />
      ))}
      {!links.length && <p className="px-6 pb-4 text-center text-sm text-muted-foreground">Keine Verbindung (mehr).</p>}
      <Group>
        <AddRow
          label={links.length ? 'Weitere Beziehung hinzufügen' : 'Beziehung hinzufügen'}
          onClick={() => addLink(doc, user, a, b, liveCategories(doc, target)[0]?.id ?? 'knows', target === 'org' ? 'ab' : 'both')}
        />
      </Group>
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
                  <button className="font-medium hover:underline" onClick={() => clickThing(id, false)}>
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
  // shown from the chosen people (Auswahl): once connected or merged, the choice is done
  const fromPicked = ids.every((id) => picked.includes(id))
  const done = () => fromPicked && clearPicked()
  const things = ids.map((id) => getThing(doc, id))
  const hasOrg = things.some((t) => kindOf(t) === KIND.org)
  const sameKind = new Set(things.map(kindOf)).size === 1
  const target = hasOrg ? 'org' : 'person'
  const [category, setCategory] = useState(() => liveCategories(doc, target)[0]?.id ?? 'knows')
  const [dir, setDir] = useState<Direction>(hasOrg ? 'ab' : 'both')
  const [merging, setMerging] = useState(false)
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
  const catLabel = categoryOf(doc, category).label
  // an organisation pair is always shown "person → org"
  const ordered = two && kindOf(things[0]) === KIND.org && kindOf(things[1]) !== KIND.org ? [ids[1], ids[0]] : ids

  return (
    <div className="pb-8">
      <div className="px-4 pt-2 pb-4 text-center">
        <div className="flex justify-center -space-x-3">
          {ids.slice(0, 6).map((id) => (
            <button key={id} onClick={() => clickThing(id, false)} className="rounded-full ring-2 ring-background transition hover:z-10 hover:scale-110">
              <ThingAvatar thing={getThing(doc, id)} size={48} />
            </button>
          ))}
        </div>
        <h2 className="mt-2 text-lg font-semibold">{ids.length} ausgewählt</h2>
        <p className="text-sm text-muted-foreground">{things.map(shortName).join(', ')}</p>
      </div>

      {two && <PathInfo a={ids[0]} b={ids[1]} />}

      <Group title="Verbinden">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <CategoryPicker className="max-w-56" target={target} value={category} onChange={setCategory} />
          {two && <DirectionPicker a={shortName(getThing(doc, ordered[0]))} b={shortName(getThing(doc, ordered[1]))} value={dir} onChange={setDir} />}
        </div>
        <p className="px-3 py-2 text-sm text-muted-foreground">
          {two ? sentence(shortName(getThing(doc, ordered[0])), shortName(getThing(doc, ordered[1])), catLabel, dir) : `Alle ${pairs} Paare: „${catLabel}“, gegenseitig`}
        </p>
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

      {fromPicked && (
        <div className="flex justify-center">
          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={clearPicked}>
            <X /> Auswahl aufheben
          </Button>
        </div>
      )}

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
