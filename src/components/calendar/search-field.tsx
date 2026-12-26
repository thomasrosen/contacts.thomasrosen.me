import { Search, X } from '@/components/icons'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'

export function SearchField({ value, onChange, className }: { value: string; onChange: (value: string) => void; className?: string }) {
  const { t } = useI18n()
  return (
    <label data-slot="search-field" className={cn('flex h-12 min-w-0 items-center gap-2 rounded-full bg-(--float,var(--sidebar)) pr-1.5 pl-4 text-sidebar-foreground shadow-lg dark:ring-1 dark:ring-white/10 dark:ring-inset', className)}>
      <Search className="size-5 shrink-0 text-muted-foreground" />
      <input value={value} placeholder={t.search} aria-label={t.search} enterKeyHint="search" onChange={(e) => onChange(e.target.value)} className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground" />
      {value && (
        <button type="button" aria-label={t.clear} onClick={() => onChange('')} className="cal-pop flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground">
          <X className="size-4.5" />
        </button>
      )}
    </label>
  )
}
