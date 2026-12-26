import { Repeat } from '@/components/icons'
import { useI18n } from './lib/i18n'
import { parseRule, ruleText } from './lib/recurrence'
import type { CalendarEvent } from './lib/types'
import { ChoiceRow } from './setting-row'

const COMMON = ['FREQ=DAILY', 'FREQ=WEEKLY', 'FREQ=WEEKLY;INTERVAL=2', 'FREQ=MONTHLY', 'FREQ=YEARLY']

/** How often an event repeats: the usual ones to pick at once, all others through `onCustom`. */
export function RepeatRow({ event, onChange, onCustom }: { event: CalendarEvent; onChange: (rrule: string | undefined) => void; onCustom: () => void }) {
  const i18n = useI18n()
  const { t } = i18n
  const rule = event.rrule
  const common = !rule || COMMON.includes(rule)
  const name = (r: string) => {
    const { freq, interval } = parseRule(r), unit = t.repeat.units[freq]
    return interval === 1 ? unit.each : unit.many(interval)
  }
  return (
    <ChoiceRow
      label={t.event.repeat}
      icon={<Repeat />}
      value={rule && common ? rule : rule ? 'custom' : 'never'}
      shown={rule ? (common ? name(rule) : ruleText(rule, event.start, i18n)) : t.repeat.never}
      options={[{ value: 'never', label: t.repeat.never }, ...COMMON.map((r) => ({ value: r, label: name(r) })), { value: 'custom', label: t.repeat.custom }]}
      onChange={(v) => (v === 'custom' ? onCustom() : onChange(v === 'never' ? undefined : v))}
    />
  )
}
