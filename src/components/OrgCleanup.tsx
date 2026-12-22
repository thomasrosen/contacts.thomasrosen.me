import { Merge, Trash2, Undo2, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { cn } from '@/lib/utils'
import { duplicateOrgs, guessChild, linkCount, makePartOf, orgAnswerCategories, redundantOrgLinks, vagueOrgLinks, type RedundantOrgLink } from '@/model/orgCleanup'
import { orgOrder } from '@/model/orgTree'
import { categoryOf, displayName, getThing, isDeleted, linkOf, mergeThings, setLinkCategory, setVal, softDeleteThing } from '@/model/ops'
import type { Direction } from '@/model/schema'
import { CategoryBadge, CleanupEntry, cleanupTile, Pair, wayOf, type Way } from './CleanupParts'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/** One unclear connection. Stays in the list after a choice, so it can be changed again. */
function VagueRow({ linkId, original, dir }: { linkId: string; original: string; dir: Direction }) {
  const { doc, user } = useApp()
  const t = getThing(doc, linkId)
  if (!t || isDeleted(t)) return null
  const l = linkOf(linkId, t)
  const top = l.from, bottom = l.to
  if (isDeleted(getThing(doc, top)) || isDeleted(getThing(doc, bottom))) return null
  const { structure, loose } = orgAnswerCategories(doc)
  const changed = l.category !== original
  const guess = changed ? null : guessChild(doc, l)
  const options = [
    ...(structure
      ? [bottom, top].map((child) => ({
          key: child,
          cat: structure.id,
          way: ((child === top) === (structure.type === 'part-of') ? 'down' : 'up') as Way,
          on: orgOrder(doc, l)?.child === child,
          guessed: guess === child,
          run: () => makePartOf(doc, user, l, child, structure),
        }))
      : []),
    ...(loose ? [{ key: 'loose', cat: loose.id, way: 'both' as Way, on: l.category === loose.id, guessed: false, run: () => setLinkCategory(doc, user, l, loose.id) }] : []),
  ]
  return (
    <div className={cleanupTile}>
      <Pair top={top} bottom={bottom} middle={<CategoryBadge id={l.category} way={wayOf(l, top, l.from)} className={cn(changed && 'bg-foreground text-background')} />} />
      <div className="grid gap-1.5">
        <span className="text-xs text-muted-foreground">{changed ? 'Geändert. Doch lieber:' : 'Genauer:'}</span>
        <div className="flex flex-wrap gap-1.5">
          {options
            .filter((o) => !o.on)
            .map((o) => (
              <button key={o.key} className={cn('inline-flex items-center gap-1 rounded-full transition hover:opacity-80 active:scale-95', o.guessed && 'ring-2 ring-primary/40')} title={o.guessed ? 'Vorschlag nach Name und Richtung' : 'Übernehmen'} onClick={o.run}>
                <CategoryBadge id={o.cat} way={o.way} className="py-1" />
                {o.guessed && <span className="pr-2 text-xs text-muted-foreground">Vorschlag</span>}
              </button>
            ))}
          {changed && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() =>
                doc.transact(() => {
                  setVal(doc, user, l.t, 'category', original)
                  setVal(doc, user, l.t, 'dir', dir)
                })
              }
            >
              <Undo2 /> zurück zu „{categoryOf(doc, original).label}“
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

function RedundantRow({ l, via }: RedundantOrgLink) {
  const { doc, user } = useApp()
  return (
    <div className={cleanupTile}>
      <Pair top={l.from} bottom={l.to} middle={<CategoryBadge id={l.category} way={wayOf(l, l.from, l.from)} />} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{via.length ? `Gilt schon über ${via.map((x) => displayName(getThing(doc, x))).join(' und ')}` : 'Steht zwischen den beiden schon einmal'}</span>
        <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => softDeleteThing(doc, user, l.id)}>
          <Trash2 /> Verbindung entfernen
        </Button>
      </div>
    </div>
  )
}

/** Organisations of the same name; merging asks once more, as it can't be taken back in one step. */
function DuplicateRow({ ids }: { ids: string[] }) {
  const { doc, user } = useApp()
  const [asking, setAsking] = useState(false)
  return (
    <div className={cleanupTile}>
      {ids.map((id) => (
        <div key={id} className="flex items-center justify-between gap-2">
          <CleanupEntry id={id} />
          <span className="shrink-0 text-xs text-muted-foreground">{linkCount(doc, id)}</span>
        </div>
      ))}
      <div className="flex flex-wrap items-center justify-end gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{asking ? `Alles kommt zum ältesten Eintrag „${displayName(getThing(doc, ids[0]))}“, die anderen in den Papierkorb.` : 'Gleicher Name'}</span>
        {asking && (
          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setAsking(false)}>
            Abbrechen
          </Button>
        )}
        <Button size="sm" variant={asking ? 'default' : 'secondary'} className="h-7 text-xs" onClick={() => (asking ? mergeThings(doc, user, ids) : setAsking(true))}>
          <Merge /> {asking ? 'Ja, zusammenführen' : 'Zusammenführen'}
        </Button>
      </div>
    </div>
  )
}

/** Settings → "Organisationen aufräumen": unclear connections between organisations, double ones, double organisations. */
export function OrgCleanupDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { enabled: open })
  // taken when the dialog opens, so rows stay while choosing
  const rows = useMemo(() => (open ? vagueOrgLinks(doc).map((l) => ({ id: l.id, original: l.category, dir: l.dir })) : []), [open, doc])
  const redundant = open ? redundantOrgLinks(doc) : []
  const duplicates = open ? duplicateOrgs(doc) : []
  const { structure } = orgAnswerCategories(doc)
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label="Organisationen aufräumen">
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton title="Schließen" onClick={() => onOpenChange(false)}>
              <X className="size-5" />
            </RoundButton>
          }
          title="Organisationen aufräumen"
        />
        <div className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-3 pb-8 [&>*]:shrink-0">
          {!structure && (
            <p className="rounded-md bg-amber-500/10 p-2 text-sm text-amber-800 dark:text-amber-300">Keine Kategorie hat als „Art der Kategorie“ „Teil von“ eingestellt. Das geht unter Einstellungen → Kategorien verwalten.</p>
          )}
          <section className="grid gap-2">
            <h3 className="px-1 text-sm font-medium">Unklare Verbindungen ({rows.length})</h3>
            {rows.map((r) => (
              <VagueRow key={r.id} linkId={r.id} original={r.original} dir={r.dir} />
            ))}
            {!rows.length && <p className="px-1 text-sm text-muted-foreground">Bei allen ist klar, wie sie zusammengehören.</p>}
          </section>
          <section className="grid gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="px-1 text-sm font-medium">Doppelte Verbindungen ({redundant.length})</h3>
              {redundant.length > 1 && (
                <Button size="sm" variant="ghost" className="text-xs" onClick={() => doc.transact(() => redundant.forEach((r) => softDeleteThing(doc, user, r.l.id)))}>
                  Alle entfernen
                </Button>
              )}
            </div>
            {redundant.map((r) => (
              <RedundantRow key={r.l.id} {...r} />
            ))}
            {!redundant.length && <p className="px-1 text-sm text-muted-foreground">Keine doppelten Verbindungen.</p>}
          </section>
          <section className="grid gap-2">
            <h3 className="px-1 text-sm font-medium">Vielleicht dieselbe Organisation ({duplicates.length})</h3>
            {duplicates.map((ids) => (
              <DuplicateRow key={ids.join()} ids={ids} />
            ))}
            {!duplicates.length && <p className="px-1 text-sm text-muted-foreground">Keine zwei mit gleichem Namen.</p>}
          </section>
        </div>
      </div>
    </SheetDialog>
  )
}
