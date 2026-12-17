import { ArrowLeft, ArrowLeftRight, ArrowRight, Check, X } from 'lucide-react'
import type { ReactNode } from 'react'
import { useApp } from '@/context'
import { categoryOf, linkSentence } from '@/model/ops'
import { formatPeriod } from '@/model/period'
import type { Direction } from '@/model/schema'
import { cn } from '@/lib/utils'
import { CategoryPicker } from './Categories'
import { Group } from './Grouped'
import { PartialDateInput } from './LinkDetails'
import { RoundButton, SheetDialog, SheetHeader } from './SheetDialog'

/** Segmented control: A → B · A ↔ B · B → A */
export function DirectionPicker({ a, b, value, onChange }: { a: string; b: string; value: Direction; onChange: (d: Direction) => void }) {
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
  return (
    <Group>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
        <CategoryPicker className="max-w-52" target={target} value={v.category} onChange={(category) => set({ category })} />
        {target === 'person' && <DirectionPicker a={a} b={b} value={v.dir} onChange={(dir) => set({ dir })} />}
      </div>
      <p className="px-3 py-2 text-sm text-muted-foreground">{linkSentence(a, b, categoryOf(doc, v.category).label, target === 'org' ? 'ab' : v.dir)}</p>
      <div className="flex items-center gap-3 px-3 py-1.5">
        <span className={captionClass}>Rolle</span>
        <input
          className="h-8 min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
          placeholder={target === 'org' ? 'z. B. Frontend Developer' : 'z. B. beste Freundin, Mitbewohner'}
          value={v.role ?? ''}
          onChange={(e) => set({ role: e.target.value })}
        />
      </div>
      <div className="flex items-center gap-3 px-3 py-1.5">
        <span className={captionClass}>Von</span>
        <PartialDateInput value={v.start ?? ''} placeholder="Jahr" onChange={(start) => set({ start })} />
      </div>
      <div className="flex items-center gap-3 px-3 py-1.5">
        <span className={captionClass}>Bis</span>
        <PartialDateInput value={v.end ?? ''} placeholder={v.start ? 'heute' : 'Jahr'} onChange={(end) => set({ end })} />
      </div>
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
      <div className="px-3 py-1">
        <textarea
          rows={2}
          className="min-h-12 w-full resize-none bg-transparent py-2 text-sm outline-none placeholder:text-muted-foreground"
          placeholder="Kommentar, z. B. wobei, woher, …"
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
    <SheetDialog open={open} onOpenChange={onOpenChange} label={`Verbindung von ${from}`}>
      <div className="flex min-w-0 flex-1 flex-col">
        <SheetHeader
          left={
            <RoundButton
              title={onCancel ? 'Abbrechen' : 'Schließen'}
              onClick={() => {
                onCancel?.()
                close()
              }}
            >
              <X className="size-5" />
            </RoundButton>
          }
          title={`Verbindung von ${from}`}
          subtitle={`zu ${to}`}
          right={
            <RoundButton green title="Fertig" onClick={close}>
              <Check className="size-5" strokeWidth={3} />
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
