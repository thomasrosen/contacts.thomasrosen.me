import { locale, tr } from '@/i18n'
import { dateStyle } from '@/i18n/locale'
import { DATE_ORDER, dateText, monthText, weekdayText } from '@/i18n/when'
import { createI18n, en } from './calendar/lib/i18n'
import { dateFrom, today } from './calendar/lib/time'

const words = createI18n(locale, {
  ...en,
  today: tr('common.today'),
  tomorrow: tr('common.tomorrow'),
  yesterday: tr('common.yesterday'),
  now: tr('common.now'),
  allDay: tr('calendar.all-day'),
  week: (x) => tr('calendar.week-n', { x }),
  more: (n) => tr('calendar.more', { n }),
  repeats: tr('calendar.repeats'),
  newEvent: tr('common.event-new'),
  noEvents: tr('calendar.no-events'),
  previous: tr('common.back'),
  next: tr('common.next'),
  view: tr('calendar.view'),
  views: { month: tr('common.month'), week: tr('common.week'), days: tr('calendar.view-days'), day: tr('common.day'), list: tr('common.list'), timeline: tr('calendar.view-timeline'), past: tr('common.look-back') },
})

/** The calendar components in the language of the app, as far as it shows them, with dates the way it writes them. */
export const CALENDAR_TEXTS: typeof words = {
  ...words,
  dateOrder: DATE_ORDER,
  ...(dateStyle !== locale && {
    monthYear: (d) => monthText(dateFrom(d).year, dateFrom(d).month),
    longDay: (d) => {
      const { year, month, day } = dateFrom(d)
      return weekdayText(new Date(year, month - 1, day), year !== dateFrom(today()).year)
    },
    mediumDay: (d) => {
      const { year, month, day } = dateFrom(d)
      return dateText({ y: year, m: month, d: day })
    },
  }),
}
