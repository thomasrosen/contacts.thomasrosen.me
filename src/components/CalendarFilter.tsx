import { HOLIDAY_GROUPS, STATES } from '@/model/holidays'
import { LIST_KINDS } from '@/model/specialDays'
import { useUi } from '@/state/ui'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { FilterGroup, FilterOptions } from './Search'

const EVERYWHERE = 'alle'
const PLACES = [{ value: EVERYWHERE, label: 'Alle' }, ...Object.entries(STATES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'de'))]

/** What the calendar shows, in all its views: the kinds of entries and the holidays. */
export function CalendarFilter() {
  const hidden = useUi((u) => u.eventsHidden), holidays = useUi((u) => u.holidays), { set } = useUi.getState()
  const without = <T,>(list: T[], x: T, on: boolean) => (on ? list.filter((y) => y !== x) : [...list, x])
  return (
    <FilterOptions>
      <FilterGroup title="Kalender">
        {LIST_KINDS.map((k) => (
          <SwitchRow key={k.id} label={k.label} checked={!hidden.includes(k.id)} onChange={(on) => set({ eventsHidden: without(hidden, k.id, on) })} />
        ))}
      </FilterGroup>
      <FilterGroup title="Feiertage">
        {HOLIDAY_GROUPS.flatMap((g) => [
          <SwitchRow key={g.id} label={g.label} checked={!holidays.off.includes(g.id)} onChange={(on) => set({ holidays: { ...holidays, off: without(holidays.off, g.id, on) } })} />,
          ...(g.id === 'de' && !holidays.off.includes('de') ? [<ChoiceRow key="state" label="Bundesland" value={holidays.state || EVERYWHERE} options={PLACES} onChange={(v) => set({ holidays: { ...holidays, state: v === EVERYWHERE ? '' : v } })} />] : []),
        ])}
      </FilterGroup>
    </FilterOptions>
  )
}
