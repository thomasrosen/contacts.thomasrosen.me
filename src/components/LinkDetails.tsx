import { useState } from 'react'
import { useApp } from '@/context'
import { MessageSquare } from 'lucide-react'
import { addProp, collator, linkApprox, liveLinks, memoDoc, propsOf, setProp, setVal, val, type Link } from '@/model/ops'
import { formatPeriod } from '@/model/period'
import { DateInput } from './DateInput'
import { cn } from '@/lib/utils'
import { InfoButton } from './Fields'
import { TextSuggest } from './TextSuggest'

const captionClass = 'w-14 shrink-0 text-sm text-muted-foreground'

/**
 * Fields of a connection. They are ordinary props of the link (like a person's fields), so each
 * one keeps who/when, its earlier values and an optional comment. A new field is one more entry.
 */
type LinkField = {
  key: string
  label: string
  input: 'text' | 'partialDate'
  placeholder: (target: 'person' | 'org', l: Link) => string
  /** always suggested for a connection to an organisation, besides what is already used */
  orgSuggestions?: string[]
}
const LINK_FIELDS: LinkField[] = [
  {
    key: 'role',
    label: 'Rolle',
    input: 'text',
    placeholder: (target) => (target === 'org' ? 'z. B. Frontend Developer' : 'z. B. beste Freundin, Mitbewohner'),
    orgSuggestions: ['Gründungsmitglied'],
  },
  {
    key: 'start',
    label: 'Von',
    input: 'partialDate',
    placeholder: () => 'JJJJ',
  },
  {
    key: 'end',
    label: 'Bis',
    input: 'partialDate',
    placeholder: (_, l) => (val(l.t, 'start') ? 'heute' : 'JJJJ'),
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
          <DateInput
            value={value}
            yearPlaceholder={field.placeholder(target, l)}
            onChange={set}
            needsYear
            approx={(prop?.get('approx') as string) ?? ''}
            onApprox={(v) => setAttr('approx', v)}
            approxUnsigned={field.key === 'start' ? 1 : -1}
          />
        ) : (
          <TextSuggest placeholder={field.placeholder(target, l)} value={value} onChange={set} suggestions={target === 'org' ? [...new Set([...suggestions, ...(field.orgSuggestions ?? [])])] : suggestions} />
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
