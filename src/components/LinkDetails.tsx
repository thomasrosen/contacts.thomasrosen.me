import { useState } from 'react'
import { useApp } from '@/context'
import { liveLinks, setVal, val, type Link } from '@/model/ops'
import { formatPeriod, MONTH_NAMES, parsePartialDate, toIsoPartial } from '@/model/period'
import { cn } from '@/lib/utils'

const rowClass = 'flex items-center gap-3 px-3 py-1.5'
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

/** Role, start and end of one connection – the rows inside a connection card. */
export function LinkDetailRows({ l, target }: { l: Link; target: 'person' | 'org' }) {
  const { doc, user } = useApp()
  const start = val(l.t, 'start'), end = val(l.t, 'end')
  const period = formatPeriod(start, end)
  const roles = [...new Set(liveLinks(doc).map((x) => val(x.t, 'role').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'de'))
  const listId = `roles-${l.id}`
  return (
    <>
      <div className={rowClass}>
        <span className={captionClass}>Rolle</span>
        <input
          className="min-w-0 flex-1 bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground/60"
          list={listId}
          placeholder={target === 'org' ? 'z. B. Frontend Developer' : 'z. B. beste Freundin, Mitbewohner'}
          value={val(l.t, 'role')}
          onChange={(e) => setVal(doc, user, l.t, 'role', e.target.value)}
        />
        <datalist id={listId}>
          {roles.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </div>
      <div className={rowClass}>
        <span className={captionClass}>Von</span>
        <PartialDateInput value={start} placeholder="Jahr" onChange={(v) => setVal(doc, user, l.t, 'start', v)} />
      </div>
      <div className={rowClass}>
        <span className={captionClass}>Bis</span>
        <PartialDateInput value={end} placeholder={start ? 'heute' : 'Jahr'} onChange={(v) => setVal(doc, user, l.t, 'end', v)} />
      </div>
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
    </>
  )
}
