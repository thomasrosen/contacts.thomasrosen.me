import { ChevronDown, Plus, X } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useApp } from '@/context'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import type { FieldDef } from '@/model/fields'
import { canonicalTag, dialectTag, knownName, languageLabel, LANGUAGES, LEVELS, levelShort, levelsString, parseLevels, sortLevels, type LanguageOption, type LevelEntry } from '@/model/languages'
import { propValue, removeProp, setProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { cn } from '@/lib/utils'
import { DateInput } from './DateInput'
import { FieldPeople } from './FieldPeople'
import { InfoButton } from './Fields'
import { RemoveButton } from './Grouped'

/** All languages by name; a typed code that isn't in the list ("de-AT", "ksh") can be picked, too. */
function LanguagePicker({ tag, onPick, autoFocus }: { tag: string; onPick: (tag: string) => void; autoFocus?: boolean }) {
  const [query, setQuery] = useState('')
  const items = useMemo(() => {
    const typed = canonicalTag(query)
    const extra: LanguageOption[] = typed && !LANGUAGES.some((l) => l.tag.toLowerCase() === typed.toLowerCase()) ? [{ tag: typed, name: `${knownName(typed) || typed} (${typed})` }] : []
    const own = tag && !LANGUAGES.some((l) => l.tag === tag) ? [{ tag, name: languageLabel(tag) }] : []
    return [...extra, ...own, ...LANGUAGES]
  }, [query, tag])
  const selected = items.find((l) => l.tag === tag) ?? null
  return (
    <Combobox<LanguageOption>
      items={items}
      value={selected}
      onValueChange={(l) => l && onPick(l.tag)}
      onInputValueChange={setQuery}
      itemToStringLabel={(l) => l.name}
      isItemEqualToValue={(a, b) => a.tag === b.tag}
      // the name or the code (ISO 639 / BCP 47) finds it
      filter={(l, q) => !q || l.name.toLowerCase().includes(q.toLowerCase()) || l.tag.toLowerCase().startsWith(q.toLowerCase())}
      autoHighlight
    >
      <ComboboxInput className="h-9 w-full" placeholder="Sprache, Dialekt oder Code (z. B. ksh)" autoFocus={autoFocus} />
      <ComboboxContent>
        <ComboboxEmpty>Keine Sprache gefunden. Ein Code wie „de-AT“ geht auch.</ComboboxEmpty>
        <ComboboxList>
          {(l: LanguageOption) => (
            <ComboboxItem key={l.tag} value={l}>
              <span className="min-w-0 flex-1 truncate">{l.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{l.tag}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

function LevelPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className={cn('inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border border-input px-2 text-sm', !value && 'text-muted-foreground')}
        title="Niveau"
      >
        {value ? levelShort(value) : 'Niveau'}
        <ChevronDown className="size-3.5 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-72">
        {LEVELS.map((l) => (
          <DropdownMenuItem key={l.key} onClick={() => onChange(l.key)} className={cn(value === l.key && 'font-medium')}>
            {l.label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/**
 * A language of a person: which one (ISO code / BCP 47 tag, or a dialect with its own name), and
 * the levels reached over time, each with a date (newest first; the top one is the current level).
 */
export function LanguageRow({ thing, def, propId, prop, removable, autoFocus }: { thing: YThing; def: FieldDef; propId: string; prop: YProp; removable: boolean; autoFocus?: boolean }) {
  const { doc, user } = useApp()
  const focus = useFieldFocus(propId)
  const tag = propValue(prop).trim()
  const dialect = ((prop.get('label') as string) ?? '').trim()
  const stored = parseLevels(prop.get('levels'))
  // order as stored; shown newest first
  const shown = sortLevels(stored).map((e) => ({ e, i: stored.indexOf(e) }))
  const [dialectOpen, setDialectOpen] = useState(false)
  const set = (field: string, v: string) => setProp(doc, user, thing, propId, field, v)
  const setLevels = (list: LevelEntry[]) => set('levels', levelsString(list))
  const change = (i: number, patch: Partial<LevelEntry>) =>
    setLevels(
      stored.map((e, k) => {
        if (k !== i) return e
        const next = { ...e, ...patch }
        return { l: next.l, ...(next.d ? { d: next.d } : {}), ...(next.a ? { a: next.a } : {}) }
      }),
    )
  const base = tag.split('-x-')[0]
  const setDialect = (name: string) => {
    set('label', name)
    if (base) set('value', name.trim() ? dialectTag(base, name) : base)
  }

  return (
    <div className="group flex items-start gap-2 px-3 py-2" {...focus}>
      {removable && <RemoveButton onClick={() => removeProp(doc, user, thing, propId)} />}
      <div className="relative min-w-0 flex-1 space-y-1.5">
        <FieldPeople field={propId} />
        <LanguagePicker tag={tag} onPick={(t) => (dialect ? set('value', dialectTag(t, dialect)) : set('value', t))} autoFocus={autoFocus && !tag} />
        {tag && (dialect || dialectOpen) ? (
          <div className="flex items-center gap-2">
            <input
              className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              value={dialect}
              autoFocus={dialectOpen && !dialect}
              placeholder={`Dialekt von ${knownName(base) || base}, z. B. „Berlinerisch“`}
              onChange={(e) => setDialect(e.target.value)}
              onBlur={() => setDialectOpen(false)}
            />
            <span className="shrink-0 text-xs text-muted-foreground" title="Gespeicherter Code (BCP 47)">
              {tag}
            </span>
          </div>
        ) : null}
        {/* timeline of the levels, newest on top: every step with its level and date, each editable */}
        {shown.length > 0 && (
          <ol className="relative ml-1.5 space-y-1.5 border-l border-border pl-4">
            {shown.map(({ e, i }, k) => (
              <li key={i} className="relative flex flex-wrap items-center gap-x-2 gap-y-1">
                <span
                  className={cn('absolute top-1/2 -left-[21.5px] size-2.5 -translate-y-1/2 rounded-full ring-2 ring-background', k === 0 ? 'bg-primary' : 'bg-muted-foreground/40')}
                  aria-hidden
                />
                <LevelPicker value={e.l} onChange={(l) => change(i, { l })} />
                <span className="text-xs text-muted-foreground">seit</span>
                <DateInput value={e.d ?? ''} onChange={(d) => change(i, { d })} approx={e.a} onApprox={(a) => change(i, { a })} yearPlaceholder="JJJJ" className="min-w-0" />
                <button className="ml-auto text-muted-foreground/60 hover:text-foreground" title="Diese Stufe entfernen" onClick={() => setLevels(stored.filter((_, x) => x !== i))}>
                  <X className="size-3.5" />
                </button>
              </li>
            ))}
          </ol>
        )}
        {tag && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setLevels([...stored, { l: '' }])}>
              <Plus className="size-3" /> {stored.length ? 'Weitere Stufe' : 'Niveau mit Datum'}
            </button>
            {!dialect && !dialectOpen && (
              <button className="inline-flex items-center gap-1 hover:text-foreground" onClick={() => setDialectOpen(true)}>
                <Plus className="size-3" /> Dialekt
              </button>
            )}
          </div>
        )}
      </div>
      <InfoButton prop={prop} thing={thing} fieldKey={def.key} />
    </div>
  )
}
