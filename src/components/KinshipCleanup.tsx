import { Check, Undo2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { birthYear, guessKin, makeParent, makeSibling, PARENT, redundantSiblings, SIBLING, vagueKinCategories, vagueKinLinks } from '@/model/kinship'
import { categoryOf, displayName, getThing, isDeleted, kindOf, linkOf, linksBetween, setLinkCategory, softDeleteThing, val, type Link } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Dot } from './Categories'
import { ThingAvatar } from './ThingAvatar'

const short = (t: ReturnType<typeof getThing>) => (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)

function Person({ id }: { id: string }) {
  const { doc, clickThing } = useApp()
  const t = getThing(doc, id)
  const y = birthYear(doc, id)
  return (
    <button className="flex min-w-0 items-center gap-2 text-left" onClick={() => clickThing(id, false)} title="Öffnen">
      <ThingAvatar thing={t} size={32} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{displayName(t)}</span>
        {y && <span className="block text-xs text-muted-foreground">*{y}</span>}
      </span>
    </button>
  )
}

const choiceClass = 'h-auto min-h-7 whitespace-normal py-1 text-left text-xs'

/** One vague "related" connection: what is it? Stays in the list after a choice, so it can be changed again. */
function VagueRow({ linkId, original }: { linkId: string; original: string }) {
  const { doc, user } = useApp()
  const t = getThing(doc, linkId)
  if (!t) return null
  const l = linkOf(linkId, t)
  const a = l.from, b = l.to
  const guess = guessKin(doc, a, b)
  const parentOk = !categoryOf(doc, PARENT).deleted
  const siblingOk = !categoryOf(doc, SIBLING).deleted
  // what is already known about the two from other connections
  const others = linksBetween(doc, a, b).filter((x) => x.id !== l.id)
  const parentIn = (x: Link, p: string) => x.category === PARENT && x.dir !== 'both' && (x.dir === 'ab' ? x.from : x.to) === p
  const hasSibling = others.some((x) => x.category === SIBLING)
  const hasParent = (p: string) => others.some((x) => parentIn(x, p))
  const removed = isDeleted(t)
  if (removed)
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-muted/40 p-2.5 text-sm ring-1 ring-black/5 dark:ring-white/10">
        <span className="text-muted-foreground">
          {short(getThing(doc, a))} – {short(getThing(doc, b))}: „{categoryOf(doc, original).label}“ entfernt, das Genauere ist schon eingetragen.
        </span>
        <Button size="sm" variant="ghost" className={choiceClass} onClick={() => softDeleteThing(doc, user, l.id, false)}>
          <Undo2 /> Rückgängig
        </Button>
      </div>
    )
  const options = [
    ...(siblingOk
      ? [{ key: 'sibling', label: 'Geschwister', on: l.category === SIBLING, known: hasSibling, guessed: guess?.kind === 'sibling', run: () => makeSibling(doc, user, l) }]
      : []),
    ...(parentOk
      ? [a, b].map((p) => ({
          key: 'parent-' + p,
          label: `${short(getThing(doc, p))} ist Elternteil von ${short(getThing(doc, p === a ? b : a))}`,
          on: parentIn(l, p),
          known: hasParent(p),
          guessed: guess?.kind === 'parent' && guess.parent === p,
          run: () => makeParent(doc, user, l, p),
        }))
      : []),
  ]
  const changed = l.category !== original
  return (
    <div className={cn('grid gap-2 rounded-xl p-2.5 ring-1 ring-black/5 dark:ring-white/10', changed && 'bg-muted/40')}>
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Person id={a} />
        <span className="text-xs text-muted-foreground">–</span>
        <div className="flex justify-end">
          <Person id={b} />
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {options.map((o) => (
          <Button
            key={o.key}
            size="sm"
            variant={o.on ? 'default' : 'secondary'}
            className={cn(choiceClass, !o.on && (o.known || o.guessed) && 'ring-2 ring-primary/40')}
            title={o.known ? 'Steht schon als eigene Verbindung da: diese hier wird entfernt' : o.guessed ? 'Vorschlag nach Alter und Nachname' : undefined}
            // already there as a connection of its own: the vague one is just removed
            onClick={o.known && !changed ? () => softDeleteThing(doc, user, l.id) : o.run}
          >
            {o.on && <Check />}
            {o.label}
            {!o.on && o.known ? <span className="text-muted-foreground">· schon eingetragen</span> : !o.on && o.guessed && <span className="text-muted-foreground">· Vorschlag</span>}
          </Button>
        ))}
        {changed && (
          <Button size="sm" variant="ghost" className={choiceClass} onClick={() => setLinkCategory(doc, user, l, original)}>
            <Undo2 /> wieder „{categoryOf(doc, original).label}“
          </Button>
        )}
      </div>
    </div>
  )
}

function RedundantRow({ l, shared, half }: { l: Link; shared: string[]; half: boolean }) {
  const { doc, user } = useApp()
  const parents = shared.map((p) => displayName(getThing(doc, p))).join(' und ')
  return (
    <div className="grid gap-2 rounded-xl p-2.5 ring-1 ring-black/5 dark:ring-white/10">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        <Person id={l.from} />
        <span className="text-xs text-muted-foreground">–</span>
        <div className="flex justify-end">
          <Person id={l.to} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {half ? 'Halbgeschwister' : 'Geschwister'} über {parents}
        </span>
        <Button size="sm" variant="secondary" className={choiceClass} onClick={() => softDeleteThing(doc, user, l.id)}>
          Geschwister-Verbindung entfernen
        </Button>
      </div>
    </div>
  )
}

/**
 * Settings → "Verwandtschaft aufräumen": every connection that only says "related" can be made
 * siblings or parent → child (suggestion from birth years and family names), and sibling
 * connections that a shared parent already gives can be removed.
 */
export function KinshipCleanupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { enabled: open })
  const vague = vagueKinCategories(doc)
  const [cats, setCats] = useState<string[] | null>(null)
  const chosen = cats ?? vague.map((c) => c.id)
  const chosenKey = chosen.join(',')
  // the list is taken when the dialog opens (or the categories change), so rows stay while choosing
  const rows = useMemo(
    () => (open ? vagueKinLinks(doc, chosen).map((l) => ({ id: l.id, original: l.category })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, chosenKey],
  )
  const redundant = open ? redundantSiblings(doc) : []
  const parentMissing = categoryOf(doc, PARENT).deleted
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Verwandtschaft aufräumen</DialogTitle>
          <DialogDescription>
            Verbindungen, die nur „verwandt“ sagen, genauer machen: Geschwister oder Elternteil und Kind. Geschwister ergeben sich auch aus gemeinsamen Eltern.
          </DialogDescription>
        </DialogHeader>
        <div className="-mx-1 grid max-h-[65vh] gap-4 overflow-y-auto p-1">
          {parentMissing && <p className="rounded-md bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-300">Die Kategorie „ist Elternteil von“ ist gelöscht. Stell sie im Papierkorb wieder her, um Eltern einzutragen.</p>}
          <section className="grid gap-2">
            <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
              <span>Ungenau sind:</span>
              {[...vague, ...(cats ?? []).filter((id) => !vague.some((c) => c.id === id)).map((id) => categoryOf(doc, id))].map((c) => {
                const on = chosen.includes(c.id)
                return (
                  <button
                    key={c.id}
                    className={cn('inline-flex items-center gap-1 rounded-full px-2 py-0.5', on ? 'bg-foreground text-background' : 'bg-muted')}
                    onClick={() => setCats(on ? chosen.filter((x) => x !== c.id) : [...chosen, c.id])}
                  >
                    <Dot color={c.color} className="size-2" />
                    {c.label}
                  </button>
                )
              })}
              {!vague.length && <span>keine Kategorie mit „verwandt“ oder „Familie“ im Namen</span>}
            </div>
            {rows.map((r) => (
              <VagueRow key={r.id} linkId={r.id} original={r.original} />
            ))}
            {!rows.length && <p className="text-sm text-muted-foreground">Nichts Ungenaues mehr.</p>}
          </section>
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-medium">Geschwister schon über Eltern verbunden ({redundant.length})</h3>
              {redundant.length > 1 && (
                <Button size="sm" variant="ghost" className="text-xs" onClick={() => doc.transact(() => redundant.forEach((r) => softDeleteThing(doc, user, r.l.id)))}>
                  Alle entfernen
                </Button>
              )}
            </div>
            {redundant.map((r) => (
              <RedundantRow key={r.l.id} {...r} />
            ))}
            {!redundant.length && <p className="text-sm text-muted-foreground">Keine doppelten Geschwister-Verbindungen.</p>}
          </section>
        </div>
      </DialogContent>
    </Dialog>
  )
}
