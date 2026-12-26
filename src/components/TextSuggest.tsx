import { tr } from '@/i18n'
import { ChevronDown } from '@/components/icons'
import { useState } from 'react'
import { Autocomplete as AutocompletePrimitive } from '@base-ui/react/autocomplete'
import { Autocomplete, AutocompleteCollection, AutocompleteContent, AutocompleteGroup, AutocompleteInput, AutocompleteItem, AutocompleteLabel, AutocompleteList } from '@/components/ui/autocomplete'
import { cn } from '@/lib/utils'

type SuggestGroup = { label: string; items: string[] }

/**
 * A text field with suggestions: type anything, or pick one of the suggestions. Opening the list
 * shows all of them (to switch to another one); typing narrows it down until the text equals one.
 * Suggestions may come in groups with a heading each.
 */
export function TextSuggest({
  value,
  onChange,
  suggestions,
  placeholder,
  className,
  inputClassName,
  title,
  autoFocus,
  showTrigger = true,
  onBlur,
  onPick,
  mark,
}: {
  value: string
  onChange: (v: string) => void
  suggestions: string[] | SuggestGroup[]
  placeholder?: string
  /** wrapper (sets the width) */
  className?: string
  inputClassName?: string
  title?: string
  autoFocus?: boolean
  showTrigger?: boolean
  onBlur?: (v: string) => void
  /** a suggestion was chosen */
  onPick?: (v: string) => void
  /** a short word shown next to a suggestion */
  mark?: (item: string) => string | undefined
}) {
  const q = value.trim().toLowerCase()
  const [typed, setTyped] = useState(false)
  const grouped = typeof suggestions[0] === 'object'
  const groups: SuggestGroup[] = grouped ? (suggestions as SuggestGroup[]) : [{ label: '', items: suggestions as string[] }]
  const exact = groups.some((g) => g.items.some((s) => s.toLowerCase() === q))
  const shown = !typed || !q || exact ? groups : groups.map((g) => ({ ...g, items: g.items.filter((s) => s.toLowerCase().includes(q)) })).filter((g) => g.items.length)
  const option = (item: string) => (
    <AutocompleteItem key={item} value={item}>
      <span className="min-w-0 flex-1">{item}</span>
      {mark?.(item) && <span className="shrink-0 rounded-full bg-muted px-1.5 py-0.5 text-2xs text-muted-foreground">{mark(item)}</span>}
    </AutocompleteItem>
  )
  return (
    <Autocomplete
      value={value}
      onValueChange={(v, e) => {
        setTyped(e.reason === 'input-change')
        onChange(v)
        if (e.reason === 'item-press') onPick?.(v)
      }}
      onOpenChange={(open) => !open && setTyped(false)}
      items={suggestions as string[]}
      filteredItems={(grouped ? shown : (shown[0]?.items ?? [])) as string[]}
      openOnInputClick
    >
      <div className={cn('group/suggest relative flex min-w-0 items-center', className)}>
        <AutocompleteInput
          className={cn('w-full min-w-0 bg-transparent py-1 text-sm outline-none placeholder:text-muted-foreground/60', showTrigger && suggestions.length > 0 && 'pr-5', inputClassName)}
          placeholder={placeholder}
          title={title}
          autoFocus={autoFocus}
          onBlur={(e) => onBlur?.(e.currentTarget.value)}
        />
        {showTrigger && suggestions.length > 0 && (
          <AutocompletePrimitive.Trigger
            className="absolute right-0 flex size-5 items-center justify-center rounded text-muted-foreground/50 opacity-0 group-focus-within/suggest:opacity-100 group-hover/suggest:opacity-100 hover:text-foreground data-popup-open:opacity-100"
            aria-label={tr('common.suggestions')}
            tabIndex={-1}
          >
            <ChevronDown className="size-3.5" />
          </AutocompletePrimitive.Trigger>
        )}
      </div>
      {suggestions.length > 0 && (
        <AutocompleteContent>
          <AutocompleteList>
            {grouped
              ? (g: SuggestGroup) => (
                  <AutocompleteGroup key={g.label} items={g.items}>
                    <AutocompleteLabel>{g.label}</AutocompleteLabel>
                    <AutocompleteCollection>{option}</AutocompleteCollection>
                  </AutocompleteGroup>
                )
              : option}
          </AutocompleteList>
        </AutocompleteContent>
      )}
    </Autocomplete>
  )
}
