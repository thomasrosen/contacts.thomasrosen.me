import { wordText } from '@/model/words'
import { tr } from '@/i18n'
import { Check } from '@/components/icons'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { dateInWords, dateLabel, sortDates, type OwnDate } from '@/model/dates'
import type { FieldDef } from '@/model/fields'
import { addProp, propsOf, propValue, removeProp, setProp } from '@/model/ops'
import { parseApprox } from '@/model/period'
import type { YProp, YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { DateInput } from './DateInput'
import { FieldPeople } from './FieldPeople'
import { InfoButton, LabelInput, labelSuggestions } from './Fields'
import { AddRowContent, addRowClass, fieldBox, Group, RemoveButton, useReadOnly } from './Grouped'
import { Markdown } from './Markdown'
import { pickOf } from './picks'

/** dates that end something: an approximation stored without a sign (older data) means "earlier" there */
const ENDS = /^(todestag|aufgelöst)$/i
const labelOf = (p: YProp) => String(p.get('label') ?? '').trim()

/** One date: what it is, the day, and what it means today ("36 Jahre alt"). A tap opens it for editing. */
function DateRow({ thing, def, date, all, prop, editing, onEdit }: { thing: YThing; def: FieldDef; date: OwnDate; all: OwnDate[]; prop: YProp; editing: boolean; onEdit: (open: boolean) => void }) {
  const { doc, user } = useApp()
  const focus = useFieldFocus(date.id)
  const comment = String(prop.get('comment') ?? '')
  const set = (field: 'value' | 'label' | 'approx' | 'comment', v: string) => setProp(doc, user, thing, date.id, field, v)
  const words = dateInWords(date, all), read = useReadOnly()
  if (read && !words.date) return null
  return (
    <div data-pick={read ? pickOf(prop) : undefined} className="group flex items-start gap-2 px-3 py-2" {...focus}>
      <RemoveButton title={tr('common.date-remove')} onClick={() => removeProp(doc, user, thing, date.id)} />
      <div className={cn('relative min-w-0 flex-1 text-sm leading-snug', !editing && !read && 'pt-1')}>
        <FieldPeople field={date.id} />
        {editing ? (
          <div className="grid gap-1.5">
            <LabelInput def={def} value={String(prop.get('label') ?? '')} onChange={(v) => set('label', v)} placeholder={tr('common.what-was-there')} className={cn(fieldBox, 'h-8 w-full px-2 focus-within:ring-2 focus-within:ring-ring/40 [&>button]:right-1.5 [&>button]:opacity-100')} inputClassName="font-medium text-foreground placeholder:text-muted-foreground/60" />
            <DateInput value={date.value} onChange={(v) => set('value', v)} approx={String(prop.get('approx') ?? '')} onApprox={(v) => set('approx', v)} approxUnsigned={ENDS.test(date.label) ? -1 : 1} autoFocus={!date.value} />
            <div className="flex items-center gap-2">
              <input
                className={cn(fieldBox, 'h-8 min-w-0 flex-1 px-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:ring-2 focus:ring-ring/40')}
                value={comment}
                placeholder={tr('common.note')}
                onChange={(e) => set('comment', e.target.value)}
              />
              <Button size="sm" variant="secondary" onClick={() => onEdit(false)}>
                <Check /> {tr('common.done')}
              </Button>
            </div>
          </div>
        ) : (
          <button className="block w-full rounded-sm text-left" title={read ? undefined : tr('common.edit')} disabled={read} onClick={() => onEdit(true)}>
            <span className="flex items-center gap-2">
              <span className="min-w-0 truncate font-medium">{wordText(doc, dateLabel(date.label)) || def.label}</span>
              {words.soon && <span className="shrink-0 rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs leading-none font-medium text-primary">{words.soon}</span>}
            </span>
            <span className="block text-muted-foreground">{[words.date || tr('common.no-date-yet-lower'), words.note].filter(Boolean).join(' · ')}</span>
            {comment && <span className="block text-xs break-words text-muted-foreground italic"><Markdown text={comment} /></span>}
          </button>
        )}
      </div>
      <InfoButton prop={prop} thing={thing} fieldKey={def.key} />
    </div>
  )
}

/**
 * The dates that belong to a person or an organisation itself (birth, death, wedding, founding …),
 * in the order they happened. Periods of jobs, homes and connections stay where those are.
 */
export function OwnDates({ thing, def, lastAdded }: { thing: YThing; def: FieldDef; lastAdded: string | null }) {
  const { doc, user } = useApp()
  const read = useReadOnly()
  const props = new Map(propsOf(thing, def.key))
  const all: OwnDate[] = [...props].map(([id, p]) => ({ id, label: labelOf(p), value: propValue(p), approx: parseApprox(String(p.get('approx') ?? ''), ENDS.test(labelOf(p)) ? -1 : 1) }))
  const sorted = sortDates(all)
  // the row being edited; the order stays as it was then, so it does not jump away while typing
  const [edit, setEdit] = useState<{ id: string; order: string[] } | null>(null)
  const [seen, setSeen] = useState<string | null>(null)
  if (lastAdded !== seen) {
    setSeen(lastAdded)
    if (lastAdded && props.has(lastAdded)) setEdit({ id: lastAdded, order: sorted.map((d) => d.id) })
  }
  if (!all.length) return null
  const editing = edit && props.has(edit.id) ? edit : null
  const place = (id: string) => {
    const i = editing?.order.indexOf(id) ?? -1
    return i < 0 ? Infinity : i
  }
  const shown = editing ? [...sorted].sort((a, b) => place(a.id) - place(b.id) || 0) : sorted
  const used = new Set(all.map((d) => d.label.toLowerCase()))
  const add = (label: string) => {
    const id = addProp(doc, user, thing, def.key, { label: label || undefined })
    setEdit({ id, order: [...shown.map((d) => d.id), id] })
  }
  return (
    <Group help="events" title={tr('ownDates.title')}>
      {shown.map((d) => (
        <DateRow key={d.id} thing={thing} def={def} date={d} all={all} prop={props.get(d.id)!} editing={editing?.id === d.id} onEdit={(open) => setEdit(open ? { id: d.id, order: shown.map((x) => x.id) } : null)} />
      ))}
      {!read && <DropdownMenu>
        <DropdownMenuTrigger className={addRowClass} aria-label={tr('common.date-add')}>
          <AddRowContent label={tr('common.date')} />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-56">
          {labelSuggestions(doc, def)
            .filter((label) => label && !used.has(label.toLowerCase()))
            .map((label) => (
              <MenuItem key={label} onClick={() => add(label)}>
                {wordText(doc, label)}
              </MenuItem>
            ))}
          <MenuSeparator />
          <MenuItem onClick={() => add('')}>{tr('ownDates.own')}</MenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </Group>
  )
}
