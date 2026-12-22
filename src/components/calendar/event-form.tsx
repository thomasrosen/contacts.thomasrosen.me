import { Bell, CalendarDays, MapPin, X } from 'lucide-react'
import { fieldBox, Group } from '@/components/Grouped'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Textarea } from '@/components/ui/textarea'
import { cn } from '@/lib/utils'
import { CalendarDot } from './calendar-dot'
import { EVENT_ICONS, EventIcon } from './event-icon'
import { GuestList } from './guest-list'
import { calColor } from './lib/color'
import { useI18n } from './lib/i18n'
import type { CalendarEvent, CalendarPerson, CalendarSource, EventIconName } from './lib/types'
import { RepeatRow } from './repeat-row'
import { ChoiceRow } from './setting-row'
import { WhenField } from './when-field'

const ALERTS = [0, 10, 30, 60, 1440, 10080]

/** The symbol of an event, chosen from a small grid. */
function IconPicker({ value, onChange }: { value?: EventIconName; onChange: (icon: EventIconName | undefined) => void }) {
  const { t } = useI18n()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={value ? t.icons[value] : t.event.title} className="flex size-11 shrink-0 items-center justify-center rounded-full transition-transform duration-300 ease-(--cal-ease) outline-none hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring active:scale-95">
        <span key={value} className="cal-pop flex">
          {value ? <EventIcon name={value} className="size-9" /> : <span className="size-9 rounded-full bg-(--cal)" />}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-56">
        <div className="grid grid-cols-4 gap-1" >
          {(Object.keys(EVENT_ICONS) as EventIconName[]).map((name) => {
            const Icon = EVENT_ICONS[name]
            return (
              <DropdownMenuItem key={name} title={t.icons[name]} aria-label={t.icons[name]} className={cn('min-h-11 justify-center', value === name && 'bg-accent')} onClick={() => onChange(value === name ? undefined : name)}>
                <Icon />
              </DropdownMenuItem>
            )
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** An event to fill in. Every change counts at once, so the calendar beside it follows while typing. */
export function EventForm({ event, sources, everyone, onChange, onCustomRepeat, onDelete }: { event: CalendarEvent; sources: CalendarSource[]; everyone: CalendarPerson[]; onChange: (change: Partial<CalendarEvent>) => void; onCustomRepeat: () => void; onDelete: () => void }) {
  const { t, duration } = useI18n()
  const source = sources.find((s) => s.id === event.calendar), color = source?.color ?? '#888'
  const alert = String(event.alerts?.[0] ?? 'none')
  return (
    <div data-slot="event-form" style={calColor(color)}>
      <Group>
        <div className="flex items-center gap-1.5 p-2 pl-1.5">
          <IconPicker value={event.icon} onChange={(icon) => onChange({ icon })} />
          <input autoFocus={!event.title} aria-label={t.event.title} placeholder={t.event.title} value={event.title} onChange={(e) => onChange({ title: e.target.value })} className={cn('h-11 min-w-0 flex-1 px-3 text-lg font-semibold outline-none placeholder:font-normal placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/50', fieldBox)} />
        </div>
      </Group>
      <Group>
        <WhenField event={event} color={color} onChange={onChange} />
        <RepeatRow event={event} onChange={(rrule) => onChange({ rrule })} onCustom={onCustomRepeat} />
      </Group>
      <Group>
        <div className="flex items-center gap-3 px-3 py-1.5">
          <MapPin className="size-4.5 w-5 shrink-0 text-muted-foreground" />
          <span className={cn('flex h-9 min-w-0 flex-1 items-center', fieldBox)}>
            <input aria-label={t.event.location} placeholder={t.event.location} value={event.place?.name ?? ''} onChange={(e) => onChange({ place: e.target.value ? { name: e.target.value } : undefined })} className="h-full min-w-0 flex-1 bg-transparent px-2.5 text-base outline-none placeholder:text-muted-foreground md:text-sm" />
            {event.place && (
              <button type="button" aria-label={t.clear} onClick={() => onChange({ place: undefined })} className="cal-pop flex size-9 items-center justify-center text-muted-foreground transition-colors hover:text-foreground">
                <X className="size-4" />
              </button>
            )}
          </span>
        </div>
      </Group>
      <GuestList people={event.people ?? []} host={event.host} everyone={everyone} onChange={(people) => onChange({ people })} />
      <Group>
        <ChoiceRow
          label={t.event.calendar}
          icon={<CalendarDays />}
          value={event.calendar}
          onChange={(calendar) => onChange({ calendar })}
          options={sources.map((s) => ({
            value: s.id,
            label: (
              <span className="flex items-center gap-2">
                <CalendarDot color={s.color} /> {s.name}
              </span>
            ),
          }))}
        />
        <ChoiceRow
          label={t.event.alert}
          icon={<Bell />}
          value={alert}
          onChange={(v) => onChange({ alerts: v === 'none' ? undefined : [Number(v)] })}
          options={[{ value: 'none', label: t.event.noAlert }, ...ALERTS.map((a) => ({ value: String(a), label: a ? t.event.alertBefore(duration(a)) : t.event.atStart }))]}
        />
      </Group>
      <Group title={t.event.notes}>
        <div className="p-2">
          <Textarea aria-label={t.event.notes} value={event.note ?? ''} onChange={(e) => onChange({ note: e.target.value || undefined })} className={cn('min-h-20 border-0 text-base shadow-none md:text-sm', fieldBox)} />
        </div>
      </Group>
      <Group>
        <button type="button" className="w-full px-3 py-3 text-sm font-medium text-destructive transition-colors hover:bg-destructive/5" onClick={onDelete}>
          {t.delete}
        </button>
      </Group>
    </div>
  )
}
