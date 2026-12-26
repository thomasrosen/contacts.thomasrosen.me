import { tr } from '@/i18n'
import { useApp } from '@/context'
import { EVENT_TYPES, eventType, isYearly, setEventType, setYearly } from '@/model/ownHolidays'
import type { EventInfo } from '@/model/events'
import { ChoiceRow, SwitchRow } from './calendar/setting-row'
import { Group } from './Grouped'

/** What kind of event it is; a holiday may come round every year. */
export function EventTypeGroup({ event: { t } }: { event: EventInfo }) {
  const { doc, user } = useApp()
  const type = eventType(t)
  return (
    <Group>
      <ChoiceRow label={tr('eventType.type')} value={type} options={[...EVENT_TYPES]} onChange={(v) => setEventType(doc, user, t, v)} />
      {type === 'holiday' && <SwitchRow label={tr('eventType.every-year')} checked={isYearly(t)} onChange={(on) => setYearly(doc, user, t, on)} />}
    </Group>
  )
}
