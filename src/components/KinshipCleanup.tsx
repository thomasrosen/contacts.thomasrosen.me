import { tr } from '@/i18n'
import { Notice } from '@/components/Notice'
import { Trash, Undo } from '@/components/icons'
import { useState } from 'react'
import type * as Y from 'yjs'
import { Button } from '@/components/ui/button'
import { useApp } from '@/context'
import { cn } from '@/lib/utils'
import { kinText, categoriesOfType, guessKin, makeParent, makeSibling, parentCategories, parentIn, redundantSiblings, sortedKinLinks } from '@/model/kinship'
import { categoryOf, displayName, getThing, isDeleted, kindOf, linkOf, setLinkCategory, softDeleteThing, val, type Link } from '@/model/ops'
import { KIND } from '@/model/schema'
import { CategoryBadge, Pair, wayOf, type Way } from './CleanupParts'

const short = (t: ReturnType<typeof getThing>) => (kindOf(t) === KIND.person && val(t, 'givenName')) || displayName(t)

/** One vague "related" connection: what is it? Stays in the list after a choice, so it can be changed again. */
export function VagueKin({ linkId, onDone }: { linkId: string; onDone: (done: boolean) => void }) {
  const { doc, user } = useApp()
  const t = getThing(doc, linkId)
  // how it was before the choice
  const [original] = useState(() => (t ? linkOf(linkId, t).category : ''))
  if (!t) return null
  const l = linkOf(linkId, t)
  const top = l.from, bottom = l.to
  const guess = guessKin(doc, top, bottom)
  if (isDeleted(t))
    return (
      <>
        <Pair top={top} bottom={bottom} middle={<CategoryBadge id={original} way={wayOf(l, top, l.from)} className="line-through opacity-60" />} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs text-muted-foreground">{tr('kinshipCleanup.removed-known')}</span>
          <Button size="sm" variant="ghost" className="text-xs" onClick={() => (softDeleteThing(doc, user, l.id, false), onDone(false))}>
            <Undo /> {tr('kinshipCleanup.undo')}
          </Button>
        </div>
      </>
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
  const missing = [!categoriesOfType(doc, 'sibling').length && tr('kinshipCleanup.q-siblings'), !parentCategories(doc).length && tr('kinshipCleanup.q-parent-child')].filter(Boolean)
  return (
    <>
      <Pair top={top} bottom={bottom} middle={<CategoryBadge id={l.category} way={wayOf(l, top, l.from)} className={cn(changed && 'bg-foreground text-background')} />} />
      <div className="grid gap-1.5">
        <span className="text-xs text-muted-foreground">{changed ? tr('kinshipCleanup.changed-rather') : tr('kinshipCleanup.more-exact')}</span>
        <div className="flex flex-wrap gap-1.5">
          {options
            .filter((o) => !o.on)
            .map((o) => (
              <button
                key={o.key}
                className={cn('inline-flex items-center gap-1 rounded-full transition hover:opacity-80 active:scale-95', o.guessed && 'ring-2 ring-primary/40')}
                title={o.guessed ? tr('kinshipCleanup.guess-hint') : tr('common.apply')}
                onClick={() => (o.run(), onDone(true))}
              >
                <CategoryBadge id={o.cat} way={o.way} className="py-1" />
                {o.guessed && <span className="pr-2 text-xs text-muted-foreground">{tr('common.suggestion')}</span>}
              </button>
            ))}
          {changed && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => (setLinkCategory(doc, user, l, original), onDone(false))}>
              <Undo /> {tr('common.back-to-label', { label: categoryOf(doc, original).label })}
            </Button>
          )}
        </div>
      </div>
      {missing.length > 0 && <Notice>{tr('kinshipCleanup.no-category', { missing: missing.join(', ') })}</Notice>}
    </>
  )
}

/** Why a connection between relatives can go: the exact one is there already, or their parents say it. */
export function whyKnown(doc: Y.Doc, id: string): { l: Link; why: string } | undefined {
  const known = sortedKinLinks(doc).redundant.find(({ l }) => l.id === id)
  if (known) return { l: known.l, why: tr('kinship.is', { a: short(getThing(doc, known.l.from)), name: kinText(known.name), b: short(getThing(doc, known.l.to)) }) }
  const s = redundantSiblings(doc).find(({ l }) => l.id === id)
  return s && { l: s.l, why: tr('kinshipCleanup.already-through', { x: s.half ? tr('kinshipCleanup.half-siblings') : tr('kinshipCleanup.siblings'), x2: s.shared.length > 1 ? tr('kinshipCleanup.the-parents') : tr('kinshipCleanup.the-parent'), shared: s.shared.map((p) => short(getThing(doc, p))).join(tr('common.and')) }) }
}

/** A connection that others already say: why, and a button to remove it. */
export function KnownKin({ l, why, onDone }: { l: Link; why: string; onDone: () => void }) {
  const { doc, user } = useApp()
  return (
    <>
      <Pair top={l.from} bottom={l.to} middle={<CategoryBadge id={l.category} way="both" />} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="min-w-0 flex-1 text-xs text-muted-foreground">{why}</span>
        <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => (softDeleteThing(doc, user, l.id), onDone())}>
          <Trash /> {tr('common.connection-remove')}
        </Button>
      </div>
    </>
  )
}
