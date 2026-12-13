import { ChevronDown } from 'lucide-react'
import { Autocomplete as AutocompletePrimitive } from '@base-ui/react/autocomplete'
import { Autocomplete, AutocompleteContent, AutocompleteInput, AutocompleteItem, AutocompleteList } from '@/components/ui/autocomplete'
import { cn } from '@/lib/utils'

/**
 * A text field with suggestions: type anything, or pick one of the suggestions.
 * While the text equals a suggestion, all suggestions are offered (to switch to another one).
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
}: {
  value: string
  onChange: (v: string) => void
  suggestions: string[]
  placeholder?: string
  /** wrapper (sets the width) */
  className?: string
  inputClassName?: string
  title?: string
  autoFocus?: boolean
  showTrigger?: boolean
  onBlur?: (v: string) => void
}) {
  const q = value.trim().toLowerCase()
  const exact = suggestions.some((s) => s.toLowerCase() === q)
  const items = !q || exact ? suggestions : suggestions.filter((s) => s.toLowerCase().includes(q))
  return (
    <Autocomplete value={value} onValueChange={(v) => onChange(v)} items={suggestions} filteredItems={items} openOnInputClick>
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
            aria-label="Vorschläge"
            tabIndex={-1}
          >
            <ChevronDown className="size-3.5" />
          </AutocompletePrimitive.Trigger>
        )}
      </div>
      {suggestions.length > 0 && (
        <AutocompleteContent>
          <AutocompleteList>
            {(item: string) => (
              <AutocompleteItem key={item} value={item}>
                {item}
              </AutocompleteItem>
            )}
          </AutocompleteList>
        </AutocompleteContent>
      )}
    </Autocomplete>
  )
}
