import { tr } from '@/i18n'
import { createI18n, en } from './calendar/lib/i18n'

const n = (one: string, other: string) => (x: number) => `${x} ${x === 1 ? one : other}`

/** The calendar components in German, as far as the app shows them. */
export const GERMAN = createI18n('de-DE', {
  ...en,
  today: tr('common.today'),
  tomorrow: tr('common.tomorrow'),
  yesterday: tr('common.yesterday'),
  now: tr('common.now'),
  allDay: 'ganztägig',
  week: (x) => `KW ${x}`,
  more: n('weiterer Eintrag', 'weitere Einträge'),
  repeats: 'Wiederholt sich',
  newEvent: tr('common.event-new'),
  noEvents: 'Keine Termine',
  previous: tr('common.back'),
  next: tr('common.next'),
  view: 'Ansicht',
  views: { month: tr('common.month'), week: tr('common.week'), days: 'Mehrere Tage', day: tr('common.day'), list: tr('common.list'), timeline: 'Zeitleiste', past: tr('common.look-back') },
})
