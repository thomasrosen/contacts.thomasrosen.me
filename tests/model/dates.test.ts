import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { approxString, comparePeriods, formatPartialDate, formatPeriod, parseApprox, parseDateParts, periodRange, periodSortKey, toIsoDate, totalSpan } from '@/model/period'

beforeAll(() => void vi.useFakeTimers({ now: new Date('2026-06-15T12:00') }))
afterAll(() => void vi.useRealTimers())

describe('Daten, von denen nur ein Teil bekannt ist', () => {
  it.each([
    ['2023', '2023'],
    ['2023-10', 'Okt. 2023'],
    ['2023-10-04', '4. Okt. 2023'],
    ['--10-04', '4. Okt.'],
    ['--10', 'Okt.'],
    ['---04', '4.?.'],
    ['2023-XX-04', '4.?.2023'],
  ])('%s bleibt beim Lesen und Schreiben gleich und heißt „%s“', (stored, text) => {
    const parts = parseDateParts(stored)
    expect(toIsoDate(parts)).toBe(stored)
    expect(formatPartialDate(parts)).toBe(text)
  })

  it.each(['', 'gestern', '2023-13-01', '--99-99'])('liest aus „%s“ keinen falschen Monat oder Tag', (s) => {
    const { m, d } = parseDateParts(s)
    expect([m, d]).toEqual([undefined, undefined])
  })
})

describe('Ungefähre Daten', () => {
  it.each(['+5', '-5', '+2/-5', '+3m', '+14d', ''])('„%s“ bleibt beim Lesen und Schreiben gleich', (s) => expect(approxString(parseApprox(s))).toBe(s))

  it('liest alte Werte ohne Vorzeichen bei Von als später, bei Bis als früher', () => {
    expect(approxString(parseApprox('5'))).toBe('+5')
    expect(approxString(parseApprox('5', -1))).toBe('-5')
  })
})

describe('Zeiträume', () => {
  it.each([
    ['2020', '2022', '2020 – 2022 · 2 Jahre'],
    ['2026-01', '', 'Jan. 2026 – heute · 6 Monate'],
    ['', '2025-09', 'bis Sept. 2025'],
    ['--07-26', '', '26. Juli – heute'],
    ['', '', ''],
  ])('von „%s“ bis „%s“', (from, to, text) => expect(formatPeriod(from, to)).toBe(text))

  it('nennt bei ungefähren Daten die Spanne und die längste Dauer', () => {
    expect(formatPeriod('2015', '2020', { start: parseApprox('+5'), end: parseApprox('+2') })).toBe('2015…2020 – 2020…2022 · bis zu 7 Jahre')
  })

  it('sortiert Laufendes nach oben, dann das Neueste, ohne Datum nach unten', () => {
    const periods = [['', ''], ['2010', '2012'], ['2005', ''], ['2011', '2020']]
    expect([...periods].sort((a, b) => comparePeriods(periodSortKey(a[0], a[1]), periodSortKey(b[0], b[1])))).toEqual([periods[2], periods[3], periods[1], periods[0]])
  })

  it('rechnet mit allem, was sein kann', () => {
    const [from, to] = periodRange('2010', '2012', { start: parseApprox('-1'), end: parseApprox('+1') })
    expect([from, to]).toEqual([2009 * 12, 2013 * 12 + 11])
    expect(periodRange('', '')).toEqual([-Infinity, Infinity])
    expect(totalSpan([{ start: '2010', end: '2012' }, { start: '2015', end: '2016' }])).toBe('6 Jahre')
  })
})
