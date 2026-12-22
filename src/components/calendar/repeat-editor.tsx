import { fieldBox, Group } from '@/components/Grouped'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { useCalendar } from './calendar-context'
import { useI18n } from './lib/i18n'
import { buildRule, nextDates, parseRule, ruleText, type Freq, type RepeatRule } from './lib/recurrence'
import { addMonths, dateFrom, dayFrom, dayOf, isoDay, weekdayOf } from './lib/time'
import type { CalendarEvent } from './lib/types'
import { MiniMonth } from './mini-month'
import { Reveal } from './reveal'
import { Segmented } from './segmented'
import { ChoiceRow, SettingRow } from './setting-row'
import { Stepper } from './stepper'

const FREQS: Freq[] = ['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY']

/** A repetition of one's own: how often, on which days, until when. Below: the rule as a sentence and its next dates. */
export function RepeatEditor({ event, onChange }: { event: Pick<CalendarEvent, 'id' | 'calendar' | 'title' | 'start' | 'rrule'>; onChange: (rrule: string) => void }) {
  const i18n = useI18n()
  const today = dayOf(useCalendar().now)
  const { t, weekdayName, mediumDay, day: format } = i18n
  const start = dayFrom(event.start)
  const rrule = event.rrule ?? 'FREQ=WEEKLY'
  const rule = parseRule(rrule)
  const days = rule.days.length && rule.freq === 'WEEKLY' ? rule.days : [weekdayOf(start)]
  const set = (change: Partial<RepeatRule>) => onChange(buildRule({ ...rule, ...change }, event.start))
  const unit = t.repeat.units[rule.freq]
  const end = rule.count ? 'after' : rule.until ? 'date' : 'never'
  return (
    <div data-slot="repeat-editor">
      <Group>
        <div className="p-2">
          <Segmented label={t.repeat.frequency} value={rule.freq} options={FREQS.map((f) => ({ value: f, label: t.repeat.units[f].name }))} onChange={(freq) => set({ freq, days: [], monthly: 'date' })} />
        </div>
        <SettingRow label={rule.interval === 1 ? unit.each : unit.many(rule.interval)}>
          <Stepper label={t.repeat.every} min={1} value={rule.interval} onChange={(interval) => set({ interval })} />
        </SettingRow>
        <Reveal open={rule.freq === 'WEEKLY'}>
          <div role="group" aria-label={t.repeat.on} className="flex justify-between px-3 py-2.5">
            {Array.from({ length: 7 }, (_, d) => {
              const on = days.includes(d)
              return (
                <button key={d} type="button" aria-pressed={on} aria-label={weekdayName(d)} onClick={() => set({ days: on ? (days.length > 1 ? days.filter((x) => x !== d) : days) : [...days, d] })} className={cn('flex size-9 items-center justify-center rounded-full text-sm font-medium transition-[background-color,color,scale] duration-300 ease-(--cal-ease) outline-none focus-visible:ring-2 focus-visible:ring-ring active:scale-90', on ? 'bg-foreground text-background' : 'bg-muted/60 text-muted-foreground hover:bg-muted')}>
                  {weekdayName(d, 'narrow')}
                </button>
              )
            })}
          </div>
        </Reveal>
        <Reveal open={rule.freq === 'MONTHLY'}>
          <div className="p-2">
            <Segmented
              label={t.repeat.on}
              value={rule.monthly}
              options={(['date', 'weekday'] as const).map((monthly) => ({ value: monthly, label: monthlyText(monthly, event.start, i18n) }))}
              onChange={(monthly) => set({ monthly, days: [] })}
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
              <Popover>
                <PopoverTrigger className={cn('h-8 px-2.5 text-sm tabular-nums transition-colors hover:bg-muted', fieldBox)}>{mediumDay(dayFrom(rule.until ?? event.start))}</PopoverTrigger>
                <PopoverContent align="end" className="w-80 rounded-2xl p-2">
                  <MiniMonth day={dayFrom(rule.until ?? event.start)} onDay={(d) => set({ until: isoDay(Math.max(start, d)) })} />
                </PopoverContent>
              </Popover>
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

/** "on the 24th" / "on the last Thursday" */
const monthlyText = (monthly: RepeatRule['monthly'], start: string, i18n: Parameters<typeof ruleText>[2]) =>
  ruleText(buildRule({ freq: 'MONTHLY', interval: 1, days: [], monthly }, start), start, i18n).replace(`${i18n.t.repeat.units.MONTHLY.each} `, '')
