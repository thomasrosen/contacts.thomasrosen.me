import { CalendarDays, CalendarRange, Check, ChevronDown, Columns, Gantt, History, List, CalendarDay, type IconType } from '@/components/icons'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger, MenuItem } from '@/components/ui/menu'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { Segmented } from './segmented'

export type CalendarView = 'month' | 'week' | 'days' | 'day' | 'list' | 'timeline' | 'past'

const ICONS: Record<CalendarView, IconType> = { month: CalendarDays, week: CalendarRange, days: Columns, day: CalendarDay, list: List, timeline: Gantt, past: History }

/**
 * Which view of the calendar is shown. `menu`: one button with a menu, for narrow windows; else all
 * views side by side, with a field to pull to another.
 */
export function ViewSwitch({ views, view, onView, menu, iconOnly, className }: { views: CalendarView[]; view: CalendarView; onView: (view: CalendarView) => void; menu?: boolean; iconOnly?: boolean; className?: string }) {
  const { t } = useI18n()
  if (menu) {
    const Icon = ICONS[view]
    return (
      <DropdownMenu>
        <DropdownMenuTrigger data-slot="view-switch" aria-label={`${t.view}: ${t.views[view]}`} className={cn('flex h-12 shrink-0 items-center gap-2 rounded-full bg-(--float,var(--sidebar)) px-5 text-base font-medium text-sidebar-foreground shadow-lg dark:ring-1 dark:ring-white/10 dark:ring-inset transition-colors hover:bg-sidebar-accent', iconOnly && 'size-11 justify-center px-0', className)}>
          <Icon className="size-5" />
          {!iconOnly && (
            <>
              {t.views[view]}
              <ChevronDown className="size-4 text-muted-foreground" />
            </>
          )}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {views.map((v) => {
            const Icon = ICONS[v]
            return (
              <MenuItem key={v} onClick={() => onView(v)}>
                <span className="flex w-4 justify-center">{v === view && <Check />}</span>
                <Icon /> {t.views[v]}
              </MenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return (
    <Segmented fit label={t.view} value={view} options={views.map((v) => ({ value: v, label: t.views[v] }))} onChange={onView} thumb="bg-foreground/8 dark:bg-white/14" className={cn('h-12 shrink-0 bg-(--float,var(--sidebar)) p-1 text-base text-sidebar-foreground shadow-lg dark:ring-1 dark:ring-white/10 dark:ring-inset', className)} itemClass="shrink-0 px-4!" />
  )
}
