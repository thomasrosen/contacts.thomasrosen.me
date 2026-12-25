import { createI18n, en } from './calendar/lib/i18n'

const n = (one: string, other: string) => (x: number) => `${x} ${x === 1 ? one : other}`

/** The calendar components in German, as far as the app shows them. */
export const GERMAN = createI18n('de-DE', {
  ...en,
  today: 'Heute',
  tomorrow: 'Morgen',
  yesterday: 'Gestern',
  now: 'Jetzt',
  allDay: 'ganztägig',
  week: (x) => `KW ${x}`,
  more: n('weiterer Eintrag', 'weitere Einträge'),
  repeats: 'Wiederholt sich',
  newEvent: 'Neuer Termin',
  noEvents: 'Keine Termine',
  previous: 'Zurück',
  next: 'Weiter',
  view: 'Ansicht',
  views: { month: 'Monat', week: 'Woche', days: 'Mehrere Tage', day: 'Tag', list: 'Liste', timeline: 'Zeitleiste', past: 'Rückblick' },
})
