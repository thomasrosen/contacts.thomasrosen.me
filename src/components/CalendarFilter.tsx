import { locale, tr } from '@/i18n'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { DEFAULT_HOLIDAYS, HOLIDAY_GROUPS, STATES } from '@/model/holidays'
import { hiddenHolidays, showHiddenHolidays } from '@/model/ownHolidays'
import { LIST_KINDS } from '@/model/specialDays'
import { useUi } from '@/state/ui'
import { ChoiceRow } from './calendar/setting-row'
import { AddRow, addRowClass } from './Grouped'
import { OptionGroup, PickBadge, ViewOptions } from './ViewOptions'

const EVERYWHERE = 'alle'
const PLACES = [{ value: EVERYWHERE, label: tr('common.all') }, ...Object.entries(STATES).map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, locale))]

/** What the calendar shows, in all its views: the kinds of entries and the holidays. */
export function CalendarFilter({ onAdd }: { /** a holiday of one's own */ onAdd: () => void }) {
  const { doc, user } = useApp()
  useDocVersion(doc, { throttleMs: 500 })
  const away = hiddenHolidays(doc).length
  const hidden = useUi((u) => u.eventsHidden), holidays = useUi((u) => u.holidays), { set } = useUi.getState()
  const turn = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x])
  return (
    <ViewOptions
      help="events"
      changed={[hidden.length, holidays.off.length, holidays.state !== DEFAULT_HOLIDAYS.state]}
      onReset={() => set({ eventsHidden: [], holidays: DEFAULT_HOLIDAYS })}
    >
      {(close) => (
        <>
          <OptionGroup title={tr('viewOptions.show')} badges>
            {LIST_KINDS.map((k) => (
              <PickBadge key={k.id} label={k.label} on={!hidden.includes(k.id)} onClick={() => set({ eventsHidden: turn(hidden, k.id) })} />
            ))}
          </OptionGroup>
          <OptionGroup title={tr('common.holidays')} badges>
            {HOLIDAY_GROUPS.map((g) => (
              <PickBadge key={g.id} label={g.label} on={!holidays.off.includes(g.id)} onClick={() => set({ holidays: { ...holidays, off: turn(holidays.off, g.id) } })} />
            ))}
          </OptionGroup>
          <OptionGroup>
            {!holidays.off.includes('de') && <ChoiceRow label={tr('common.state')} value={holidays.state || EVERYWHERE} options={PLACES} onChange={(v) => set({ holidays: { ...holidays, state: v === EVERYWHERE ? '' : v } })} />}
            {away > 0 && (
              <button className={addRowClass} onClick={() => showHiddenHolidays(doc, user)}>
                <span className="flex-1">{tr('calendarFilter.show-hidden')}</span>
                <span className="text-muted-foreground tabular-nums">{away}</span>
              </button>
            )}
            <AddRow label={tr('common.holiday')} ariaLabel={tr('calendarFilter.holiday-add')} onClick={() => (close(), onAdd())} />
          </OptionGroup>
        </>
      )}
    </ViewOptions>
  )
}
