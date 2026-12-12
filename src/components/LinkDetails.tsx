import { useState } from 'react'
import { useApp } from '@/context'
import { MessageSquare } from 'lucide-react'
import { liveLinks, propsOf, setProp, setVal, val, type Link } from '@/model/ops'
import { formatPeriod, MONTH_NAMES, parsePartialDate, toIsoPartial } from '@/model/period'
import { cn } from '@/lib/utils'
import { InfoButton } from './Fields'

const captionClass = 'w-14 shrink-0 text-sm text-muted-foreground'

/** Year (typed) + optional month (picked). Stores "YYYY" or "YYYY-MM"; a stored day is kept. */
export function PartialDateInput({ value, onChange, placeholder }: { value: string; onChange: (iso: string) => void; placeholder: string }) {
  const parsed = parsePartialDate(value)
  // a half-typed year ("20") stays local until it has four digits
  const [draft, setDraft] = useState<string | null>(null)
  const year = draft ?? (parsed ? String(parsed.y) : '')
  const commitYear = (y: string) => {
    if (!y) onChange('')
    else if (/^\d{4}$/.test(y)) onChange(toIsoPartial({ ...(parsed ?? {}), y: Number(y) }))
    else return setDraft(y)
    setDraft(null)
  }
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <select
        className={cn('h-8 min-w-0 flex-1 rounded-md bg-muted/60 px-2 text-sm outline-none', !parsed?.m && 'text-muted-foreground')}
        value={parsed?.m ?? ''}
        disabled={!parsed}
        title={parsed ? 'Monat (optional)' : 'Erst das Jahr eintragen'}
        onChange={(e) => parsed && onChange(toIsoPartial({ y: parsed.y, m: e.target.value ? Number(e.target.value) : undefined, d: e.target.value ? parsed.d : undefined }))}
      >
        <option value="">Monat</option>
        {MONTH_NAMES.map((m, i) => (
          <option key={m} value={i + 1}>
            {m}
          </option>
        ))}
      </select>
      <input
        className="h-8 w-20 shrink-0 rounded-md bg-muted/60 px-2 text-sm tabular-nums outline-none placeholder:text-muted-foreground"
        inputMode="numeric"
        maxLength={4}
        placeholder={placeholder}
        value={year}
        onChange={(e) => commitYear(e.target.value.replace(/\D/g, ''))}
        onBlur={() => setDraft(null)}
      />
    </div>
  )
}

/**
 * Fields of a connection. They are ordinary props of the link (like a person's fields), so each
 * one keeps who/when, its earlier values and an optional comment. A new field is one more entry.
 */
type LinkField = { key: string; label: string; input: 'text' | 'partialDate'; placeholder: (target: 'person' | 'org', l: Link) => string }
const LINK_FIELDS: LinkField[] = [
  { key: 'role', label: 'Rolle', input: 'text', placeholder: (target) => (target === 'org' ? 'z. B. Frontend Developer' : 'z. B. beste Freundin, Mitbewohner') },
  { key: 'start', label: 'Von', input: 'partialDate', placeholder: () => 'Jahr' },
  { key: 'end', label: 'Bis', input: 'partialDate', placeholder: (_, l) => (val(l.t, 'start') ? 'heute' : 'Jahr') },
]

/** caption · input · comment button · info (who changed it when, earlier values) */
function DetailRow({ l, field, target }: { l: Link; field: LinkField; target: 'person' | 'org' }) {
  const { doc, user } = useApp()
  const [commentOpen, setCommentOpen] = useState(false)
  const entry = propsOf(l.t, field.key)[0]
  const prop = entry?.[1]
  const comment = (prop?.get('comment') as string) ?? ''
  const value = val(l.t, field.key)
  const set = (v: string) => setVal(doc, user, l.t, field.key, v)
  const listId = `link-${field.key}-${l.id}`
  const suggestions =
    field.input === 'text' ? [...new Set(liveLinks(doc).map((x) => val(x.t, field.key).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de')) : []
  return (
    <div className="group flex items-start gap-3 px-3 py-1.5">
      <span className={cn(captionClass, 'mt-1.5')}>{field.label}</span>
      <div className="min-w-0 flex-1">
        {field.input === 'partialDate' ? (
          <PartialDateInput value={value} placeholder={field.placeholder(target, l)} onChange={set} />
        ) : (
          <>
            <input
              className="w-full bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground/60"
              list={listId}
              placeholder={field.placeholder(target, l)}
              value={value}
              onChange={(e) => set(e.target.value)}
            />
            <datalist id={listId}>
              {suggestions.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </>
        )}
        {(comment || commentOpen) && entry && (
          <input
            className="w-full bg-transparent pt-1 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
            value={comment}
            placeholder="Kommentar, z. B. „ungefähr“"
            autoFocus={commentOpen && !comment}
            onChange={(e) => setProp(doc, user, l.t, entry[0], 'comment', e.target.value)}
            onBlur={() => setCommentOpen(false)}
          />
        )}
      </div>
      {entry && (
        <button
          className={cn('mt-1.5 hover:text-foreground', comment ? 'text-primary' : 'text-muted-foreground opacity-0 group-hover:opacity-100')}
          title="Kommentar"
          onClick={() => setCommentOpen(true)}
        >
          <MessageSquare className="size-3.5" />
        </button>
      )}
      <InfoButton prop={prop} thing={l.t} fieldKey={field.key} />
    </div>
  )
}

/** The detail rows inside a connection card, plus the resulting period ("… · 2 Jahre"). */
export function LinkDetailRows({ l, target }: { l: Link; target: 'person' | 'org' }) {
  const period = formatPeriod(val(l.t, 'start'), val(l.t, 'end'))
  return (
    <>
      {LINK_FIELDS.map((f) => (
        <DetailRow key={f.key} l={l} field={f} target={target} />
      ))}
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
    </>
  )
}
