import { describe, expect, it } from 'vitest'
import { hasNeighbours, layoutBars, layoutDay, packLanes } from '@/components/calendar/lib/layout'
import { buildRule, expand, nextDates, OccurrenceIndex, parseRule } from '@/components/calendar/lib/recurrence'
import { dayFrom, isoDay, minutesFrom, monthStart, partialRange, weekNumber, weekStart } from '@/components/calendar/lib/time'
import type { CalendarEvent } from '@/components/calendar/lib/types'

const event = (id: string, start: string, end?: string, more: Partial<CalendarEvent> = {}): CalendarEvent => ({ id, calendar: 'c', title: id, start, end, ...more })
const all = (events: CalendarEvent[], from: string, to: string) => expand(events, [], minutesFrom(from), minutesFrom(to))
const days = (events: CalendarEvent[], from: string, to: string) => all(events, from, to).map((o) => isoDay(Math.floor(o.start / 1440)))

describe('Zeit', () => {
  it('kennt Wochen und Monate', () => {
    expect(isoDay(weekStart(dayFrom('2026-12-25')))).toBe('2026-12-21')
    expect(weekNumber(dayFrom('2027-01-01'))).toBe(53)
    expect(isoDay(monthStart(dayFrom('2024-02-29')))).toBe('2024-02-01')
    expect(partialRange('2024-02').map((m) => isoDay(m / 1440))).toEqual(['2024-02-01', '2024-03-01'])
  })
})

describe('Serien', () => {
  it('bleiben über die Zeitumstellung bei ihrer Uhrzeit', () => {
    const list = all([event('a', '2026-03-22T19:00', undefined, { rrule: 'FREQ=WEEKLY' })], '2026-03-20', '2026-04-10')
    expect(list.map((o) => o.start % 1440)).toEqual([1140, 1140, 1140])
  })
  it('lassen ausgenommene Tage aus und enden, wann sie sollen', () => {
    expect(days([event('a', '2026-01-01', undefined, { rrule: 'FREQ=DAILY;COUNT=4', exdates: ['2026-01-02'] })], '2025-01-01', '2027-01-01')).toEqual(['2026-01-01', '2026-01-03', '2026-01-04'])
  })
  it('zeigen auch einen Termin, der vor dem Ausschnitt begann', () => {
    expect(days([event('a', '2026-01-01', '2026-01-05')], '2026-01-04', '2026-01-06')).toEqual(['2026-01-01'])
  })
  it.each(['FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH', 'FREQ=MONTHLY;BYDAY=-1FR', 'FREQ=MONTHLY;BYMONTHDAY=1,15', 'FREQ=DAILY;COUNT=5', 'FREQ=YEARLY;UNTIL=20300101T235959Z'])('%s bleibt beim Bearbeiten gleich', (rule) => expect(buildRule(parseRule(rule), '2026-01-06')).toBe(rule))
  it('nennt die nächsten Male', () => {
    expect(nextDates(event('a', '2026-01-30', undefined, { rrule: 'FREQ=MONTHLY;BYDAY=-1FR' }), dayFrom('2026-02-01'), 2).map(isoDay)).toEqual(['2026-02-27', '2026-03-27'])
  })
  it('der Index nennt dasselbe wie die direkte Suche', () => {
    const events = [event('a', '2026-01-30T22:00', '2026-02-02T10:00'), event('b', '2026-01-01T09:00', undefined, { rrule: 'FREQ=WEEKLY' }), event('c', '2026-02-01')]
    const from = dayFrom('2026-01-31'), to = dayFrom('2026-02-10')
    expect(new OccurrenceIndex(events, []).days(from, to).map((o) => o.key)).toEqual(all(events, '2026-01-31', '2026-02-11').map((o) => o.key))
  })
})

describe('Anordnung', () => {
  const day = dayFrom('2026-05-04')
  it('ein Tag: nichts verdeckt etwas anderes ganz, alles bleibt im Tag', () => {
    const list = all([event('a', '2026-05-04T09:00', '2026-05-04T12:00'), event('b', '2026-05-04T10:00', '2026-05-04T11:00'), event('c', '2026-05-04T10:00', '2026-05-04T11:00'), event('d', '2026-05-04T23:30', '2026-05-05T02:00')], '2026-05-04', '2026-05-05')
    const placed = layoutDay(list, day, 48)
    expect(placed).toHaveLength(4)
    for (const p of placed) {
      expect(p.left).toBeGreaterThanOrEqual(0)
      expect(p.bottom).toBeGreaterThan(p.top)
    }
    const [b, c] = ['b', 'c'].map((id) => placed.find((p) => p.o.event.id === id)!)
    expect([b.left, b.inset]).not.toEqual([c.left, c.inset])
  })
  it('um einen Termin ist nur etwas los, wenn in seinen Stunden etwas anderes steht', () => {
    const around = (start: string, end: string, ...others: CalendarEvent[]) => {
      const list = all([event('a', start, end), ...others], '2026-05-01', '2026-06-01')
      return hasNeighbours(list.find((o) => o.event.id === 'a')!, list)
    }
    const dinner = ['2026-05-04T18:00', '2026-05-04T20:00'] as const, trip = ['2026-05-04T16:15', '2026-05-07T17:15'] as const
    expect(around(...dinner)).toBe(false)
    expect(around(...trip)).toBe(false)
    expect(around(...dinner, event('b', '2026-05-04T08:00', '2026-05-04T09:00'))).toBe(false)
    expect(around(...dinner, event('b', ...trip))).toBe(false)
    expect(around(...dinner, event('b', '2026-05-04T20:30', '2026-05-04T22:00'))).toBe(true)
    expect(around(...trip, event('b', ...dinner))).toBe(true)
  })
  it('Balken über mehrere Tage liegen nie aufeinander', () => {
    const bars = layoutBars(all([event('a', '2026-05-04', '2026-05-06'), event('b', '2026-05-05', '2026-05-07'), event('c', '2026-05-07', '2026-05-08'), event('d', '2026-05-01', '2026-05-20')], '2026-05-01', '2026-06-01'), day, day + 6)
    for (const a of bars) for (const b of bars) if (a !== b && a.lane === b.lane) expect(a.last < b.first || b.last < a.first).toBe(true)
    expect(bars.find((b) => b.o.event.id === 'd')).toMatchObject({ before: true, after: true, first: day, last: day + 6 })
  })
  it('was nach Mitternacht endet, steht an beiden Tagen, auch über den Monatswechsel', () => {
    const on = (list: CalendarEvent[], first: string, last: string) => layoutBars(all(list, '2026-12-01', '2027-02-01'), dayFrom(first), dayFrom(last)).map((b) => [isoDay(b.first), isoDay(b.last), b.before, b.after])
    const party = event('a', '2026-12-31T20:00', '2027-01-01T03:00', { endApprox: '+3h' })
    expect(on([party], '2026-12-28', '2026-12-31')).toEqual([['2026-12-31', '2026-12-31', false, true]])
    expect(on([party], '2027-01-01', '2027-01-03')).toEqual([['2027-01-01', '2027-01-01', true, false]])
    expect(on([event('b', '2026-12-08T22:00', '2026-12-09T02:00')], '2026-12-07', '2026-12-13')).toEqual([['2026-12-08', '2026-12-09', false, false]])
    // over at midnight, or without a known end: only the day it began
    expect(on([event('c', '2026-12-08T20:00', '2026-12-09T00:00')], '2026-12-07', '2026-12-13')).toEqual([['2026-12-08', '2026-12-08', false, false]])
    expect(on([event('d', '2026-12-08T23:30')], '2026-12-07', '2026-12-13')).toEqual([['2026-12-08', '2026-12-08', false, false]])
  })
  it('Zeilen der Zeitleiste halten Abstand', () => {
    const { lanes, count } = packLanes([{ id: 'a', from: 0, to: 10 }, { id: 'b', from: 12, to: 20 }, { id: 'c', from: 16, to: 30 }], 5)
    expect(count).toBe(2)
    expect([lanes.get('a'), lanes.get('b'), lanes.get('c')]).toEqual([0, 1, 0])
  })
})
