import type { ReactNode } from 'react'
import { Check, ChevronDown } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuCheckboxItem, MenuItem, MenuSeparator } from '@/components/ui/menu'
import { tr } from '@/i18n'
import { cn } from '@/lib/utils'

/*
 * The parts of the "verwalten" dialogs (categories, roles, templates): a white card per entry on
 * the grey sheet, in it labelled lines with filled fields.
 */

export const cardClass = 'overflow-hidden rounded-2xl bg-background shadow-xs ring-1 ring-black/5 dark:ring-white/10'

export const inputClass = 'h-9 w-full min-w-0 rounded-lg bg-muted px-3 text-sm outline-none placeholder:text-muted-foreground/70 focus:ring-2 focus:ring-ring/40'

/** A dropdown that looks like the fields. */
export const selectClass = 'flex min-h-9 min-w-0 flex-1 items-center gap-2 rounded-lg bg-muted px-3 py-1.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/40'

/** One labelled line. `top`: the label stays beside the first field when there is more below it. */
export function FormRow({ label, top, children }: { label: string; top?: boolean; children: ReactNode }) {
  return (
    <div className={cn('flex gap-3 px-3 py-2', top ? 'items-start' : 'items-center')}>
      <span className={cn('w-20 shrink-0 text-sm text-muted-foreground sm:w-24', top && 'pt-2')}>{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">{children}</div>
    </div>
  )
}

const Hint = ({ children }: { children: string }) => (
  <>
    <MenuSeparator />
    <p className="px-2 py-1 text-xs text-muted-foreground">{children}</p>
  </>
)

/** One of a few fixed values, or none (''). */
export function PickOne<T extends string>({ value, options, onChange, label, hint }: { value: T | ''; options: { value: T; label: string; hint?: string }[]; onChange: (v: T | '') => void; label?: string; /** below all of them */ hint?: string }) {
  const cur = options.find((o) => o.value === value)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className={selectClass} aria-label={label && `${label}: ${cur?.label ?? tr('category.none')}`}>
        <span className={cn('min-w-0 flex-1 truncate', !cur && 'text-muted-foreground')}>{cur?.label ?? tr('category.none')}</span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64">
        <MenuItem onClick={() => onChange('')}>
          <span className="flex-1 text-muted-foreground">{tr('common.none')}</span>
          {!cur && <Check />}
        </MenuItem>
        {options.map((o) => (
          <MenuItem key={o.value} onClick={() => onChange(o.value)}>
            <span className="flex-1">
              <span className="block">{o.label}</span>
              {o.hint && <span className="block text-xs text-muted-foreground">{o.hint}</span>}
            </span>
            {o === cur && <Check />}
          </MenuItem>
        ))}
        {hint && <Hint>{hint}</Hint>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Any number of a few values, as badges. `empty`: what it says without any. */
export function PickMany<T extends string>({ value, options, onChange, label, empty, hint }: { value: T[]; options: { value: T; label: string }[]; onChange: (v: T[]) => void; label?: string; empty: string; hint?: string }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="flex min-h-9 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-muted px-2 py-1 text-left text-sm" aria-label={label}>
        <span className="flex min-w-0 flex-1 flex-wrap gap-1">
          {value.length ? (
            options.filter((o) => value.includes(o.value)).map((o) => (
              <span key={o.value} className="rounded-full bg-background px-2 py-0.5 text-xs shadow-xs">
                {o.label}
              </span>
            ))
          ) : (
            <span className="px-1 text-muted-foreground">{empty}</span>
          )}
        </span>
        <ChevronDown className="size-4 shrink-0 opacity-50" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        {options.map((o) => (
          <MenuCheckboxItem key={o.value} checked={value.includes(o.value)} closeOnClick={false} onCheckedChange={(on) => onChange(options.map((x) => x.value).filter((x) => (x === o.value ? on : value.includes(x))))}>
            {o.label}
          </MenuCheckboxItem>
        ))}
        {hint && <Hint>{hint}</Hint>}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
