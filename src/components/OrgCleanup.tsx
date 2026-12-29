import { tr } from '@/i18n'
import { Notice } from '@/components/Notice'
import { Trash, Undo } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { guessChild, makePartOf, orgAnswerCategories, type RedundantOrgLink } from '@/model/orgCleanup'
import { orgOrder } from '@/model/orgTree'
import { categoryOf, displayName, getThing, isDeleted, linkOf, setLinkCategory, setVal, softDeleteThing } from '@/model/ops'
import { CategoryBadge, Pair, wayOf, type Way } from './CleanupParts'

/** One unclear connection between organisations. Stays in the list after a choice, so it can be changed again. */
export function VagueOrgLink({ linkId, onDone }: { linkId: string; onDone: (done: boolean) => void }) {
  const { doc, user } = useApp()
  const t = getThing(doc, linkId)
  // how it was before the choice
  const [{ original, dir }] = useState(() => ({ original: t ? linkOf(linkId, t).category : '', dir: t ? linkOf(linkId, t).dir : 'both' }))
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
    <>
      <Pair top={top} bottom={bottom} middle={<CategoryBadge id={l.category} way={wayOf(l, top, l.from)} className={cn(changed && 'bg-foreground text-background')} />} />
      <div className="grid gap-1.5">
        <span className="text-xs text-muted-foreground">{changed ? tr('orgCleanup.changed-rather') : tr('orgCleanup.more-exact')}</span>
        <div className="flex flex-wrap gap-1.5">
          {options
            .filter((o) => !o.on)
            .map((o) => (
              <button key={o.key} className={cn('inline-flex items-center gap-1 rounded-full transition hover:opacity-80 active:scale-95', o.guessed && 'ring-2 ring-primary/40')} title={o.guessed ? tr('orgCleanup.guess-hint') : tr('common.apply')} onClick={() => (o.run(), onDone(true))}>
                <CategoryBadge id={o.cat} way={o.way} className="py-1" />
                {o.guessed && <span className="pr-2 text-xs text-muted-foreground">{tr('common.suggestion')}</span>}
              </button>
            ))}
          {changed && (
            <Button
              size="sm"
              variant="ghost"
              className="h-7 text-xs"
              onClick={() => {
                doc.transact(() => {
                  setVal(doc, user, l.t, 'category', original)
                  setVal(doc, user, l.t, 'dir', dir)
                })
                onDone(false)
              }}
            >
              <Undo /> {tr('common.back-to-label', { label: categoryOf(doc, original).label })}
            </Button>
          )}
        </div>
      </div>
      {!structure && <Notice>{tr('orgCleanup.no-category')}</Notice>}
    </>
  )
}

/** A connection between organisations that others already say: why, and a button to remove it. */
export function DoubleOrgLink({ l, via, onDone }: RedundantOrgLink & { onDone: () => void }) {
  const { doc, user } = useApp()
  return (
    <>
      <Pair top={l.from} bottom={l.to} middle={<CategoryBadge id={l.category} way={wayOf(l, l.from, l.from)} />} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{via.length ? tr('orgCleanup.already-through', { via: via.map((x) => displayName(getThing(doc, x))).join(' und ') }) : tr('orgCleanup.already-there')}</span>
        <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => (softDeleteThing(doc, user, l.id), onDone())}>
          <Trash /> {tr('common.connection-remove')}
        </Button>
      </div>
    </>
  )
}
