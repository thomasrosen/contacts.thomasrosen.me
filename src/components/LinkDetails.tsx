import { Fragment, useState } from 'react'
import { useApp } from '@/context'
import { MessageSquare } from 'lucide-react'
import { addDetail, detailOf, detailVal, linkApprox, setDetail, setProp, val, type Link, type LinkDetailKey, dateVal } from '@/model/ops'
import { formatPeriod } from '@/model/period'
import { roleSuggestions } from '@/model/orgTree'
import { roleTypeOf, setRoleType } from '@/model/roles'
import { DateInput } from './DateInput'
import { cn } from '@/lib/utils'
import { InfoButton } from './Fields'
import { RoleTypeSelect } from './Roles'
import { TextSuggest } from './TextSuggest'

const captionClass = 'w-14 shrink-0 text-sm text-muted-foreground'

/** What is connected: two persons, a person and an organisation, or two organisations. */
export type LinkTarget = 'person' | 'org' | 'orgs'

/**
 * Fields of a connection. They are ordinary props of the link (like a person's fields and dates), so each
 * one keeps who/when, its earlier values and an optional comment. A new field is one more entry.
 */
type LinkField = {
  key: LinkDetailKey
  label: string
  input: 'text' | 'partialDate'
  placeholder: (target: LinkTarget, l: Link) => string
}
const LINK_FIELDS: LinkField[] = [
  {
    key: 'role',
    label: 'Rolle',
    input: 'text',
    placeholder: (target) => (target === 'orgs' ? 'z. B. Landesverband, Tochterfirma' : target === 'org' ? 'z. B. Frontend Developer' : 'z. B. beste Freundin, Mitbewohner'),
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
    placeholder: (_, l) => (dateVal(l.t, 'start') ? 'heute' : 'JJJJ'),
  },
]

/** caption · input · comment button · info (who changed it when, earlier values) */
function DetailRow({ l, field, target }: { l: Link; field: LinkField; target: LinkTarget }) {
  const { doc, user } = useApp()
  const [commentOpen, setCommentOpen] = useState(false)
  const entry = detailOf(l.t, field.key)
  const prop = entry?.[1]
  const comment = (prop?.get('comment') as string) ?? ''
  const value = detailVal(l.t, field.key)
  /** the type of a suggested role, when its name doesn't say it already */
  const markOf = (role: string) => {
    const label = roleTypeOf(doc, role)?.label
    return label?.toLowerCase() === role.toLowerCase() ? undefined : label
  }
  const set = (v: string) => setDetail(doc, user, l.t, field.key, v)
  // a comment or ≈ may come before the value: the field is created for it then
  const setAttr = (attr: 'comment' | 'approx', v: string) =>
    entry ? setProp(doc, user, l.t, entry[0], attr, v) : v && addDetail(doc, user, l.t, field.key, attr === 'comment' ? { comment: v } : { extra: { approx: v } })
  return (
    <div className="group flex items-start gap-3 px-3 py-1.5">
      <span className={cn(captionClass, 'mt-1.5')}>{field.key === 'role' && target === 'orgs' ? 'Art' : field.label}</span>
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
          <TextSuggest placeholder={field.placeholder(target, l)} value={value} onChange={set} suggestions={roleSuggestions(doc, l)} mark={(r) => (target === 'org' ? markOf(r) : undefined)} />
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

/** The type of the role: said about the role, so it counts for everybody who has it. */
function RoleTypeRow({ role }: { role: string }) {
  const { doc, user, openRoles } = useApp()
  if (!role) return null
  return (
    <div className="flex items-start gap-3 px-3 py-1.5">
      <span className={cn(captionClass, 'mt-2')}>Art der Rolle</span>
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex">
          <RoleTypeSelect value={roleTypeOf(doc, role)} onChange={(type) => setRoleType(doc, user, role, type)} />
        </div>
        <span className="text-xs text-muted-foreground">
          Gilt für alle mit der Rolle „{role}“.{' '}
          <button type="button" className="underline underline-offset-2 hover:text-foreground" onClick={openRoles}>
            Alle Rollen…
          </button>
        </span>
      </div>
    </div>
  )
}

/** The detail rows inside a connection card, plus the resulting period ("… · 2 Jahre"). */
export function LinkDetailRows({ l, target }: { l: Link; target: LinkTarget }) {
  const period = formatPeriod(dateVal(l.t, 'start'), dateVal(l.t, 'end'), linkApprox(l))
  return (
    <>
      {LINK_FIELDS.map((f) => (
        <Fragment key={f.key}>
          <DetailRow l={l} field={f} target={target} />
          {f.key === 'role' && target === 'org' && <RoleTypeRow role={val(l.t, 'role').trim()} />}
        </Fragment>
      ))}
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
    </>
  )
}
