import { useState } from 'react'
import { useApp } from '@/context'
import { Check, ChevronDown, MessageSquare } from 'lucide-react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { addProp, collator, linkApprox, liveLinks, memoDoc, propsOf, setProp, setVal, val, type Link } from '@/model/ops'
import { APPROX_YEARS, formatPeriod, MONTH_NAMES, parseApprox, parsePartialDate, toIsoPartial } from '@/model/period'
import { cn } from '@/lib/utils'
import { InfoButton } from './Fields'
import { TextSuggest } from './TextSuggest'

const captionClass = 'w-14 shrink-0 text-sm text-muted-foreground'

const yearsText = (n: number) => `${n} ${n === 1 ? 'Jahr' : 'Jahre'}`

/**
 * "≈": how approximate a date is (0 = exact), as a small button with a menu. `later`: a start, the
 * real date may be up to that much after it; otherwise an end, the real date may be before it.
 */
function ApproxSelect({ value, year, later, onChange }: { value: number; year?: number; later?: boolean; onChange: (years: number) => void }) {
  const sign = later ? '+' : '−'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={!year}
        title={value ? `Ungefähr: bis zu ${yearsText(value)} ${later ? 'später' : 'früher'}` : 'Genau, oder ungefähr?'}
        className={cn(
          'h-8 shrink-0 rounded-md px-2 text-sm tabular-nums whitespace-nowrap outline-none disabled:opacity-40',
          value ? 'bg-amber-500/15 text-amber-800 dark:text-amber-300' : 'bg-muted/60 text-muted-foreground',
        )}
      >
        {value ? `≈ ${sign}${value} J` : '≈'}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <p className="px-2 pt-1.5 pb-2 text-xs text-muted-foreground">
          {later ? 'Begonnen frühestens' : 'Vorbei spätestens'} {year ?? 'zum eingetragenen Jahr'}, aber wann genau?
        </p>
        <DropdownMenuItem onClick={() => onChange(0)}>
          <span className="flex-1">Genaue Angabe</span>
          {!value && <Check />}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {APPROX_YEARS.map((n) => (
          <DropdownMenuItem key={n} onClick={() => onChange(n)}>
            <span className="flex-1">
              bis {yearsText(n)} {later ? 'danach' : 'davor'}
            </span>
            {year && <span className="text-xs text-muted-foreground tabular-nums">{later ? `${year}…${year + n}` : `${year - n}…${year}`}</span>}
            {value === n && <Check />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * Year (typed) + optional month (picked). Stores "YYYY" or "YYYY-MM"; a stored day is kept. With
 * onApprox, a "≈" menu after it says how approximate it is (`later`: a start, see ApproxSelect).
 */
export function PartialDateInput({
  value,
  onChange,
  placeholder,
  approx,
  onApprox,
  later,
}: {
  value: string
  onChange: (iso: string) => void
  placeholder: string
  approx?: string
  onApprox?: (years: string) => void
  later?: boolean
}) {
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
      <div className="relative min-w-0 flex-1">
        <select
          className={cn('h-8 w-full min-w-0 appearance-none rounded-md bg-muted/60 pr-7 pl-2 text-sm outline-none disabled:opacity-60', !parsed?.m && 'text-muted-foreground')}
          value={parsed?.m ?? ''}
          disabled={!parsed}
          title={parsed ? 'Monat (optional)' : 'Erst das Jahr eintragen'}
          onChange={(e) =>
            parsed &&
            onChange(
              toIsoPartial({
                y: parsed.y,
                m: e.target.value ? Number(e.target.value) : undefined,
                d: e.target.value ? parsed.d : undefined,
              }),
            )
          }
        >
          <option value="">Monat</option>
          {MONTH_NAMES.map((m, i) => (
            <option key={m} value={i + 1}>
              {m}
            </option>
          ))}
        </select>
        <ChevronDown className="pointer-events-none absolute top-1/2 right-2 size-3.5 -translate-y-1/2 text-muted-foreground" />
      </div>
      <input
        className="h-8 w-[calc(4.5ch+1rem)] shrink-0 rounded-md bg-muted/60 px-2 text-center text-sm tabular-nums outline-none placeholder:text-muted-foreground"
        inputMode="numeric"
        maxLength={4}
        placeholder={placeholder}
        value={year}
        onChange={(e) => commitYear(e.target.value.replace(/\D/g, ''))}
        onBlur={() => setDraft(null)}
      />
      {onApprox && <ApproxSelect value={parsed ? parseApprox(approx) : 0} year={parsed?.y} later={later} onChange={(n) => onApprox(n ? String(n) : '')} />}
    </div>
  )
}

/**
 * Fields of a connection. They are ordinary props of the link (like a person's fields), so each
 * one keeps who/when, its earlier values and an optional comment. A new field is one more entry.
 */
type LinkField = {
  key: string
  label: string
  input: 'text' | 'partialDate'
  placeholder: (target: 'person' | 'org', l: Link) => string
}
const LINK_FIELDS: LinkField[] = [
  {
    key: 'role',
    label: 'Rolle',
    input: 'text',
    placeholder: (target) => (target === 'org' ? 'z. B. Frontend Developer' : 'z. B. beste Freundin, Mitbewohner'),
  },
  {
    key: 'start',
    label: 'Von',
    input: 'partialDate',
    placeholder: () => 'Jahr',
  },
  {
    key: 'end',
    label: 'Bis',
    input: 'partialDate',
    placeholder: (_, l) => (val(l.t, 'start') ? 'heute' : 'Jahr'),
  },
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
  // a comment or ≈ may come before the value: the field is created for it then
  const setAttr = (attr: 'comment' | 'approx', v: string) =>
    entry ? setProp(doc, user, l.t, entry[0], attr, v) : v && addProp(doc, user, l.t, field.key, attr === 'comment' ? { comment: v } : { extra: { approx: v } })
  const suggestions =
    field.input === 'text'
      ? memoDoc(doc, 'linkValues:' + field.key, { links: true, keys: [field.key] }, () =>
          [
            ...new Set(
              liveLinks(doc)
                .map((x) => val(x.t, field.key).trim())
                .filter(Boolean),
            ),
          ].sort(collator.compare),
        )
      : []
  return (
    <div className="group flex items-start gap-3 px-3 py-1.5">
      <span className={cn(captionClass, 'mt-1.5')}>{field.label}</span>
      <div className="min-w-0 flex-1">
        {field.input === 'partialDate' ? (
          <PartialDateInput
            value={value}
            placeholder={field.placeholder(target, l)}
            onChange={set}
            approx={(prop?.get('approx') as string) ?? ''}
            onApprox={(v) => setAttr('approx', v)}
            later={field.key === 'start'}
          />
        ) : (
          <TextSuggest placeholder={field.placeholder(target, l)} value={value} onChange={set} suggestions={suggestions} />
        )}
        {(comment || commentOpen) && (
          <input
            className="w-full bg-transparent pt-1 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
            value={comment}
            placeholder="Kommentar, z. B. „ungefähr“"
            autoFocus={commentOpen && !comment}
            onChange={(e) => setAttr('comment', e.target.value)}
            onBlur={() => setCommentOpen(false)}
          />
        )}
      </div>
      <button
        className={cn('mt-1.5 hover:text-foreground', comment ? 'text-primary' : 'text-muted-foreground opacity-0 group-hover:opacity-100')}
        title="Kommentar"
        onClick={() => setCommentOpen(true)}
      >
        <MessageSquare className="size-3.5" />
      </button>
      <InfoButton prop={prop} thing={l.t} fieldKey={field.key} />
    </div>
  )
}

/** The detail rows inside a connection card, plus the resulting period ("… · 2 Jahre"). */
export function LinkDetailRows({ l, target }: { l: Link; target: 'person' | 'org' }) {
  const period = formatPeriod(val(l.t, 'start'), val(l.t, 'end'), linkApprox(l))
  return (
    <>
      {LINK_FIELDS.map((f) => (
        <DetailRow key={f.key} l={l} field={f} target={target} />
      ))}
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
    </>
  )
}
