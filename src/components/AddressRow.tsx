import { Check, ExternalLink, MessageSquare, Pencil, Wand2 } from 'lucide-react'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { useApp } from '@/context'
import {
  addressFormat,
  addressLines,
  addressPeriod,
  addressText,
  COUNTRIES,
  countryName,
  facetLabel,
  facetOfField,
  facetParts,
  guessParts,
  hasParts,
  linesToText,
  partsOf,
  type AdrPartKey,
} from '@/model/address'
import { usedPartValues } from '@/model/addressSearch'
import type { FieldDef } from '@/model/fields'
import { propValue, removeProp, setProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { FieldPeople } from './FieldPeople'
import { InfoButton, LabelInput } from './Fields'
import { RemoveButton } from './Grouped'
import { PartialDateInput } from './LinkDetails'
import { TextSuggest } from './TextSuggest'

const boxClass =
  'h-8 w-full min-w-0 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none transition-colors placeholder:text-muted-foreground/60 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'
/** Is the free text just the parts written out (with or without the country)? Then it is not shown twice. */
const sameText = (text: string, lines: ReturnType<typeof addressLines>) => {
  const flat = (s: string) => s.toLowerCase().replace(/[\s,]+/g, ' ').trim()
  const withoutCountry = lines.filter((l) => !l.some((t) => 'field' in t && t.field === 'country'))
  return [linesToText(lines), linesToText(withoutCountry)].some((x) => flat(x) === flat(text))
}
const captionClass = 'mb-0.5 block text-[11px] text-muted-foreground'
/** narrow inputs */
const NARROW: Partial<Record<AdrPartKey, string>> = { houseNumber: 'w-20 shrink-0', postalCode: 'w-28 shrink-0' }
/** parts that get suggestions from the rest of the address book */
const SUGGESTED: AdrPartKey[] = ['street', 'sublocality', 'locality', 'region']

type Country = (typeof COUNTRIES)[number]

function CountryPicker({ value, onChange }: { value: string; onChange: (code: string) => void }) {
  const selected = COUNTRIES.find((c) => c.code === value) ?? null
  return (
    <Combobox<Country>
      items={COUNTRIES}
      value={selected}
      onValueChange={(c) => onChange(c?.code ?? '')}
      itemToStringLabel={(c) => c.name}
      isItemEqualToValue={(a, b) => a.code === b.code}
      autoHighlight
    >
      <ComboboxInput className="w-full" placeholder={`Land wählen (Format: ${countryName(addressFormat(value).country)})`} showClear={!!selected} />
      <ComboboxContent>
        <ComboboxEmpty>Kein Land gefunden.</ComboboxEmpty>
        <ComboboxList>
          {(c: Country) => (
            <ComboboxItem key={c.code} value={c}>
              {c.name}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

/** One address part with a small caption above it. */
function PartInput({ field, label, placeholder, value, onChange, autoFocus }: { field: AdrPartKey; label: string; placeholder?: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  const { doc } = useApp()
  return (
    <label className={cn('min-w-0', NARROW[field] ?? 'flex-1')}>
      <span className={captionClass}>{label}</span>
      {SUGGESTED.includes(field) ? (
        <TextSuggest value={value} onChange={onChange} suggestions={usedPartValues(doc, field)} placeholder={placeholder} inputClassName={boxClass} showTrigger={false} autoFocus={autoFocus} />
      ) : (
        <input className={boxClass} value={value} placeholder={placeholder} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  )
}

/**
 * An address: label, then either the address to read (each part can be clicked to see who else
 * has it) or, while editing, the address as text, its parts in the layout of its country, and
 * when the person lived/worked there.
 */
export function AddressRow({ thingId, thing, def, propId, prop, removable, autoFocus }: { thingId: string; thing: YThing; def: FieldDef; propId: string; prop: YProp; removable: boolean; autoFocus?: boolean }) {
  const { doc, user, select } = useApp()
  const text = propValue(prop)
  const parts = partsOf(prop)
  const label = (prop.get('label') as string) ?? ''
  const comment = (prop.get('comment') as string) ?? ''
  const start = (prop.get('start') as string) ?? ''
  const end = (prop.get('end') as string) ?? ''
  const [editing, setEditing] = useState(() => !!autoFocus || (!text.trim() && !hasParts(parts)))
  const [commentOpen, setCommentOpen] = useState(false)
  const set = (field: string, v: string) => setProp(doc, user, thing, propId, field, v)
  const lines = addressLines(parts)
  const full = addressText(text, parts)
  const period = addressPeriod(prop)
  const fmt = addressFormat(parts.country)
  const focus = useFieldFocus(propId)

  const commentInput = (comment || commentOpen) && (
    <input
      className="w-full bg-transparent pb-1 text-xs text-muted-foreground italic outline-none placeholder:text-muted-foreground/50"
      value={comment}
      placeholder="Kommentar, z. B. „nicht sicher, ob aktuell“"
      autoFocus={commentOpen && !comment}
      onChange={(e) => set('comment', e.target.value)}
      onBlur={() => setCommentOpen(false)}
    />
  )
  const commentButton = (
    <button
      className={cn('mt-1.5 hover:text-foreground', comment ? 'text-primary' : 'text-muted-foreground opacity-0 group-hover:opacity-100')}
      title="Kommentar"
      onClick={() => setCommentOpen(true)}
    >
      <MessageSquare className="size-3.5" />
    </button>
  )

  if (!editing) {
    return (
      <div className="group flex items-start gap-2 px-3 py-1.5" {...focus}>
        {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
        <LabelInput def={def} value={label} onChange={(v) => set('label', v)} />
        <div className="relative min-w-0 flex-1 py-1 text-sm">
          <FieldPeople field={propId} />
          {hasParts(parts) ? (
            lines.map((line, i) => (
              <div key={i} className="break-words">
                {line.map((tok, j) => {
                  if ('sep' in tok) return <span key={j}>{tok.sep}</span>
                  const facet = facetOfField(tok.field)
                  if (!facet) return <span key={j}>{tok.value}</span>
                  const wanted = facetParts(facet, parts)
                  return (
                    <button
                      key={j}
                      className="rounded-sm text-left decoration-muted-foreground/50 underline-offset-2 hover:underline"
                      title={`Wer hat noch ${facetLabel(facet, wanted)}?`}
                      onClick={() => select({ kind: 'adr', facet, parts: wanted, from: thingId })}
                    >
                      {tok.value}
                    </button>
                  )
                })}
              </div>
            ))
          ) : text.trim() ? (
            <p className="break-words whitespace-pre-wrap">{text}</p>
          ) : (
            <button className="text-muted-foreground/60" onClick={() => setEditing(true)}>
              {def.placeholder}
            </button>
          )}
          {hasParts(parts) && text.trim() && !sameText(text, lines) && (
            <p className="mt-0.5 text-xs break-words text-muted-foreground" title="Adresse als Text">
              {text}
            </p>
          )}
          {period && <p className="mt-0.5 text-xs text-muted-foreground">{period}</p>}
          {commentInput}
        </div>
        {full && (
          <a href={`https://maps.apple.com/?q=${encodeURIComponent(full)}`} target="_blank" rel="noreferrer" className="mt-1.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground" title="In Karten öffnen">
            <ExternalLink className="size-3.5" />
          </a>
        )}
        <button className="mt-1.5 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground" title="Bearbeiten" onClick={() => setEditing(true)}>
          <Pencil className="size-3.5" />
        </button>
        {commentButton}
        <InfoButton prop={prop} thing={thing} fieldKey={def.key} />
      </div>
    )
  }

  const guess = text.trim() && !hasParts(parts) ? guessParts(text, parts.country) : null
  return (
    <div className="group relative grid gap-2.5 px-3 py-2" {...focus}>
      <FieldPeople field={propId} className="pointer-events-none absolute top-0 right-3 flex gap-0.5" />
      <div className="flex items-start gap-2">
        {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
        <LabelInput def={def} value={label} onChange={(v) => set('label', v)} />
        <span className="flex-1" />
        {commentButton}
        <InfoButton prop={prop} thing={thing} fieldKey={def.key} />
      </div>
      {commentInput}
      <label>
        <span className={captionClass}>Adresse als Text</span>
        <input className={boxClass} value={text} placeholder="z. B. Hauptstraße 12, 10115 Berlin" autoFocus={autoFocus && !hasParts(parts)} onChange={(e) => set('value', e.target.value)} />
      </label>
      {guess && hasParts(guess) && (
        <Button
          variant="secondary"
          size="sm"
          className="justify-self-start"
          title={linesToText(addressLines(guess))}
          onClick={() => {
            for (const [k, v] of Object.entries(guess)) if (v) set(k, v)
          }}
        >
          <Wand2 /> In Bestandteile übernehmen
        </Button>
      )}
      <div>
        <span className={captionClass}>Land</span>
        <CountryPicker value={parts.country ?? ''} onChange={(code) => set('country', code)} />
      </div>
      {fmt.lines.map((line, i) => (
        <div key={i} className="flex gap-2">
          {line.map((tok) =>
            'sep' in tok ? null : (
              <PartInput
                key={tok.field}
                field={tok.field}
                label={fmt.labels[tok.field]}
                placeholder={fmt.placeholders[tok.field]}
                value={(prop.get(tok.field) as string) ?? ''}
                onChange={(v) => set(tok.field, v)}
              />
            ),
          )}
        </div>
      ))}
      <div className="grid grid-cols-[3rem_1fr] items-center gap-x-2 gap-y-1.5">
        <span className="text-sm text-muted-foreground">Von</span>
        <PartialDateInput value={start} placeholder="Jahr" onChange={(v) => set('start', v)} />
        <span className="text-sm text-muted-foreground">Bis</span>
        <PartialDateInput value={end} placeholder={start ? 'heute' : 'Jahr'} onChange={(v) => set('end', v)} />
      </div>
      {period && <p className="text-xs text-muted-foreground">{period}</p>}
      <Button size="sm" variant="secondary" className="justify-self-end" onClick={() => setEditing(false)}>
        <Check /> Fertig
      </Button>
    </div>
  )
}
