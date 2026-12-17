import { ArrowDown, ArrowUp, ArrowUpDown, Trash2, Undo2, X } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { birthYear, guessKin, makeParent, makeSibling, PARENT, parentIn, redundantSiblings, SIBLING, vagueKinCategories, vagueKinLinks } from '@/model/kinship'
import { categoryOf, displayName, getThing, isDeleted, kindOf, linkOf, linksBetween, setLinkCategory, softDeleteThing, val, type Link } from '@/model/ops'
import { KIND, type Direction } from '@/model/schema'
import { Dot } from './Categories'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'
import { ThingAvatar } from './ThingAvatar'

const short = (t: ReturnType<typeof getThing>) => (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)

function Person({ id }: { id: string }) {
  const { doc, clickThing } = useApp()
  const t = getThing(doc, id)
  const y = birthYear(doc, id)
  return (
    <button className="flex min-w-0 items-center gap-2.5 text-left" onClick={() => clickThing(id, false)} title="Öffnen">
      <ThingAvatar thing={t} size={32} />
      <span className="min-w-0">
        <span className="block truncate text-sm font-medium">{displayName(t)}</span>
        {y && <span className="block text-xs text-muted-foreground">*{y}</span>}
      </span>
    </button>
  )
}

/** ↓ from the upper to the lower person, ↑ the other way, ↕ undirected (or both ways). */
type Way = 'down' | 'up' | 'both'
const wayOf = (l: { dir: Direction }, top: string, from: string): Way => (l.dir === 'both' ? 'both' : (l.dir === 'ab') === (from === top) ? 'down' : 'up')
const WayIcon = ({ way, className }: { way: Way; className?: string }) => {
  const I = way === 'down' ? ArrowDown : way === 'up' ? ArrowUp : ArrowUpDown
  return <I className={cn('size-3.5 shrink-0', className)} />
}

/** A category as a small badge with its colour and which way it points. */
function CategoryBadge({ id, way, className }: { id: string; way: Way; className?: string }) {
  const { doc } = useApp()
  const c = categoryOf(doc, id)
  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 rounded-full bg-muted px-2 py-0.5 text-xs', className)}>
      <WayIcon way={c.directed ? way : 'both'} />
      <Dot color={c.color} className="size-2" />
      <span className="truncate">{c.label}</span>
    </span>
  )
}

/** Upper person, how they are connected now (badge), lower person: like the contact list, for two. */
function Pair({ top, bottom, middle }: { top: string; bottom: string; middle: ReactNode }) {
  return (
    <div className="grid gap-1">
      <Person id={top} />
      <div className="flex min-w-0 items-center gap-2 pl-[15px]">
        <span className="h-6 w-px shrink-0 bg-border" />
        <span className="min-w-0 pl-2">{middle}</span>
      </div>
      <Person id={bottom} />
    </div>
  )
}

const tileClass = 'grid gap-3 rounded-2xl bg-background p-3 shadow-xs ring-1 ring-black/5 dark:ring-white/10'

/** One vague "related" connection: what is it? Stays in the list after a choice, so it can be changed again. */
function VagueRow({ linkId, original }: { linkId: string; original: string }) {
  const { doc, user } = useApp()
  const t = getThing(doc, linkId)
  if (!t) return null
  const l = linkOf(linkId, t)
  const top = l.from, bottom = l.to
  const guess = guessKin(doc, top, bottom)
  const siblingOk = !categoryOf(doc, SIBLING).deleted
  const parentOk = !categoryOf(doc, PARENT).deleted
  // what is already known about the two from other connections
  const others = linksBetween(doc, top, bottom).filter((x) => x.id !== l.id)
  const hasSibling = others.some((x) => x.category === SIBLING)
  const hasParent = (p: string) => others.some((x) => parentIn(doc, x) === p)
  if (isDeleted(t))
    return (
      <div className={cn(tileClass, 'bg-muted/40')}>
        <Pair top={top} bottom={bottom} middle={<CategoryBadge id={original} way={wayOf(l, top, l.from)} className="line-through opacity-60" />} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">Entfernt: das Genauere ist schon eingetragen.</span>
          <Button size="sm" variant="ghost" className="text-xs" onClick={() => softDeleteThing(doc, user, l.id, false)}>
            <Undo2 /> Rückgängig
          </Button>
        </div>
      </div>
    )
  const options = [
    ...(siblingOk
      ? [{ key: 'sibling', cat: SIBLING, way: 'both' as Way, on: l.category === SIBLING, known: hasSibling, guessed: guess?.kind === 'sibling', run: () => makeSibling(doc, user, l) }]
      : []),
    ...(parentOk
      ? [top, bottom].map((p) => ({
          key: 'parent-' + p,
          cat: PARENT,
          way: (p === top ? 'down' : 'up') as Way,
          on: l.category === PARENT && parentIn(doc, l) === p,
          known: hasParent(p),
          guessed: guess?.kind === 'parent' && guess.parent === p,
          run: () => makeParent(doc, user, l, p),
        }))
      : []),
  ]
  const changed = l.category !== original
  return (
    <div className={tileClass}>
      <Pair top={top} bottom={bottom} middle={<CategoryBadge id={l.category} way={wayOf(l, top, l.from)} className={cn(changed && 'bg-foreground text-background')} />} />
      <div className="grid gap-1.5">
        <span className="text-xs text-muted-foreground">{changed ? 'Geändert. Doch lieber:' : 'Genauer:'}</span>
        <div className="flex flex-wrap gap-1.5">
          {options
            .filter((o) => !o.on)
            .map((o) => (
              <button
                key={o.key}
                className={cn('inline-flex items-center gap-1 rounded-full transition hover:opacity-80 active:scale-95', (o.known || o.guessed) && 'ring-2 ring-primary/40')}
                title={o.known ? 'Steht schon als eigene Verbindung da: diese hier wird entfernt' : o.guessed ? 'Vorschlag nach Alter und Nachname' : 'Übernehmen'}
                // already there as a connection of its own: the vague one is just removed
                onClick={o.known && !changed ? () => softDeleteThing(doc, user, l.id) : o.run}
              >
                <CategoryBadge id={o.cat} way={o.way} className="py-1" />
                {(o.known || o.guessed) && <span className="pr-2 text-xs text-muted-foreground">{o.known ? 'schon eingetragen' : 'Vorschlag'}</span>}
              </button>
            ))}
          {changed && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setLinkCategory(doc, user, l, original)}>
              <Undo2 /> zurück zu „{categoryOf(doc, original).label}“
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function RedundantRow({ l, shared, half }: { l: Link; shared: string[]; half: boolean }) {
  const { doc, user } = useApp()
  const parents = shared.map((p) => short(getThing(doc, p))).join(' und ')
  return (
    <div className={tileClass}>
      <Pair top={l.from} bottom={l.to} middle={<CategoryBadge id={l.category} way="both" />} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">
          {half ? 'Halbgeschwister' : 'Geschwister'} schon über {shared.length > 1 ? 'die Eltern' : 'den Elternteil'} {parents}
        </span>
        <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => softDeleteThing(doc, user, l.id)}>
          <Trash2 /> Geschwister-Verbindung entfernen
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
    <SheetDialog open={open} onOpenChange={onOpenChange} label="Verwandtschaft aufräumen">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Verwandtschaft aufräumen"
        />
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          <p className="px-1 text-xs text-muted-foreground">Verbindungen, die nur „verwandt“ sagen, genauer machen: Geschwister oder Elternteil und Kind. Geschwister ergeben sich auch aus gemeinsamen Eltern.</p>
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
              <h3 className="px-1 text-sm font-medium">Geschwister schon über Eltern verbunden ({redundant.length})</h3>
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
      </div>
    </SheetDialog>
  )
}
