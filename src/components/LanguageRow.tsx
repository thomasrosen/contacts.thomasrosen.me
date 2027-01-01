import { tr } from '@/i18n'
import { Check, ChevronDown, Pencil, Plus, Users, X } from '@/components/icons'
import { useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Combobox, ComboboxContent, ComboboxEmpty, ComboboxInput, ComboboxItem, ComboboxList } from '@/components/ui/combobox'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { useApp } from '@/context'
import { useFieldFocus } from '@/hooks/useFieldPresence'
import { useCompact } from '@/hooks/useCompact'
import type { FieldDef } from '@/model/fields'
import { canonicalTag, dialectTag, knownName, languageLabel, LANGUAGES, LEVEL_FIELD, LEVELS, levelShort, newestFirst, START_APPROX_FIELD, START_FIELD, type LanguageOption } from '@/model/languages'
import { addProp, propValue, removeProp, setProp } from '@/model/ops'
import type { YProp, YThing } from '@/model/schema'
import { formatApproxDate, knownParts, parseApprox } from '@/model/period'
import { cn } from '@/lib/utils'
import { CalendarBelow, DateInput } from './DateInput'
import { FieldPeople } from './FieldPeople'
import { InfoButton } from './Fields'
import { RemoveButton, useReadOnly } from './Grouped'

type Option = LanguageOption & { custom?: string }

/** All languages and common dialects by name; a typed code ("de-AT") or a name that isn't in the list can be picked, too. */
export function LanguagePicker({ tag, custom, onPick, autoFocus }: { tag: string; custom: string; onPick: (o: Option) => void; autoFocus?: boolean }) {
  const [query, setQuery] = useState('')
  const items = useMemo(() => {
    const q = query.trim()
    const typed = canonicalTag(q)
    const known = (t: string) => LANGUAGES.some((l) => l.tag.toLowerCase() === t.toLowerCase())
    const hits = q && LANGUAGES.some((l) => l.name.toLowerCase().includes(q.toLowerCase()))
    const extra: Option[] = typed && !known(typed) && knownName(typed) ? [{ tag: typed, name: knownName(typed) }] : []
    // a dialect nobody has a code for: kept by its name (tag "und-x-…", the name in the label)
    if (q && !hits && !extra.length && q !== custom)
      extra.push({
        tag: dialectTag('und', q),
        name: tr('languageRow.add-named', { q }),
        custom: q,
      })
    const own: Option[] =
      tag && (custom || !known(tag))
        ? [
            {
              tag,
              name: languageLabel(tag, custom),
              custom: custom || undefined,
            },
          ]
        : []
    return [...extra, ...own, ...LANGUAGES]
  }, [query, tag, custom])
  const selected = items.find((l) => l.tag === tag) ?? null
  return (
    <Combobox<Option>
      items={items}
      value={selected}
      onValueChange={(l) => l && onPick(l)}
      onInputValueChange={setQuery}
      itemToStringLabel={(l) => l.custom ?? l.name}
      isItemEqualToValue={(a, b) => a.tag === b.tag}
      // the name or the code (ISO 639 / BCP 47) finds it
      filter={(l, q) => !q || !!l.custom || l.name.toLowerCase().includes(q.toLowerCase()) || l.tag.toLowerCase().startsWith(q.toLowerCase())}
      autoHighlight
    >
      <ComboboxInput className="h-9 w-full" placeholder={tr('languageRow.language-or-dialect')} autoFocus={autoFocus} />
      <ComboboxContent>
        <ComboboxEmpty>{tr('languageRow.none-found')}</ComboboxEmpty>
        <ComboboxList>
          {(l: Option) => (
            <ComboboxItem key={l.tag} value={l}>
              <span className="min-w-0 flex-1 truncate">{l.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{l.custom ? '' : l.tag}</span>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}

export function LevelPicker({ value, onChange }: { value: string; onChange: (key: string) => void }) {
  const label = LEVELS.find((l) => l.key === value)?.label ?? value
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={cn('flex h-9 w-full min-w-0 items-center justify-between gap-2 rounded-lg border border-input px-3 text-left text-sm', !value && 'text-muted-foreground')} title={tr('languageRow.level')}>
        <span className="truncate">{value ? label : tr('languageRow.pick-level')}</span>
        <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-(--anchor-width) min-w-64">
        {LEVELS.map((l) => (
          <MenuItem key={l.key} onClick={() => onChange(l.key)} className={cn(value === l.key && 'font-medium')}>
            {l.label}
          </MenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** "B2 · seit 2019", "Muttersprache · seit ≈1985…1992"; with `language` in front when given. */
export function LevelLine({ language, level, start, approx, className }: { language?: string; level: string; start: string; approx: string; className?: string }) {
  const date = knownParts(start)
  const text = [language, level ? levelShort(level) : '', date ? tr('dates.since', { x: formatApproxDate(date, parseApprox(approx)) }) : ''].filter(Boolean).join(' · ')
  return text ? <span className={className}>{text}</span> : null
}

/** remove button, picker / level, delete: the same three columns in every row, so dots sit under the remove button */
const COLUMNS = 'grid grid-cols-[1.25rem_minmax(0,1fr)_1.25rem] gap-x-2'

/**
 * One language of a person, built from its entries: every entry is a prop `lang` with the language
 * (BCP 47 tag), a level and the date it was reached. Shown as a timeline, newest on top; each
 * entry is edited on its own, and the picker changes the language of all of them.
 */
function LanguageGroup({ thingId, thing, def, entries, autoFocus }: { thingId: string; thing: YThing; def: FieldDef; entries: [string, YProp][]; autoFocus?: boolean }) {
  const { doc, user, select } = useApp()
  const read = useReadOnly()
  const compact = useCompact() && !read
  const [firstId, first] = entries[0]
  const focus = useFieldFocus(firstId)
  const tag = propValue(first).trim()
  const custom = ((first.get('label') as string) ?? '').trim()
  const set = (pid: string, field: string, v: string) => setProp(doc, user, thing, pid, field, v)
  const shown = newestFirst(entries, ([, p]) => String(p.get(START_FIELD) ?? ''))
  const [editing, setEditing] = useState(() => !!autoFocus || !tag)
  const name = languageLabel(tag, custom)
  const removeAll = () => doc.transact(() => entries.forEach(([pid]) => removeProp(doc, user, thing, pid)))
  const showPeople = () => select({ kind: 'lang', tag, custom: custom || undefined, from: thingId })

  if (!editing || read) {
    const single = shown.every(([, p]) => !p.get(LEVEL_FIELD) && !p.get(START_FIELD))
    const lines = shown.map(([pid, p], k) => (
      <li key={pid} className={cn('relative', shown.length > 1 && 'pb-1 pl-5 last:pb-0')}>
        {shown.length > 1 && <span className={cn('absolute top-[7px] left-0.5 size-2 rounded-full', k === 0 ? 'bg-primary' : 'bg-muted-foreground/40')} />}
        <LevelLine level={String(p.get(LEVEL_FIELD) ?? '')} start={String(p.get(START_FIELD) ?? '')} approx={String(p.get(START_APPROX_FIELD) ?? '')} className="text-sm text-muted-foreground" />
      </li>
    ))
    const body = (
      <>
        <span className="block font-medium">{name}</span>
        <ol className={cn(shown.length > 1 && 'mt-0.5')}>{lines}</ol>
      </>
    )
    return (
      // just the name: centred on the remove button; with levels below: aligned to the first line
      <div className={cn('group flex gap-2 px-3 py-2', single ? 'items-center [&>button]:mt-0' : 'items-start')} {...focus}>
        <RemoveButton title={tr('languageRow.remove')} onClick={removeAll} />
        <div className="relative min-w-0 flex-1 text-sm leading-snug">
          <FieldPeople field={firstId} />
          {compact ? (
            // on a phone: a tap opens a menu – edit, or see who else speaks it
            <DropdownMenu>
              <DropdownMenuTrigger nativeButton={false} render={<div role="button" tabIndex={0} className={cn('block w-full cursor-pointer text-left', !single && 'pt-1')} />}>
                {body}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-64">
                <MenuItem onClick={() => setEditing(true)}>
                  <Pencil /> {tr('common.edit')}
                </MenuItem>
                <MenuItem onClick={showPeople}>
                  <Users /> {tr('languageRow.who-else-speaks', { name })}
                </MenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : (
            <div className={cn(!single && 'pt-1')}>
              <div className="flex items-center gap-2">
                <button className="min-w-0 truncate rounded-sm text-left font-medium decoration-muted-foreground/50 underline-offset-2 hover:underline" title={tr('languageRow.who-else-speaks', { name })} onClick={showPeople}>
                  {name}
                </button>
                {!read && (
                  <button className="shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100 hover:text-foreground" title={tr('common.edit')} onClick={() => setEditing(true)}>
                    <Pencil className="size-3.5" />
                  </button>
                )}
              </div>
              <ol className={cn(shown.length > 1 && 'mt-0.5')}>{lines}</ol>
            </div>
          )}
        </div>
        <InfoButton prop={first} thing={thing} fieldKey={def.key} className={cn(single && 'mt-0')} />
      </div>
    )
  }

  const pick = (o: Option) =>
    doc.transact(() => {
      for (const [pid] of entries) {
        set(pid, 'value', o.tag)
        set(pid, 'label', o.custom ?? '')
      }
    })

  return (
    <div className="group px-3 py-2" {...focus}>
      <div className={cn(COLUMNS, 'relative items-center')}>
        <FieldPeople field={firstId} />
        <div className="flex justify-center [&>button]:mt-0">
          <RemoveButton title={tr('languageRow.remove')} onClick={removeAll} />
        </div>
        <LanguagePicker tag={tag} custom={custom} onPick={pick} autoFocus={autoFocus && !tag} />
        <InfoButton prop={first} thing={thing} fieldKey={def.key} />
      </div>
      {/* timeline: a dot per level next to it, the line only down to the next level */}
      <ol className="mt-2">
        {shown.map(([pid, p], k) => (
          <li key={pid} className={cn(COLUMNS, 'grid-rows-[auto_auto]')}>
            <div className="row-span-2 flex flex-col items-center" aria-hidden>
              <div className="flex h-9 items-center">{shown.length > 1 && <span className={cn('size-2.5 rounded-full', k === 0 ? 'bg-primary' : 'bg-muted-foreground/40')} />}</div>
              {k < shown.length - 1 && <div className="w-px flex-1 bg-border" />}
            </div>
            <LevelPicker value={String(p.get(LEVEL_FIELD) ?? '')} onChange={(l) => set(pid, LEVEL_FIELD, l)} />
            <div className="flex h-9 items-center justify-center">
              {shown.length > 1 && (
                <button className="text-muted-foreground/60 hover:text-foreground" title={tr('languageRow.level-remove')} onClick={() => removeProp(doc, user, thing, pid)}>
                  <X className="size-4" />
                </button>
              )}
            </div>
            <div className={cn('col-start-2 min-w-0 pt-1', k < shown.length - 1 ? 'pb-3' : 'pb-1')}><CalendarBelow className="flex min-w-0 items-center gap-2">
              <span className="shrink-0 text-sm text-muted-foreground">{tr('languageRow.since')}</span>
              <DateInput
                value={String(p.get(START_FIELD) ?? '')}
                onChange={(d) => set(pid, START_FIELD, d)}
                approx={String(p.get(START_APPROX_FIELD) ?? '')}
                onApprox={(a) => set(pid, START_APPROX_FIELD, a)}
                yearPlaceholder={tr('common.year-placeholder')}
                className="min-w-0"
              />
            </CalendarBelow></div>
          </li>
        ))}
      </ol>
      <div className={cn(COLUMNS, 'items-center')}>
        <div className="col-start-2 flex items-center gap-2">
          {tag && (
            <button className="inline-flex items-center gap-1 py-1 text-xs text-muted-foreground hover:text-foreground" onClick={() => addProp(doc, user, thing, def.key, { value: tag, label: custom || undefined })}>
              <Plus className="size-3" /> {tr('languageRow.level-add')}
            </button>
          )}
          <Button size="sm" variant="secondary" className="ml-auto" onClick={() => setEditing(false)} disabled={!tag}>
            <Check /> {tr('common.done')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/** The languages of a person: entries with the same language (and own name) form one timeline. */
export function LanguageGroups({ thingId, thing, def, props, lastAdded }: { thingId: string; thing: YThing; def: FieldDef; props: [string, YProp][]; lastAdded: string | null }) {
  const groups = new Map<string, [string, YProp][]>()
  for (const e of props) {
    const tag = propValue(e[1]).trim()
    const key = tag ? `${tag}\u0000${String(e[1].get('label') ?? '').trim()}` : e[0]
    groups.set(key, [...(groups.get(key) ?? []), e])
  }
  return [...groups.entries()].map(([key, entries]) => <LanguageGroup key={key} thingId={thingId} thing={thing} def={def} entries={entries} autoFocus={entries.some(([pid]) => pid === lastAdded)} />)
}
