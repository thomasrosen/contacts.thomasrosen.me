import { createI18n, en } from './calendar/lib/i18n'

/** The calendar components in German, as far as the app shows them. */
export const GERMAN = createI18n('de-DE', {
  ...en,
  now: 'Jetzt',
  allDay: 'ganztägig',
  repeats: 'Wiederholt sich',
  timeline: { zoomIn: 'Näher heran', zoomOut: 'Weiter weg', all: 'Alles zeigen', legend: 'Legende', scale: 'Maßstab' },
})
