import { tr } from '@/i18n'
import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, X } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import type { ReactNode } from 'react'
import { useApp } from '@/context'
import { categoryFits, categoryOf, catSentence, endedBy, fitDir, type CategoryInfo } from '@/model/ops'
import { formatPeriod } from '@/model/period'
import type { Direction } from '@/model/schema'
import { cn } from '@/lib/utils'
import { CategoryPicker } from './Categories'
import { Group } from './Grouped'
import { CalendarBelow, DateInput } from './DateInput'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/**
 * The two ends of a connection with an arrow between them. Undirected categories read the same
 * from both sides (↔, nothing to choose); for directed ones a tap on the arrow chooses the way it
 * points – each option shown as the sentence it makes.
 */
export function DirectionRow({
  a,
  b,
  avatarA,
  avatarB,
  cat,
  value,
  allowed = { ab: true, ba: true },
  onChange,
}: {
  a: string
  b: string
  avatarA?: ReactNode
  avatarB?: ReactNode
  cat: CategoryInfo
  value: Direction
  allowed?: { ab: boolean; ba: boolean }
  onChange: (d: Direction) => void
}) {
  const end = (name: string, avatar?: ReactNode, right?: boolean) => (
    <span className={cn('flex min-w-0 flex-1 items-center gap-2', right && 'flex-row-reverse text-right')}>
      {avatar}
      <span className="truncate text-sm font-medium">{name}</span>
    </span>
  )
  return (
    <div className="flex items-center gap-2 px-3 py-2">
      {end(a, avatarA)}
      <DirectionArrow cat={cat} value={value} allowed={allowed} names={[a, b]} onChange={onChange} />
      {end(b, avatarB, true)}
    </div>
  )
}

/** Just the arrow: ↔ for undirected categories, otherwise a button to choose the way it points. */
export function DirectionArrow({
  cat,
  value,
  allowed = { ab: true, ba: true },
  names: [a, b],
  onChange,
  large,
}: {
  cat: CategoryInfo
  value: Direction
  allowed?: { ab: boolean; ba: boolean }
  /** short names of the two ends, for the choices ("von Peter zu Lena") */
  names: [string, string]
  onChange: (d: Direction) => void
  large?: boolean
}) {
  const choice = (d: Direction) => (d === 'ab' ? tr('connectionDialog.from-to', { a, b }) : d === 'ba' ? tr('connectionDialog.from-to', { a: b, b: a }) : tr('connectionDialog.both-ways', { a, b }))
  const Icon = !cat.directed || value === 'both' ? ArrowLeftRight : value === 'ab' ? ArrowRight : ArrowLeft
  const opts: Direction[] = [...(allowed.ab ? ['ab' as const] : []), ...(allowed.ba ? ['ba' as const] : []), 'both']
  const arrowClass = cn('flex shrink-0 items-center justify-center rounded-full', large ? 'h-10 w-14' : 'h-8 w-12')
  const iconClass = large ? 'size-6' : 'size-5'
  if (!cat.directed)
    return (
      <span className={cn(arrowClass, 'text-muted-foreground')} title={tr('connectionDialog.same-for-both')}>
        <ArrowLeftRight className={iconClass} />
      </span>
    )
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn(arrowClass, 'bg-background text-foreground shadow-sm ring-1 ring-black/10 transition hover:bg-muted active:scale-95 dark:bg-muted dark:ring-white/15')} title={tr('connectionDialog.change-direction')}>
        <Icon className={iconClass} bold />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72" align="center">
        {opts.map((d) => {
          const I = d === 'ab' ? ArrowRight : d === 'ba' ? ArrowLeft : ArrowLeftRight
          return (
            <MenuItem key={d} onClick={() => onChange(d)}>
              <I />
              <span className="min-w-0 flex-1">{choice(d)}</span>
              {d === value && <Check />}
            </MenuItem>
          )
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A connection that is not written yet (or a copy of one being edited): kind, direction, details. */
export type ConnDraft = { category: string; dir: Direction; role?: string; start?: string; end?: string; note?: string }

const captionClass = 'w-14 shrink-0 text-sm text-muted-foreground'

/**
 * The fields of a connection, laid out like a card on the connection page (kind and direction, the
 * sentence, role, from/to, comment), but on a plain value: nothing is written until the caller does.
 */
export function ConnectionFields({ value: v, onChange, a, b, target }: { value: ConnDraft; onChange: (v: ConnDraft) => void; a: string; b: string; target: 'person' | 'org' }) {
  const { doc } = useApp()
  const set = (patch: Partial<ConnDraft>) => onChange({ ...v, ...patch })
  const period = formatPeriod(v.start ?? '', v.end ?? '')
  const cat = categoryOf(doc, v.category)
  const allowedFor = (c: CategoryInfo) => categoryFits(c, 'person', target)
  const sentence = (d: Direction) => catSentence(cat, endedBy(v.end), a, b, d)
  return (
    <Group>
      <div className="flex items-center gap-2 px-3 py-2.5">
        <CategoryPicker
          className="min-w-0 flex-1"
          ends={['person', target]}
          value={v.category}
          onChange={(category) => {
            const c = categoryOf(doc, category)
            set({ category, dir: fitDir(c, v.dir, allowedFor(c)) })
          }}
        />
      </div>
      <DirectionRow a={a} b={b} cat={cat} value={v.dir} allowed={allowedFor(cat)} onChange={(dir) => set({ dir })} />
      <p className="px-3 py-2 text-sm text-muted-foreground">{sentence(v.dir)}</p>
      <div className="flex items-center gap-3 px-3 py-1.5">
        <span className={captionClass}>{tr('common.role')}</span>
        <input
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
          placeholder={target === 'org' ? tr('common.example-role') : tr('common.example-connection')}
          value={v.role ?? ''}
          onChange={(e) => set({ role: e.target.value })}
        />
      </div>
      <div><CalendarBelow className="flex items-center gap-3 px-3 py-1.5">
        <span className={captionClass}>{tr('common.from')}</span>
        <DateInput value={v.start ?? ''} yearPlaceholder={tr('common.year-placeholder')} onChange={(start) => set({ start })} />
      </CalendarBelow></div>
      <div><CalendarBelow className="flex items-center gap-3 px-3 py-1.5">
        <span className={captionClass}>{tr('common.to')}</span>
        <DateInput value={v.end ?? ''} yearPlaceholder={v.start ? tr('common.today-lower') : tr('common.year-placeholder')} onChange={(end) => set({ end })} />
      </CalendarBelow></div>
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
      <div className="px-3 py-1">
        <textarea
          rows={2}
          className="min-h-12 w-full resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground"
          placeholder={tr('common.comment-connection-example')}
          value={v.note ?? ''}
          onChange={(e) => set({ note: e.target.value })}
        />
      </div>
    </Group>
  )
}

/**
 * Dialog for one connection of a contact: "Verbindung von Anna" at the top, who it is with
 * (`other`, e.g. a list of suggestions) and the connection's fields. Works on a draft, so it can
 * edit an existing connection or one that is about to be imported.
 */
export function ConnectionDialog({
  open,
  onOpenChange,
  from,
  to,
  target,
  value,
  onChange,
  other,
  onCancel,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** short name of the contact the connection belongs to */
  from: string
  /** short name of the other side */
  to: string
  target: 'person' | 'org'
  value: ConnDraft
  onChange: (v: ConnDraft) => void
  /** who the connection is with (picker); left out when that is fixed */
  other?: ReactNode
  /** X: undo what was changed in the dialog */
  onCancel?: () => void
}) {
  const close = () => onOpenChange(false)
  return (
    <SheetDialog open={open} onOpenChange={onOpenChange} label={tr('connectionDialog.title', { from })}>
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton
              title={onCancel ? tr('common.cancel') : tr('common.close')}
              onClick={() => {
                onCancel?.()
                close()
              }}
            >
              <X className="size-5" />
            </RoundButton>
          }
          title={tr('connectionDialog.title', { from })}
          help="connections"
          subtitle={tr('connectionDialog.to', { to })}
          right={
            <RoundButton green title={tr('common.done')} onClick={close}>
              <Check className="size-5" bold />
            </RoundButton>
          }
        />
        <div className="min-h-0 flex-1 overflow-y-auto pb-8">
          {other}
          <ConnectionFields value={value} onChange={onChange} a={from} b={to} target={target} />
        </div>
      </div>
    </SheetDialog>
  )
}
