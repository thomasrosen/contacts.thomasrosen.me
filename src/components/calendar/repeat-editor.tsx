import type { ReactNode } from 'react'
import { DateFields } from './date-fields'
import { Group } from '@/components/Grouped'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { useI18n } from './lib/i18n'
import { buildRule, DAY_SETS, daySet, nextDates, nthWeekday, parseRule, ruleText, type Freq, type RepeatRule } from './lib/recurrence'
import { addMonths, dateFrom, dayFrom, dayOf, isoDay, weekdayOf } from './lib/time'
import type { CalendarEvent } from './lib/types'
import { Reveal } from './reveal'
import { Segmented } from './segmented'
import { ChoiceRow, SettingRow } from './setting-row'
import { Stepper } from './stepper'

const FREQS: Freq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']
const NTHS = [1, 2, 3, 4, 5, -1]

/** Several of a few values, as round fields; at least one always stays. */
function Several({ values, chosen, onChange, label, name, title, className, round }: { values: number[]; chosen: number[]; onChange: (chosen: number[]) => void; label: string; name: (v: number) => ReactNode; /** What a short name is read out as. */ title?: (v: number) => string; className?: string; round?: boolean }) {
  return (
    <div role="group" aria-label={label} className={cn('px-3 py-2.5', className)}>
      {values.map((v) => {
        const on = chosen.includes(v)
        return (
          <button
            key={v}
            type="button"
            aria-pressed={on}
            aria-label={title?.(v)}
            onClick={() => (!on ? onChange([...chosen, v].sort((a, b) => a - b)) : chosen.length > 1 && onChange(chosen.filter((x) => x !== v)))}
            className={cn('flex h-9 items-center justify-center rounded-full text-sm font-medium tabular-nums transition-[background-color,color,scale] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-90', round && 'w-9', on ? 'bg-foreground text-background' : 'bg-muted/60 text-muted-foreground hover:bg-muted')}
          >
            {name(v)}
          </button>
        )
      })}
    </div>
  )
}

/** A repetition of one's own: how often, on which days, until when. Below: the rule as a sentence and its next dates. */
export function RepeatEditor({ event, onChange }: { event: Pick<CalendarEvent, 'id' | 'calendar' | 'title' | 'start' | 'rrule'>; onChange: (rrule: string) => void }) {
  const i18n = useI18n()
  const today = dayOf(useCalendar().now)
  const { t, weekdayName, monthName, day: format } = i18n
  const start = dayFrom(event.start), first = dateFrom(start)
  const rrule = event.rrule ?? 'FREQ=WEEKLY'
  const rule = parseRule(rrule)
  const days = rule.days.length ? rule.days : [weekdayOf(start)], nth = rule.nth ?? nthWeekday(start)
  const set = (change: Partial<RepeatRule>) => onChange(buildRule({ ...rule, ...change }, event.start))
  const unit = t.repeat.units[rule.freq]
  const end = rule.count ? 'after' : rule.until ? 'date' : 'never'
  const inMonth = rule.freq === 'MONTHLY' || rule.freq === 'YEARLY'
  return (
    <div data-slot="repeat-editor">
      <Group>
        <div className="p-2">
          <Segmented label={t.repeat.frequency} value={rule.freq} options={FREQS.map((f) => ({ value: f, label: t.repeat.units[f].name }))} onChange={(freq) => set({ freq, days: [], by: 'date', nth: undefined, monthDays: [], months: [] })} />
        </div>
        <SettingRow label={rule.interval === 1 ? unit.each : unit.many(rule.interval)}>
          <Stepper label={t.repeat.every} min={1} value={rule.interval} onChange={(interval) => set({ interval })} />
        </SettingRow>
        <Reveal open={rule.freq === 'WEEKLY'}>
          <Several round label={t.repeat.on} values={DAY_SETS.day} chosen={days} onChange={(days) => set({ days })} name={(d) => weekdayName(d, 'narrow')} title={(d) => weekdayName(d)} className="flex justify-between" />
        </Reveal>
        <Reveal open={rule.freq === 'YEARLY'}>
          <Several label={t.repeat.on} values={Array.from({ length: 12 }, (_, i) => i + 1)} chosen={rule.months.length ? rule.months : [first.month]} onChange={(months) => set({ months })} name={(m) => monthName(m, 'short')} title={(m) => monthName(m)} className="grid grid-cols-4 gap-1.5" />
        </Reveal>
        <Reveal open={inMonth}>
          <div className="p-2">
            <Segmented label={t.repeat.on} value={rule.by} options={[{ value: 'date', label: rule.freq === 'YEARLY' ? t.repeat.onMonthDays([first.day], i18n.list) : t.repeat.each }, { value: 'weekday', label: t.repeat.onThe }]} onChange={(by) => set({ by, days: [], nth: undefined, monthDays: [] })} />
          </div>
        </Reveal>
        <Reveal open={rule.freq === 'MONTHLY' && rule.by === 'date'}>
          <Several round label={t.repeat.each} values={Array.from({ length: 31 }, (_, i) => i + 1)} chosen={rule.monthDays.length ? rule.monthDays : [first.day]} onChange={(monthDays) => set({ monthDays })} name={(d) => d} className="grid grid-cols-7 justify-items-center gap-y-1.5 pt-0.5" />
        </Reveal>
        <Reveal open={inMonth && rule.by === 'weekday'}>
          <div className="grid grid-cols-2 divide-x">
            <ChoiceRow label="" value={String(nth)} options={NTHS.map((n) => ({ value: String(n), label: t.repeat.nth(n) }))} onChange={(n) => set({ nth: Number(n) })} />
            <ChoiceRow
              label=""
              value={daySet(days) ?? String(days[0])}
              options={[...DAY_SETS.day.map((d) => ({ value: String(d), label: weekdayName(d) })), ...(Object.keys(DAY_SETS) as (keyof typeof DAY_SETS)[]).map((k) => ({ value: k as string, label: t.repeat.sets[k] }))]}
              onChange={(v) => set({ days: v in DAY_SETS ? DAY_SETS[v as keyof typeof DAY_SETS] : [Number(v)], nth })}
            />
          </div>
        </Reveal>
      </Group>
      <Group>
        <ChoiceRow
          label={t.repeat.ends}
          value={end}
          options={[{ value: 'never', label: t.repeat.never }, { value: 'date', label: t.repeat.onDate }, { value: 'after', label: t.repeat.after }]}
          onChange={(v) => set({ count: v === 'after' ? 10 : undefined, until: v === 'date' ? isoDay(addMonths(start, 3)) : undefined })}
        />
        <Reveal open={end !== 'never'}>
          <SettingRow label={end === 'after' ? t.repeat.times(rule.count ?? 0) : t.repeat.onDate}>
            {end === 'after' ? (
              <Stepper label={t.repeat.after} min={1} value={rule.count ?? 1} onChange={(count) => set({ count })} />
            ) : (
              <DateFields label={t.repeat.onDate} value={rule.until ?? event.start.slice(0, 10)} onChange={(until) => until.length === 10 && set({ until: until < event.start ? event.start.slice(0, 10) : until })} />
            )}
          </SettingRow>
        </Reveal>
      </Group>
      <div className="mx-6 mb-4" aria-live="polite">
        <p className="text-sm font-medium text-pretty">{ruleText(rrule, event.start, i18n)}</p>
        <ol aria-label={t.repeat.upcoming} className="mt-2 flex flex-wrap gap-1.5">
          {nextDates({ ...event, rrule }, Math.max(start, today), 6).map((d) => (
            <li key={d} className="cal-pop rounded-full bg-background px-2.5 py-1 text-xs tabular-nums ring-1 ring-black/5 dark:ring-white/10">
              {format(d, { weekday: 'short', day: 'numeric', month: 'short', ...(dateFrom(d).year !== dateFrom(today).year && { year: '2-digit' }) })}
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
