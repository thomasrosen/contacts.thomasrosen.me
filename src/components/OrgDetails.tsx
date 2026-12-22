import { useMemo, useState, type ReactNode } from 'react'
import { Combobox, ComboboxCollection, ComboboxContent, ComboboxEmpty, ComboboxGroup, ComboboxInput, ComboboxItem, ComboboxLabel, ComboboxList } from '@/components/ui/combobox'
import { useApp } from '@/context'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { ORG_FIELDS } from '@/model/fields'
import { LEGAL_FORMS, legalFormByCode, type LegalForm } from '@/model/legalForms'
import { addProp, propsOf, setProp, setVal, val } from '@/model/ops'
import { formatPeriod, parseApprox } from '@/model/period'
import type { YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { DateInput } from './DateInput'
import { FieldPeople } from './FieldPeople'
import { InfoButton } from './Fields'
import { Group } from './Grouped'

/** nonprofit: the form as non-profit ("gGmbH"); custom: typed in by hand, `code` is the text */
type Option = LegalForm & { nonprofit?: boolean; custom?: boolean }
type OptionGroup = { value: string; items: Option[] }

const OPTIONS: OptionGroup[] = LEGAL_FORMS.map((g) => ({
  value: g.value,
  // "gGmbH" can be found and picked like a form, but stores GmbH + non-profit
  items: g.items.flatMap((x): Option[] => (x.nonprofitShort ? [x, { ...x, short: x.nonprofitShort, name: `Gemeinnützige ${x.name}`, nonprofit: true }] : [x])),
}))
const keyOf = (o: Option) => o.code + (o.nonprofit ? '+' : '')
const fold = (s: string) => s.toLowerCase().replace(/[\s.]+/g, '')

function LegalFormPicker({ value, nonprofit, onPick }: { value: string; nonprofit: boolean; onPick: (o: Option | null) => void }) {
  const [query, setQuery] = useState('')
  // one object as long as the value stays: a new one would count as a new choice and reset what is typed
  const own = useMemo<Option | null>(() => (value && !legalFormByCode(value) ? { code: value, short: value, custom: true } : null), [value])
  const items = useMemo(() => {
    const q = query.trim()
    const known = OPTIONS.some((g) => g.items.some((o) => fold(o.short) === fold(q)))
    const extra: Option[] = []
    if (q && !known && q !== value) extra.push({ code: q, short: q, custom: true })
    if (own) extra.push(own)
    return extra.length ? [...OPTIONS, { value: 'Eigene', items: extra }] : OPTIONS
  }, [query, value, own])
  const all = items.flatMap((g) => g.items)
  const selected = all.find((o) => o.code === value && !!o.nonprofit === (nonprofit && !!o.nonprofitShort)) ?? null
  return (
    <Combobox<Option>
      items={items}
      value={selected}
      onValueChange={onPick}
      onInputValueChange={setQuery}
      itemToStringLabel={(o) => o.short}
      isItemEqualToValue={(a, b) => keyOf(a) === keyOf(b)}
      filter={(o, q) => !q || (!!o.custom && o.code !== value) || fold(`${o.short} ${o.name ?? ''}`).includes(fold(q))}
      autoHighlight
    >
      <ComboboxInput className="h-9 w-full" placeholder="Nicht angegeben" aria-label="Rechtsform" showClear={!!selected} />
      <ComboboxContent>
        <ComboboxEmpty>Keine Rechtsform gefunden.</ComboboxEmpty>
        <ComboboxList>
          {(g: OptionGroup) => (
            <ComboboxGroup key={g.value} items={g.items}>
              {g.value !== 'Ohne' && <ComboboxLabel>{g.value}</ComboboxLabel>}
              <ComboboxCollection>
                {(o: Option) => (
                  <ComboboxItem key={keyOf(o)} value={o}>
                    <span className="min-w-0">
                      <span className="block truncate">{o.custom && o.code !== value ? `„${o.short}“ übernehmen` : o.short}</span>
                      {o.name && <span className="block truncate text-xs text-muted-foreground">{o.name}</span>}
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

function Row({ thing, field, children }: { thing: YThing; field: string; children: ReactNode }) {
  const entry = propsOf(thing, field)[0]
  const focus = useFieldFocus(entry?.[0])
  return (
    <div className="group flex items-start gap-2 px-3 py-1.5" {...focus}>
      <span className="flex h-9 w-24 shrink-0 items-center truncate text-[11px] text-muted-foreground">{ORG_FIELDS[field].label}</span>
      <div className="relative flex min-h-9 min-w-0 flex-1 items-center">
        <FieldPeople field={entry?.[0]} />
        {children}
      </div>
      <InfoButton prop={entry?.[1]} thing={thing} fieldKey={field} className="mt-3" />
    </div>
  )
}

/** What an organisation is and how long it has existed: legal form, non-profit, founded, dissolved. */
export function OrgDetails({ thing }: { thing: YThing }) {
  const { doc, user } = useApp()
  const nonprofit = val(thing, 'nonprofit')
  const start = val(thing, 'start'), end = val(thing, 'end')
  const approxOf = (key: string) => String(propsOf(thing, key)[0]?.[1].get('approx') ?? '')
  const setApprox = (key: string, v: string) => {
    const entry = propsOf(thing, key)[0]
    if (entry) setProp(doc, user, thing, entry[0], 'approx', v)
    else if (v) addProp(doc, user, thing, key, { extra: { approx: v } })
  }
  const pick = (o: Option | null) =>
    doc.transact(() => {
      setVal(doc, user, thing, 'legalForm', o?.code ?? '')
      // "gGmbH" says it is non-profit; plain "GmbH" instead of it takes that back
      if (o?.nonprofit) setVal(doc, user, thing, 'nonprofit', '1')
      else if (o?.nonprofitShort && nonprofit === '1') setVal(doc, user, thing, 'nonprofit', '')
    })
  const period = formatPeriod(start, end, { start: parseApprox(approxOf('start')), end: parseApprox(approxOf('end'), -1) })
  return (
    <Group>
      <Row thing={thing} field="legalForm">
        <LegalFormPicker value={val(thing, 'legalForm')} nonprofit={nonprofit === '1'} onPick={pick} />
      </Row>
      <Row thing={thing} field="nonprofit">
        <YesNo label="Gemeinnützig" value={nonprofit} onChange={(v) => setVal(doc, user, thing, 'nonprofit', v)} />
      </Row>
      <Row thing={thing} field="start">
        <DateInput value={start} onChange={(v) => setVal(doc, user, thing, 'start', v)} needsYear approx={approxOf('start')} onApprox={(v) => setApprox('start', v)} approxUnsigned={1} />
      </Row>
      <Row thing={thing} field="end">
        <DateInput value={end} onChange={(v) => setVal(doc, user, thing, 'end', v)} needsYear approx={approxOf('end')} onApprox={(v) => setApprox('end', v)} approxUnsigned={-1} />
      </Row>
      {period && <p className="px-3 py-1.5 text-xs text-muted-foreground">{period}</p>}
    </Group>
  )
}
