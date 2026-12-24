import { ChevronsUpDown } from 'lucide-react'
import type { ReactNode } from 'react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

const row = 'flex min-h-11 w-full items-center gap-3 px-3 py-1.5 text-left text-sm'

/** A name at the left and what is set at the right. */
export function SettingRow({ label, icon, children, className }: { label: ReactNode; icon?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <div data-slot="setting-row" className={cn(row, className)}>
      {icon && <span className="flex w-5 shrink-0 justify-center text-muted-foreground [&_svg]:size-4.5">{icon}</span>}
      <span className="shrink-0">{label}</span>
      <span className="flex min-w-0 flex-1 items-center justify-end gap-2">{children}</span>
    </div>
  )
}

/** The whole row switches something on or off. */
export function SwitchRow({ label, icon, extra, indent, disabled, checked, onChange }: { label: ReactNode; icon?: ReactNode; /** small, before the switch */ extra?: ReactNode; /** belongs to the row above */ indent?: boolean; disabled?: boolean; checked: boolean; onChange: (on: boolean) => void }) {
  return (
    <label data-slot="switch-row" className={cn(row, disabled ? 'text-muted-foreground opacity-50' : 'cursor-pointer', indent && 'pl-7')}>
      {icon && <span className="flex w-5 shrink-0 justify-center text-muted-foreground [&_svg]:size-4.5">{icon}</span>}
      <span className="min-w-0 flex-1">{label}</span>
      {extra}
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} className="data-checked:bg-[#34C759] dark:data-checked:bg-[#30D158]" />
    </label>
  )
}

/** The whole row opens a menu to choose one of a few values. */
export function ChoiceRow<T extends string>({ label, icon, value, options, onChange, shown }: { label: ReactNode; icon?: ReactNode; value: T; options: { value: T; label: ReactNode }[]; onChange: (value: T) => void; /** What stands in the row instead of the name of the option. */ shown?: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger data-slot="choice-row" className={cn(row, 'transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted')}>
        {icon && <span className="flex w-5 shrink-0 justify-center text-muted-foreground [&_svg]:size-4.5">{icon}</span>}
        <span className="shrink-0">{label}</span>
        <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5 text-muted-foreground">
          <span className="min-w-0 truncate">{shown ?? options.find((o) => o.value === value)?.label}</span>
          <ChevronsUpDown className="size-3.5 shrink-0" />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(v as T)}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.value} value={o.value} closeOnClick>
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
