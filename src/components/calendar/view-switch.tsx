import { CalendarDays, CalendarRange, Check, ChevronDown, Columns3, GanttChart, History, List, Square, type LucideIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { useI18n } from './lib/i18n'
import { spring } from './lib/motion'

export type CalendarView = 'month' | 'week' | 'days' | 'day' | 'list' | 'timeline' | 'past'

const ICONS: Record<CalendarView, LucideIcon> = { month: CalendarDays, week: CalendarRange, days: Columns3, day: Square, list: List, timeline: GanttChart, past: History }

/**
 * Which view of the calendar is shown. `menu`: one button with a menu, for narrow windows; else all
 * views side by side, with a mark that slides to the chosen one.
 */
export function ViewSwitch({ views, view, onView, menu, iconOnly, className }: { views: CalendarView[]; view: CalendarView; onView: (view: CalendarView) => void; menu?: boolean; iconOnly?: boolean; className?: string }) {
  const { t } = useI18n()
  if (menu) {
    const Icon = ICONS[view]
    return (
      <DropdownMenu>
        <DropdownMenuTrigger data-slot="view-switch" aria-label={`${t.view}: ${t.views[view]}`} className={cn('flex h-12 shrink-0 items-center gap-2 rounded-full bg-sidebar px-5 text-base font-medium text-sidebar-foreground shadow-lg transition-colors hover:bg-sidebar-accent', iconOnly && 'size-11 justify-center px-0', className)}>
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
              <DropdownMenuItem key={v} className="py-2" onClick={() => onView(v)}>
                <span className="flex w-4 justify-center">{v === view && <Check />}</span>
                <Icon /> {t.views[v]}
              </DropdownMenuItem>
            )
          })}
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  return (
    <ToggleGroup data-slot="view-switch" aria-label={t.view} spacing={0} value={[view]} onValueChange={([v]) => v && onView(v as CalendarView)} className={cn('h-12 rounded-full bg-sidebar p-1 text-sidebar-foreground shadow-lg', className)}>
      {views.map((v) => (
        <ToggleGroupItem key={v} value={v} className="relative h-10 rounded-full! px-4! text-[15px] hover:bg-transparent aria-pressed:bg-transparent">
          {v === view && <motion.span layoutId="view-switch" transition={spring} className="absolute inset-0 rounded-full bg-foreground/8 dark:bg-white/14" />}
          <span className={cn('relative transition-colors duration-300', v !== view && 'text-muted-foreground')}>{t.views[v]}</span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
