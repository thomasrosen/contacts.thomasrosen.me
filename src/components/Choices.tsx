import { number, tr } from '@/i18n'
import { ChevronLeft, ChevronRight, X } from '@/components/icons'
import { useState, type MouseEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { fold } from '@/model/text'
import { PickBadge, pressRows } from './ViewOptions'

/*
 * What a search can be narrowed down to with a tap, in the small window at its field: for the search of a
 * view (Search.tsx) and that of a list (ListFind.tsx). Only what is possible right now is in it.
 */

/** Adds something to the field. */
export type Choice = { key: string; label: string; icon?: ReactNode; /** something small after its name */ extra?: ReactNode; /** how many have it */ n?: number; onPick: () => void }
/** Several of a kind behind one entry. */
export type ChoiceGroup = { key: string; label: string; icon: ReactNode; list: Choice[] }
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
  const all = entries.flatMap((e): Choice[] => ('onPick' in e ? (tag ? [] : [e]) : !tag || e.key === LABELS ? e.list : []))
  const fits = all.filter((c) => fold(c.label).split(/[^\p{L}\p{N}]+/u).some((w) => w.startsWith(word)))
  return tag ? fits : fits.slice(0, max)
}

/** One line of the window, to be pressed anywhere. `data-find`: the arrow keys reach it too. */
export function ChoiceLine({ icon, label, sub, extra, n, more, onClick }: { icon?: ReactNode; label: string; sub?: string; extra?: ReactNode; n?: number; /** it opens something */ more?: boolean; onClick: () => void }) {
  return (
    <div data-find className="min-w-0">
      <button type="button" className="flex min-h-10 w-full min-w-0 items-center gap-2.5 px-3 py-1 text-left text-sm pointer-coarse:min-h-11" onClick={onClick}>
        {icon && <span className="flex w-5 shrink-0 justify-center leading-none text-muted-foreground [&_svg]:size-4.5">{icon}</span>}
        <span className="min-w-0 flex-1">
          <span className="block truncate">{label}</span>
          {sub && <span className="block truncate text-xs text-muted-foreground">{sub}</span>}
        </span>
        {extra}
        {n !== undefined && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{number(n)}</span>}
        {more && <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
      </button>
    </div>
  )
}

// the field keeps the focus while one taps
const keepFocus = (e: MouseEvent) => e.preventDefault()
/** Below each other, never side by side. */
export const ChoiceList = ({ children }: { children: ReactNode }) => <div className={cn(pressRows, 'px-2.5')} onMouseDown={keepFocus}>{children}</div>
/** What is chosen with one tap, as badges. */
export const ChoiceCloud = ({ list, onPicked }: { list: Choice[]; onPicked?: () => void }) => (
  <div className="flex flex-wrap gap-1.5 px-2.5" onMouseDown={keepFocus}>
    {list.map(({ key, onPick, ...c }) => <PickBadge key={key} {...c} onClick={() => (onPick(), onPicked?.())} />)}
  </div>
)
/** What the window is about, as its heading; with `onBack` the way back to what it was opened from. */
export const ChoiceTitle = ({ children, onBack }: { children: ReactNode; onBack?: () => void }) =>
  onBack ? (
    <button type="button" className="mx-1.5 flex h-9 items-center gap-1 self-start rounded-full pr-3.5 pl-1.5 text-base font-semibold hover:bg-foreground/[0.1]" title={tr('common.back')} onMouseDown={keepFocus} onClick={onBack}>
      <ChevronLeft className="size-5 text-muted-foreground" />
      {children}
    </button>
  ) : (
    <h2 className="flex h-9 items-center px-4 text-base font-semibold">{children}</h2>
  )

/**
 * The filters there are, under a heading that says so: first what is chosen with one tap, then what holds several,
 * which open in place of all of it. `before` and `after`: what else stands in the window while none is open.
 */
export function Choices({ entries, before, after, onBack }: { entries: Entry[]; before?: ReactNode; after?: ReactNode; onBack?: () => void }) {
  const [open, setOpen] = useState('')
  const group = entries.find((e): e is ChoiceGroup => e.key === open && 'list' in e)
  if (group)
    return (
      <div className="grid gap-1 pt-1.5 pb-2.5">
        <ChoiceTitle onBack={() => setOpen('')}>{group.label}</ChoiceTitle>
        <ChoiceList>{group.list.map(({ key, onPick, ...c }) => <ChoiceLine key={key} {...c} onClick={() => (onPick(), setOpen(''))} />)}</ChoiceList>
      </div>
    )
  const single = entries.filter((e): e is Choice => 'onPick' in e), groups = entries.filter((e): e is ChoiceGroup => 'list' in e)
  return (
    <>
      {(entries.length > 0 || before || onBack) && (
        <div className="grid gap-2 pt-1.5 pb-2.5">
          <ChoiceTitle onBack={onBack}>{tr('search.filter')}</ChoiceTitle>
          {before}
          {single.length > 0 && <ChoiceCloud list={single} />}
          {groups.length > 0 && <ChoiceList>{groups.map((g) => <ChoiceLine key={g.key} icon={g.icon} label={g.label} more onClick={() => setOpen(g.key)} />)}</ChoiceList>}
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
