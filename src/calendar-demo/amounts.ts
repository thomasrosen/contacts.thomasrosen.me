import { DAY, isoDay, isoMinutes, today } from '@/components/calendar/lib/time'
import type { CalendarEvent, EventIconName } from '@/components/calendar/lib/types'
import { EVENTS, LIFE, PEOPLE, SOURCES } from './data'

/** How full the calendar is: from nothing to far more than anyone has. */
export const AMOUNTS = ['empty', 'few', 'normal', 'packed'] as const
export type Amount = (typeof AMOUNTS)[number]

/** Always the same row of numbers, so a packed calendar looks alike on every visit. */
function random(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
}
const FIRST = ['Quick', 'Long', 'Late', 'Weekly', 'Open', 'Second', 'Extraordinarily detailed', 'Last', 'Shared', 'Big']
const SECOND = ['sync', 'review', 'coffee', 'walk', 'rehearsal', 'call', 'planning', 'dinner', 'training', 'neighbourhood committee', 'visit', 'talk']

function packed(): CalendarEvent[] {
  const r = random(7), pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const icons: (EventIconName | undefined)[] = [undefined, undefined, 'food', 'work', 'sport', 'music', 'party']
  const out: CalendarEvent[] = []
  const now = today()
  for (let d = now - 200; d < now + 200; d++) {
    const n = 8 + Math.floor(r() * 14)
    for (let i = 0; i < n; i++) {
      const start = d * DAY + (7 * 4 + Math.floor(r() * 60)) * 15, long = (1 + Math.floor(r() * 9)) * 15
      out.push({ id: `p${d}-${i}`, calendar: pick(SOURCES).id, title: `${pick(FIRST)} ${pick(SECOND)}`, start: isoMinutes(start), end: isoMinutes(start + long), icon: pick(icons), startApprox: r() < 0.1 ? '+1h/-1h' : undefined, status: r() < 0.06 ? 'tentative' : undefined, people: PEOPLE.slice(0, Math.floor(r() * PEOPLE.length)), place: r() < 0.4 ? { name: 'Old Warehouse', address: 'Billhorner Deich 9, 20539 Hamburg' } : undefined })
    }
    for (let i = 0; i < Math.floor(r() * 3); i++) out.push({ id: `a${d}-${i}`, calendar: pick(SOURCES).id, title: `${pick(FIRST)} ${pick(SECOND)}`, start: isoDay(d), end: isoDay(d + Math.floor(r() * 6)) })
  }
  return [...EVENTS, ...out]
}

function manyLives(): CalendarEvent[] {
  const r = random(11), pick = <T,>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)]
  const out: CalendarEvent[] = []
  for (let i = 0; i < 400; i++) {
    const y = 1900 + Math.floor(r() * 125), long = 1 + Math.floor(r() ** 3 * 40)
    out.push({ id: `m${i}`, calendar: pick(LIFE.groups).id, title: `${pick(FIRST)} ${pick(SECOND)}`, start: `${y}-0${1 + Math.floor(r() * 9)}`, end: String(Math.min(2026, y + long)), startApprox: r() < 0.3 ? '+2/-1' : undefined })
  }
  return [...LIFE.items, ...out]
}

export const eventsFor = (amount: Amount) => (amount === 'empty' ? [] : amount === 'few' ? EVENTS.filter((e) => ['dinner', 'visit', 'b-mira'].includes(e.id)) : amount === 'normal' ? EVENTS : packed())
export const lifeFor = (amount: Amount) => (amount === 'empty' ? [] : amount === 'few' ? LIFE.items.slice(4, 6) : amount === 'normal' ? LIFE.items : manyLives())
