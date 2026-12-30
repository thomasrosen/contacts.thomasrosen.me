import { number, tr } from '@/i18n'
import { Check, ChevronLeft, ChevronRight, X } from '@/components/icons'
import { useState, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { fold } from '@/model/text'

/*
 * What a search can be narrowed down to with a tap, in the small window at its field: for the search of a
 * view (Search.tsx) and that of a list (ListFind.tsx). Only what is possible right now is in it.
 */

/** Adds something to the field, or switches it. */
export type Choice = { key: string; label: string; icon?: ReactNode; /** something small after its name */ extra?: ReactNode; /** how many have it */ n?: number; /** the one that is chosen */ on?: boolean; onPick: () => void }
/** Several of a kind behind one entry; `content`: something else than a list. */
export type ChoiceGroup = { key: string; label: string; icon: ReactNode; list?: Choice[]; content?: ReactNode }
export type Entry = Choice | ChoiceGroup

/** The group of the labels: they are also found with # before them. */
export const LABELS = 'labels'
/** The #label at the end of a text, as far as it is written. */
export const tagIn = (text: string) => /(?:^|\s)(#[^\s#]*)$/u.exec(text)?.[1] ?? ''
/** The text without it. */
export const withoutTag = (text: string) => text.slice(0, text.length - tagIn(text).length).trimEnd()

/** What begins like the word that is typed: with # only labels. */
export function likeTyped(entries: Entry[], typed: string, max = 6): Choice[] {
  const q = fold(typed.trim()), tag = q.startsWith('#'), word = tag ? q.slice(1) : q
  if (!q) return []
  const all = entries.flatMap((e): Choice[] => ('onPick' in e ? (tag ? [] : [e]) : !tag || e.key === LABELS ? (e.list ?? []) : []))
  const fits = all.filter((c) => c.on === undefined && fold(c.label).split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(word)))
  return tag ? fits : fits.slice(0, max)
}

const cell = 'flex h-10 w-full min-w-0 items-center gap-2.5 rounded-xl px-2.5 text-left text-sm transition-colors hover:bg-foreground/[0.08] pointer-coarse:h-11'
/** One entry of the window. `data-find`: the arrow keys reach it too. */
export function ChoiceCell({ icon, label, extra, n, on, more, onClick }: { icon?: ReactNode; label: string; extra?: ReactNode; n?: number; on?: boolean; /** it opens something */ more?: boolean; onClick: () => void }) {
  return (
    <div data-find className="min-w-0 rounded-xl">
      <button type="button" className={cell} aria-pressed={on} onClick={onClick}>
        {icon && <span className="flex w-5 shrink-0 justify-center leading-none text-muted-foreground [&_svg]:size-4.5">{icon}</span>}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {extra}
        {n !== undefined && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{number(n)}</span>}
        {on && <Check className="size-4 shrink-0" />}
        {more && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
      </button>
    </div>
  )
}

/** Longer names than this do not fit next to each other on a phone. */
const LONG = 14
const anyLong = (list: Entry[]) => list.some((e) => e.label.length > LONG)

/** Two next to each other, `long` ones only where there is room. The field keeps the focus while one taps. */
export const ChoiceGrid = ({ long, children }: { long?: boolean; children: ReactNode }) => (
  <div className={cn('grid gap-x-1 px-1.5', long ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-2')} onMouseDown={(e) => e.preventDefault()}>
    {children}
  </div>
)

/** The entries; a group opens in place of them. `after`: what else stands in the window while none is open. */
export function Choices({ entries, after }: { entries: Entry[]; after?: ReactNode }) {
  const [open, setOpen] = useState('')
  const group = entries.find((e): e is ChoiceGroup => e.key === open && !('onPick' in e))
  if (group)
    return (
      <div className="py-1.5">
        <button type="button" className="mx-1.5 mb-1 flex h-9 items-center gap-1 rounded-xl pr-3 pl-1.5 text-sm font-semibold hover:bg-foreground/[0.08]" title={tr('common.back')} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen('')}>
          <ChevronLeft className="size-5 text-muted-foreground" />
          {group.label}
        </button>
        {group.content ?? <ChoiceGrid long={anyLong(group.list!)}>{group.list!.map(({ key, onPick, ...c }) => <ChoiceCell key={key} {...c} onClick={() => (onPick(), setOpen(''))} />)}</ChoiceGrid>}
      </div>
    )
  return (
    <>
      {entries.length > 0 && (
        <div className="py-1.5">
          <ChoiceGrid long={anyLong(entries)}>
            {entries.map((e) => ('onPick' in e ? <ChoiceCell key={e.key} icon={e.icon} label={e.label} extra={e.extra} n={e.n} onClick={e.onPick} /> : <ChoiceCell key={e.key} icon={e.icon} label={e.label} more onClick={() => setOpen(e.key)} />))}
          </ChoiceGrid>
        </div>
      )}
      {after}
    </>
  )
}

/** Something chosen, like a word in the text of a field and as high as one line of it; the cross takes it away. */
export function FieldChip({ label, onRemove, children }: { label: string; onRemove: () => void; children: ReactNode }) {
  return (
    <span className="pointer-events-auto my-px mr-1 inline-flex h-5.5 max-w-[min(14rem,calc(100%-0.25rem))] items-center gap-1 rounded-full bg-foreground/[0.1] pr-0.5 pl-1.5 align-top text-sm leading-5.5 font-medium select-none">
      {children}
      <button
        type="button"
        className="flex size-4.5 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
        title={tr('common.remove-named', { name: label })}
        aria-label={tr('common.remove-named', { name: label })}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          onRemove()
        }}
      >
        <X className="size-3.5" />
      </button>
    </span>
  )
}
