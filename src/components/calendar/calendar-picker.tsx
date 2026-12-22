import { Check } from 'lucide-react'
import { Group } from '@/components/Grouped'
import { cn } from '@/lib/utils'
import { calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import type { CalendarSource } from './lib/types'

/** Which calendars are shown. `onAll` shows or hides all of them at once. */
export function CalendarPicker({ sources, hidden, onToggle, onAll, className }: { sources: CalendarSource[]; hidden: ReadonlySet<string>; onToggle: (id: string) => void; onAll?: (show: boolean) => void; className?: string }) {
  const { t } = useI18n()
  const none = sources.every((s) => hidden.has(s.id)), all = !sources.some((s) => hidden.has(s.id))
  return (
    <div data-slot="calendar-picker" className={className}>
      <Group>
        {sources.map((s) => {
          const on = !hidden.has(s.id)
          return (
            <button key={s.id} type="button" role="checkbox" aria-checked={on} onClick={() => onToggle(s.id)} style={calColor(s.color)} className="group flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition-colors outline-none hover:bg-muted/50 focus-visible:bg-muted">
              <span className={cn('flex size-5 items-center justify-center rounded-full border-2 border-(--cal) text-white transition-[background-color,scale] duration-300 ease-(--cal-ease) group-active:scale-85', on && 'bg-(--cal)')}>
                <Check strokeWidth={3.5} className={cn('size-3 transition-[scale,opacity] duration-300 ease-(--cal-ease)', !on && 'scale-0 opacity-0')} />
              </span>
              <span className={cn('min-w-0 flex-1 truncate transition-colors duration-300', !on && 'text-muted-foreground')}>{s.name}</span>
            </button>
          )
        })}
      </Group>
      {onAll && (
        <div className="-mt-2 flex justify-end gap-4 px-6 text-xs font-medium">
          <button type="button" disabled={all} className="text-muted-foreground transition-colors enabled:hover:text-foreground disabled:opacity-40" onClick={() => onAll(true)}>
            {t.showAll}
          </button>
          <button type="button" disabled={none} className="text-muted-foreground transition-colors enabled:hover:text-foreground disabled:opacity-40" onClick={() => onAll(false)}>
            {t.hideAll}
          </button>
        </div>
      )}
    </div>
  )
}
