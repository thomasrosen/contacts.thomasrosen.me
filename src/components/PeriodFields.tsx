import { tr } from '@/i18n'
import { CalendarDays, MessageSquare } from '@/components/icons'
import { useState } from 'react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useApp } from '@/context'
import { addressPeriod, approxKey, commentKey } from '@/model/address'
import { setProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { MiniNote } from './comments/Comments'
import { CalendarBelow, DateInput } from './DateInput'

/** A comment under one field of the address, opened from the small speech bubble in it. */
export function FieldComment({ value, open, onChange, onClose }: { value: string; open: boolean; onChange: (v: string) => void; onClose: () => void }) {
  if (!value && !open) return null
  return (
    <MiniNote className="px-2.5 pt-0.5"><input
      className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground/50"
      value={value}
      placeholder={tr('common.comment-approx-example')}
      autoFocus={open && !value}
      onChange={(e) => onChange(e.target.value)}
      onBlur={() => {
        // only once it is finished: while typing, the space after a word has to stay
        if (value !== value.trim()) onChange(value.trim())
        onClose()
      }}
    /></MiniNote>
  )
}

export function CommentToggle({ has, onClick, className }: { has: boolean; onClick: () => void; className?: string }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      className={cn('flex size-5 shrink-0 items-center justify-center rounded hover:text-foreground', has ? 'text-comment' : 'text-muted-foreground/60 opacity-0 group-hover/ff:opacity-100', className)}
      title={tr('common.note')}
      onClick={onClick}
    >
      <MessageSquare className="size-3" />
    </button>
  )
}

/** Von / Bis with its comment. */
function DateRow({ label, value, placeholder, onChange, comment, onComment, approx, onApprox }: { label: string; value: string; placeholder: string; onChange: (v: string) => void; comment: string; onComment: (v: string) => void; approx: string; onApprox: (v: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="group/ff">
      <CalendarBelow className="flex items-center gap-2">
        <span className="w-8 shrink-0 text-sm text-muted-foreground">{label}</span>
        <DateInput value={value} yearPlaceholder={placeholder} onChange={onChange} approx={approx} onApprox={onApprox} approxUnsigned={label === tr('common.from') ? 1 : -1} className="flex-1" />
        <CommentToggle has={!!comment} onClick={() => setOpen(true)} />
      </CalendarBelow>
      <div className="pl-8">
        <FieldComment value={comment} open={open} onChange={onComment} onClose={() => setOpen(false)} />
      </div>
    </div>
  )
}

/** From when to when an entry holds (an address, a label, a phone number …), kept in the entry itself. */
export function PeriodFields({ thing, propId, prop, period = addressPeriod(prop) }: { thing: YThing; propId: string; prop: YProp; /** how it reads, if not as usual */ period?: string }) {
  const { doc, user } = useApp()
  // as it was typed, or the space after a word would be gone before the next one
  const get = (k: string) => String(prop.get(k) ?? '')
  const set = (k: string) => (v: string) => setProp(doc, user, thing, propId, k, v)
  return (
    <>
      {(['start', 'end'] as const).map((k) => (
        <DateRow
          key={k}
          label={k === 'start' ? tr('common.from') : tr('common.to')}
          value={get(k)}
          placeholder={k === 'end' && get('start') ? tr('common.today-lower') : tr('common.year-placeholder')}
          onChange={set(k)}
          comment={get(commentKey(k))}
          onComment={set(commentKey(k))}
          approx={get(approxKey(k))}
          onApprox={set(approxKey(k))}
        />
      ))}
      {period && <p className="pl-10 text-xs text-muted-foreground">{period}</p>}
    </>
  )
}

/** The small calendar of a row: a tap says from when to when it holds. */
export function PeriodButton({ thing, propId, prop, className }: { thing: YThing; propId: string; prop: YProp; className?: string }) {
  return (
    <Popover>
      <PopoverTrigger className={cn('shrink-0 text-muted-foreground/40 hover:text-muted-foreground data-popup-open:text-foreground', className)} title={tr('field.period')} aria-label={tr('field.period')}>
        <CalendarDays className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 max-w-[calc(100vw-1.5rem)] gap-1 px-3 py-2">
        <PeriodFields thing={thing} propId={propId} prop={prop} />
      </PopoverContent>
    </Popover>
  )
}
