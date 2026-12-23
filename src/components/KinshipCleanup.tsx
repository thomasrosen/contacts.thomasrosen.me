import { Trash2, Undo2, X } from 'lucide-react'
import { useMemo } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { categoriesOfType, guessKin, makeParent, makeSibling, parentCategories, parentIn, redundantSiblings, sortedKinLinks } from '@/model/kinship'
import { categoryOf, displayName, getThing, isDeleted, kindOf, linkOf, setLinkCategory, softDeleteThing, val, type Link } from '@/model/ops'
import { KIND } from '@/model/schema'
import { Dot } from './Categories'
import { CategoryBadge, cleanupTile as tileClass, Pair, wayOf, type Way } from './CleanupParts'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

const short = (t: ReturnType<typeof getThing>) => (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)

/** One vague "related" connection: what is it? Stays in the list after a choice, so it can be changed again. */
function VagueRow({ linkId, original }: { linkId: string; original: string }) {
  const { doc, user } = useApp()
  const t = getThing(doc, linkId)
  if (!t) return null
  const l = linkOf(linkId, t)
  const top = l.from, bottom = l.to
  const guess = guessKin(doc, top, bottom)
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
    ...categoriesOfType(doc, 'sibling').map((c) => ({ key: 'sibling-' + c.id, cat: c.id, way: 'both' as Way, on: l.category === c.id, guessed: guess?.kind === 'sibling', run: () => makeSibling(doc, user, l, c.id) })),
    ...parentCategories(doc).flatMap((c) =>
      [top, bottom].map((p) => ({
        key: `parent-${c.id}-${p}`,
        cat: c.id,
        // a parent kind points from the parent, a child kind from the child
        way: ((p === top) === (c.type === 'parent') ? 'down' : 'up') as Way,
        on: l.category === c.id && parentIn(doc, l) === p,
        guessed: guess?.kind === 'parent' && guess.parent === p,
        run: () => makeParent(doc, user, l, p, c),
      })),
    ),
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
                className={cn('inline-flex items-center gap-1 rounded-full transition hover:opacity-80 active:scale-95', o.guessed && 'ring-2 ring-primary/40')}
                title={o.guessed ? 'Vorschlag nach Alter und Nachname' : 'Übernehmen'}
                onClick={o.run}
              >
                <CategoryBadge id={o.cat} way={o.way} className="py-1" />
                {o.guessed && <span className="pr-2 text-xs text-muted-foreground">Vorschlag</span>}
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

/** A connection that others already say: why, and a button to remove it. */
function RedundantRow({ l, why }: { l: Link; why: string }) {
  const { doc, user } = useApp()
  return (
    <div className={tileClass}>
      <Pair top={l.from} bottom={l.to} middle={<CategoryBadge id={l.category} way="both" />} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{why}</span>
        <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => softDeleteThing(doc, user, l.id)}>
          <Trash2 /> Verbindung entfernen
        </Button>
      </div>
    </div>
  )
}

/** Connections that others already say, to remove one by one or all at once. */
function RedundantSection({ title, none, rows }: { title: string; none: string; rows: { l: Link; why: string }[] }) {
  const { doc, user } = useApp()
  return (
    <section className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="px-1 text-sm font-medium">
          {title} ({rows.length})
        </h3>
        {rows.length > 1 && (
          <Button size="sm" variant="ghost" className="text-xs" onClick={() => doc.transact(() => rows.forEach((r) => softDeleteThing(doc, user, r.l.id)))}>
            Alle entfernen
          </Button>
        )}
      </div>
      {rows.map((r) => (
        <RedundantRow key={r.l.id} {...r} />
      ))}
      {!rows.length && <p className="px-1 text-sm text-muted-foreground">{none}</p>}
    </section>
  )
}

/**
 * Settings → "Verwandtschaft aufräumen": every connection that only says "related" can be made
 * siblings or parent → child (suggestion from birth years and family names). Those between two
 * people whose exact relation is already known, and sibling connections that a shared parent
 * already gives, can be removed.
 */
export function KinshipCleanupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc } = useApp()
  useDocVersion(doc, { enabled: open })
  const relative = categoriesOfType(doc, 'relative')
  const relativeKey = relative.map((c) => c.id).join(',')
  // the list is taken when the dialog opens (or the categories change), so rows stay while choosing
  const rows = useMemo(
    () => (open ? sortedKinLinks(doc).vague.map((l) => ({ id: l.id, original: l.category })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [open, relativeKey],
  )
  const known = (open ? sortedKinLinks(doc).redundant : []).map(({ l, name }) => ({ l, why: `${short(getThing(doc, l.from))} ist ${name} von ${short(getThing(doc, l.to))}` }))
  const siblings = (open ? redundantSiblings(doc) : []).map(({ l, shared, half }) => ({
    l,
    why: `${half ? 'Halbgeschwister' : 'Geschwister'} schon über ${shared.length > 1 ? 'die Eltern' : 'den Elternteil'} ${shared.map((p) => short(getThing(doc, p))).join(' und ')}`,
  }))
  // answering one can make another known
  const unclear = rows.filter((r) => !known.some((k) => k.l.id === r.id))
  const missing = [!relative.length && '„Verwandt“', !categoriesOfType(doc, 'sibling').length && '„Geschwister“', !parentCategories(doc).length && '„Elternteil“ oder „Kind“'].filter(Boolean)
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
          <p className="px-1 text-xs text-muted-foreground">Verbindungen, die nur „verwandt“ sagen (Art: Verwandt), genauer machen: Geschwister oder Elternteil und Kind. Geschwister ergeben sich auch aus gemeinsamen Eltern.</p>
          {missing.length > 0 && (
            <p className="rounded-md bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-300">
              Noch keine Kategorie hat als „Art der Kategorie“ {missing.join(', ')} eingestellt. Das geht unter Einstellungen → Kategorien verwalten.
            </p>
          )}
          <section className="grid gap-2">
            {relative.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 px-1 text-xs text-muted-foreground">
                <span>Ungenau (Verwandt):</span>
                {relative.map((c) => (
                  <span key={c.id} className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5">
                    <Dot color={c.color} className="size-2" />
                    {c.label}
                  </span>
                ))}
              </div>
            )}
            {unclear.map((r) => (
              <VagueRow key={r.id} linkId={r.id} original={r.original} />
            ))}
            {!unclear.length && relative.length > 0 && <p className="text-sm text-muted-foreground">Nichts Ungenaues mehr.</p>}
          </section>
          <RedundantSection title="Verwandtschaft schon klar" none="Keine überflüssigen Verbindungen." rows={known} />
          <RedundantSection title="Geschwister schon über Eltern verbunden" none="Keine doppelten Geschwister-Verbindungen." rows={siblings} />
        </div>
      </div>
    </SheetDialog>
  )
}
