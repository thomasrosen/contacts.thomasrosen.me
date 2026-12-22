import { useMemo, useState, type ReactNode } from 'react'
import { Combobox, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from '@/components/ui/combobox'
import { useApp } from '@/context'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { ORG_DATE_LABELS, ORG_FIELDS } from '@/model/fields'
import { LEGAL_FORMS, legalFormByCode, type LegalForm } from '@/model/legalForms'
import { addProp, dateWithLabel, propsOf, propValue, setProp, setVal, val } from '@/model/ops'
import { formatPeriod, parseApprox } from '@/model/period'
import type { YProp, YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { DateInput } from './DateInput'
import { FieldPeople } from './FieldPeople'
import { InfoButton } from './Fields'
import { Group } from './Grouped'

/** custom: typed in by hand, `code` is the text */
type Option = LegalForm & { custom?: boolean }
type OptionGroup = { value: string; items: Option[] }

const fold = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\s.\p{M}]+/gu, '')

/** What a form is found by, from the start of each word: "ag" is AG, not "Eingetragener Verein". The country counts too. */
const wordStarts = (text: string) => [...text.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => fold(text.slice(m.index)))
const SEARCH = new Map(LEGAL_FORMS.flatMap((g) => g.items.map((o) => [o.code, wordStarts(`${o.short} ${o.name} ${o.nonprofitShort ?? ''} ${g.value}`)] as const)))
/** From four letters on also inside a word: "stiftung" finds "Privatstiftung". */
function matches(o: Option, query: string) {
  const q = fold(query)
  return (SEARCH.get(o.code) ?? wordStarts(o.short)).some((w) => w.startsWith(q) || (q.length > 3 && w.includes(q)))
}

/** Only legal forms: whether it is non-profit is said by its own row, so there is no "gGmbH" here (typing it finds GmbH). */
function LegalFormPicker({ value, onPick }: { value: string; onPick: (o: Option | null) => void }) {
  const [query, setQuery] = useState('')
  // one object as long as the value stays: a new one would count as a new choice and reset what is typed
  const own = useMemo<Option | null>(() => (value && !legalFormByCode(value) ? { code: value, short: value, name: 'Selbst eingetragen', custom: true } : null), [value])
  const items = useMemo<OptionGroup[]>(() => {
    const q = query.trim()
    const known = LEGAL_FORMS.some((g) => g.items.some((o) => fold(o.short) === fold(q) || (!!o.nonprofitShort && fold(o.nonprofitShort) === fold(q))))
    const extra: Option[] = []
    if (q && !known && q !== value) extra.push({ code: q, short: q, name: 'Steht nicht in der Liste', custom: true })
    if (own) extra.push(own)
    return extra.length ? [...LEGAL_FORMS, { value: 'Eigene', items: extra }] : LEGAL_FORMS
  }, [query, value, own])
  const all = items.flatMap((g) => g.items)
  const selected = all.find((o) => o.code === value) ?? null
  return (
    <Combobox<Option>
      items={items}
      value={selected}
      onValueChange={onPick}
      onInputValueChange={setQuery}
      itemToStringLabel={(o) => o.short}
      isItemEqualToValue={(a, b) => a.code === b.code}
      filter={(o, q) => !q || (!!o.custom && o.code !== value) || matches(o, q)}
      autoHighlight
    >
      <ComboboxInput className="h-9 w-full" placeholder="Nicht angegeben" aria-label="Rechtsform" showClear={!!selected} />
      <ComboboxContent>
        <ComboboxEmpty>Keine Rechtsform gefunden.</ComboboxEmpty>
        <ComboboxList>
          {(g: OptionGroup) => (
            <ComboboxGroup key={g.value} items={g.items}>
              {g.value !== 'Ohne' && <ComboboxLabel className="mt-3 border-t px-1.5 pt-3 pb-1 text-base font-bold text-foreground [[data-slot=combobox-group]:first-child>&]:mt-0 [[data-slot=combobox-group]:first-child>&]:border-t-0 [[data-slot=combobox-group]:first-child>&]:pt-1">{g.value}</ComboboxLabel>}
              <ComboboxCollection>
                {(o: Option) => (
                  <ComboboxItem key={o.code} value={o}>
                    <span className="min-w-0">
                      <span className="block">{o.custom && o.code !== value ? `„${o.short}“ übernehmen` : o.short}</span>
                      <span className="block text-xs text-muted-foreground">{o.name}</span>
                    </span>
                  </ComboboxItem>
                )}
              </ComboboxCollection>
            </ComboboxGroup>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** Yes / no; tapping the chosen one again takes it back (not known). */
function YesNo({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div className="inline-flex rounded-lg bg-muted p-0.5" role="group" aria-label={label}>
      {[
        ['1', 'Ja'],
        ['0', 'Nein'],
      ].map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          className={cn('h-7 min-w-14 rounded-md px-3 text-sm transition', value === v ? 'bg-background font-medium shadow-xs dark:bg-white/20' : 'text-muted-foreground hover:text-foreground')}
          onClick={() => onChange(value === v ? '' : v)}
        >
          {text}
        </button>
      ))}
    </div>
  )
}

function Row({ thing, label, fieldKey, entry, children }: { thing: YThing; label: string; fieldKey: string; entry?: [string, YProp]; children: ReactNode }) {
  const focus = useFieldFocus(entry?.[0])
  return (
    <div className="group flex items-start gap-2 px-3 py-1.5" {...focus}>
      <span className="flex h-9 w-24 shrink-0 items-center truncate text-[11px] text-muted-foreground">{label}</span>
      <div className="relative flex min-h-9 min-w-0 flex-1 items-center">
        <FieldPeople field={entry?.[0]} />
        {children}
      </div>
      <InfoButton prop={entry?.[1]} thing={thing} fieldKey={fieldKey} className="mt-3" />
    </div>
  )
}

/** One of the dates with a fixed label: an ordinary `date` prop, created when it is first filled in. */
function DateRow({ thing, label, approxUnsigned }: { thing: YThing; label: string; approxUnsigned: 1 | -1 }) {
  const { doc, user } = useApp()
  const entry = dateWithLabel(thing, label)
  const set = (field: 'value' | 'approx', v: string) => {
    if (entry) setProp(doc, user, thing, entry[0], field, v)
    else if (v) addProp(doc, user, thing, 'date', field === 'value' ? { value: v, label } : { label, extra: { approx: v } })
  }
  return (
    <Row thing={thing} label={label} fieldKey="date" entry={entry}>
      <DateInput value={entry ? propValue(entry[1]) : ''} onChange={(v) => set('value', v)} needsYear approx={approxOf(entry)} onApprox={(v) => set('approx', v)} approxUnsigned={approxUnsigned} />
    </Row>
  )
}
const approxOf = (entry: [string, YProp] | undefined) => String(entry?.[1].get('approx') ?? '')

/** What an organisation is and how long it has existed: legal form, non-profit, founded, dissolved. */
export function OrgDetails({ thing }: { thing: YThing }) {
  const { doc, user } = useApp()
  const nonprofit = val(thing, 'nonprofit')
  const founded = dateWithLabel(thing, ORG_DATE_LABELS.founded), dissolved = dateWithLabel(thing, ORG_DATE_LABELS.dissolved)
  const period = formatPeriod(founded ? propValue(founded[1]) : '', dissolved ? propValue(dissolved[1]) : '', { start: parseApprox(approxOf(founded)), end: parseApprox(approxOf(dissolved), -1) })
  return (
    <Group>
      <Row thing={thing} label={ORG_FIELDS.legalForm.label} fieldKey="legalForm" entry={propsOf(thing, 'legalForm')[0]}>
        <LegalFormPicker value={val(thing, 'legalForm')} onPick={(o) => setVal(doc, user, thing, 'legalForm', o?.code ?? '')} />
      </Row>
      <Row thing={thing} label={ORG_FIELDS.nonprofit.label} fieldKey="nonprofit" entry={propsOf(thing, 'nonprofit')[0]}>
        <YesNo label="Gemeinnützig" value={nonprofit} onChange={(v) => setVal(doc, user, thing, 'nonprofit', v)} />
      </Row>
      <DateRow thing={thing} label={ORG_DATE_LABELS.founded} approxUnsigned={1} />
      <DateRow thing={thing} label={ORG_DATE_LABELS.dissolved} approxUnsigned={-1} />
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
    </Group>
  )
}
