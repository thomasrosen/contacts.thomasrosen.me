import { ArrowLeft, ArrowLeftRight, ArrowRight, Merge, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import {
  addRelation,
  categoryOf,
  connectAll,
  displayName,
  entriesOf,
  firstValue,
  liveCategories,
  mergePersons,
  relationsOf,
  setRelation,
  softDeleteConnection,
  softDeleteRelation,
  touch,
} from '@/model/ops'
import { getRoots, type Direction, type YConnection, type YRelation } from '@/model/schema'
import { cn } from '@/lib/utils'
import { CategoryPicker } from './Categories'
import { PersonAvatar } from './PersonAvatar'
import { AddRow, Group, RemoveButton } from './PersonEditor'
import { YTextarea } from './YTextarea'

const shortName = (p: Y.Map<unknown> | undefined) => firstValue(p, 'givenName') || displayName(p)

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

function TextRow({ label, value, placeholder, onChange }: { label: string; value: string; placeholder?: string; onChange: (v: string) => void }) {
  return (
    <label className="flex items-center gap-3 px-3 py-1.5 text-sm">
      <span className="w-20 shrink-0 text-muted-foreground">{label}</span>
      <input className="min-w-0 flex-1 bg-transparent py-1 outline-none placeholder:text-muted-foreground/50" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

function RelationCard({ c, rid, r, aName, bName }: { c: YConnection; rid: string; r: YRelation; aName: string; bName: string }) {
  const { doc, user } = useApp()
  const cat = categoryOf(doc, r.get('category') as string)
  const dir = r.get('dir') as Direction
  const str = (k: string) => (r.get(k) as string) ?? ''
  const set = (k: string) => (v: string) => setRelation(doc, user, c, r, k, v)
  return (
    <Group>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5" data-relation={rid}>
        <RemoveButton title="Beziehung entfernen" onClick={() => softDeleteRelation(doc, user, c, r)} />
        <CategoryPicker className="max-w-48" value={r.get('category') as string} onChange={(id) => set('category')(id)} />
        <DirectionPicker a={aName} b={bName} value={dir} onChange={(d) => set('dir')(d)} />
      </div>
      <p className="px-3 py-2 text-sm text-muted-foreground">{sentence(aName, bName, cat.label, dir)}</p>
      <TextRow label="Seit" value={str('start')} placeholder="z. B. 2019 oder 2019-05-01" onChange={set('start')} />
      <TextRow label="Bis" value={str('end')} placeholder="leer = besteht noch" onChange={set('end')} />
      <TextRow label="Rolle" value={str('role')} placeholder="z. B. Werkstudent, Trauzeugin" onChange={set('role')} />
      <TextRow label="Wo" value={str('place')} placeholder="z. B. Firma, Schule, Stadt" onChange={set('place')} />
      <div className="px-3 py-1">
        <YTextarea
          ytext={r.get('note') as Y.Text}
          rows={2}
          onLocalEdit={() => touch(doc, user, c)}
          placeholder="Notiz"
          className="min-h-12 resize-none border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
        />
      </div>
    </Group>
  )
}

export function ConnectionEditor({ id }: { id: string }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons, connections } = getRoots(doc)
  const c = connections.get(id)
  if (!c || c.get('deletedAt')) return <p className="p-4 text-sm text-muted-foreground">Verbindung gelöscht.</p>
  const a = c.get('a') as string, b = c.get('b') as string
  const pa = persons.get(a), pb = persons.get(b)
  const aName = shortName(pa), bName = shortName(pb)
  const rels = relationsOf(c, false, doc)

  return (
    <div className="pb-6">
      <div className="flex items-center justify-center gap-4 px-4 pt-6 pb-4">
        {[a, b].map((pid, i) => (
          <button key={pid} className="flex w-28 flex-col items-center gap-1.5 text-center" onClick={() => clickPerson(pid, false)}>
            <PersonAvatar person={persons.get(pid)} size={64} />
            <span className="line-clamp-2 text-sm font-medium">{displayName(persons.get(pid))}</span>
            <span className="sr-only">{i === 0 ? 'A' : 'B'}</span>
          </button>
        ))}
      </div>
      {rels.map(([rid, r]) => (
        <RelationCard key={rid} c={c} rid={rid} r={r} aName={aName} bName={bName} />
      ))}
      <Group>
        <AddRow
          label="Weitere Beziehung hinzufügen"
          onClick={() => addRelation(doc, user, a, b, liveCategories(doc)[0]?.[0] ?? 'knows', 'both')}
        />
      </Group>
      <div className="flex justify-center">
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          onClick={() => {
            softDeleteConnection(doc, user, id)
            select({ kind: 'none' })
          }}
        >
          <Trash2 /> Verbindung löschen
        </Button>
      </div>
    </div>
  )
}

/** Panel for 2+ selected people: connect them, or merge them into one. */
export function MultiPanel({ ids }: { ids: string[] }) {
  const { doc, user, select, clickPerson } = useApp()
  const { persons } = getRoots(doc)
  const [category, setCategory] = useState('knows')
  const [dir, setDir] = useState<Direction>('both')
  const [merging, setMerging] = useState(false)
  const pairs = (ids.length * (ids.length - 1)) / 2
  const two = ids.length === 2
  const oldest = [...ids].sort((x, y) => ((persons.get(x)?.get('createdAt') as number) ?? 0) - ((persons.get(y)?.get('createdAt') as number) ?? 0))[0]
  const multiValueFields = new Set<string>()
  if (merging) {
    const seen = new Map<string, Set<string>>()
    for (const id of ids)
      for (const [, e] of entriesOf(persons.get(id))) {
        const f = e.get('field') as string
        const v = String(e.get('value') ?? '').trim().toLowerCase()
        if (!v || !['givenName', 'familyName', 'nickname', 'bday', 'org'].includes(f)) continue
        seen.set(f, new Set([...(seen.get(f) ?? []), v]))
      }
    for (const [f, vals] of seen) if (vals.size > 1) multiValueFields.add(f)
  }
  const catLabel = categoryOf(doc, category).label

  return (
    <div className="pb-6">
      <div className="px-4 pt-6 pb-4 text-center">
        <div className="flex justify-center -space-x-3">
          {ids.slice(0, 6).map((id) => (
            <button key={id} onClick={() => clickPerson(id, false)} className="rounded-full ring-2 ring-background">
              <PersonAvatar person={persons.get(id)} size={48} />
            </button>
          ))}
        </div>
        <h2 className="mt-2 text-lg font-semibold">{ids.length} Personen ausgewählt</h2>
        <p className="text-sm text-muted-foreground">{ids.map((id) => shortName(persons.get(id))).join(', ')}</p>
      </div>

      <Group title="Verbinden">
        <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <CategoryPicker className="max-w-56" value={category} onChange={setCategory} />
          {two && <DirectionPicker a={shortName(persons.get(ids[0]))} b={shortName(persons.get(ids[1]))} value={dir} onChange={setDir} />}
        </div>
        <p className="px-3 py-2 text-sm text-muted-foreground">
          {two ? sentence(shortName(persons.get(ids[0])), shortName(persons.get(ids[1])), catLabel, dir) : `Alle ${pairs} Paare: „${catLabel}“, gegenseitig`}
        </p>
        <div className="px-3 py-2.5">
          <Button
            className="w-full"
            onClick={() => {
              connectAll(doc, user, ids, category, two ? dir : 'both')
              select({ kind: 'none' })
            }}
          >
            Verbinden
          </Button>
        </div>
      </Group>

      <Group title="Zusammenführen">
        <p className="px-3 py-2.5 text-sm text-muted-foreground">Für doppelt angelegte Personen. Alle Angaben, Fotos und Verbindungen landen in einer Karte.</p>
        <div className="px-3 py-2.5">
          <Button variant="outline" className="w-full" onClick={() => setMerging(true)}>
            <Merge /> Zu einer Person zusammenführen
          </Button>
        </div>
      </Group>

      <Dialog open={merging} onOpenChange={setMerging}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Zusammenführen?</DialogTitle>
            <DialogDescription>
              Alles wird in <b>{displayName(persons.get(oldest))}</b> (die älteste Karte) übernommen, die anderen kommen in den Papierkorb.
            </DialogDescription>
          </DialogHeader>
          {multiValueFields.size > 0 ? (
            <p className="rounded-md bg-amber-500/10 p-2 text-sm text-amber-800">
              Unterschiedliche Werte bei {[...multiValueFields].map((f) => ({ givenName: 'Vorname', familyName: 'Nachname', nickname: 'Spitzname', bday: 'Geburtstag', org: 'Firma' })[f]).join(', ')}: Beide bleiben erhalten – den falschen kannst du danach löschen.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Keine widersprüchlichen Angaben. Doppelte Werte werden zusammengefasst.</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setMerging(false)}>
              Abbrechen
            </Button>
            <Button
              onClick={() => {
                const target = mergePersons(doc, user, ids)
                setMerging(false)
                select({ kind: 'persons', ids: [target] })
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
