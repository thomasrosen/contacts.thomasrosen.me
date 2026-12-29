import { locale, tr } from '@/i18n'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { HOLIDAY_GROUPS, STATES } from '@/model/holidays'
import { hiddenHolidays, showHiddenHolidays } from '@/model/ownHolidays'
import { LIST_KINDS } from '@/model/specialDays'
import { useUi } from '@/state/ui'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { AddRow, addRowClass } from './Grouped'
import { closeFilter, FilterGroup, FilterOptions } from './Search'

const EVERYWHERE = 'alle'
const PLACES = [{ value: EVERYWHERE, label: tr('common.all') }, ...Object.entries(STATES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, locale))]

/** What the calendar shows, in all its views: the kinds of entries and the holidays. */
export function CalendarFilter({ onAdd }: { /** a holiday of one's own */ onAdd: () => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { throttleMs: 500 })
  const away = hiddenHolidays(doc).length
  const hidden = useUi((u) => u.eventsHidden), holidays = useUi((u) => u.holidays), { set } = useUi.getState()
  const without = <T,>(list: T[], x: T, on: boolean) => (on ? list.filter((y) => y !== x) : [...list, x])
  return (
    <FilterOptions title={tr('common.calendar')}>
      <FilterGroup>
        {LIST_KINDS.map((k) => (
          <SwitchRow key={k.id} label={k.label} checked={!hidden.includes(k.id)} onChange={(on) => set({ eventsHidden: without(hidden, k.id, on) })} />
        ))}
      </FilterGroup>
      <FilterGroup title={tr('common.holidays')}>
        {HOLIDAY_GROUPS.flatMap((g) => [
          <SwitchRow key={g.id} label={g.label} checked={!holidays.off.includes(g.id)} onChange={(on) => set({ holidays: { ...holidays, off: without(holidays.off, g.id, on) } })} />,
          ...(g.id === 'de' && !holidays.off.includes('de') ? [<ChoiceRow key="state" label={tr('common.state')} value={holidays.state || EVERYWHERE} options={PLACES} onChange={(v) => set({ holidays: { ...holidays, state: v === EVERYWHERE ? '' : v } })} />] : []),
        ])}
        {away > 0 && (
          <button className={addRowClass} onClick={() => showHiddenHolidays(doc, user)}>
            <span className="flex-1">{tr('calendarFilter.show-hidden')}</span>
            <span className="text-muted-foreground tabular-nums">{away}</span>
          </button>
        )}
        <AddRow label={tr('common.holiday')} ariaLabel={tr('calendarFilter.holiday-add')} onClick={() => (closeFilter(), onAdd())} />
      </FilterGroup>
    </FilterOptions>
  )
}
