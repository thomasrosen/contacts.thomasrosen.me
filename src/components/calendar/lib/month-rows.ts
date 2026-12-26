import { DAY, dateFrom, monthStart, weekStart } from './time'

/** Months one below the other, each in its own rows: which week lies where. */
export const MONTHS = 1200
/** Room for the name above each month, in px. */
export const TITLE = 60
/** A line with something about the whole month under its name, and how many of them there are at most. */
export const NOTE = 28, NOTES = 3

export type MonthRows = ReturnType<typeof monthRows>

/** `middle`: a day in the month from which the same number of months can be reached to both sides; `notes`: how many lines stand under the name of the month that begins on this day. */
export function monthRows(middle: number, notes: (first: number) => number = () => 0) {
  const { year, month } = dateFrom(middle)
  /** First day of each month and how many weeks come before it; one more than there are months, as the end. */
  const first: number[] = [], before: number[] = [0]
  for (let i = 0; i <= MONTHS; i++) first.push(Date.UTC(year, month - 1 - MONTHS / 2 + i, 1) / (DAY * 60_000))
  for (let i = 0; i < MONTHS; i++) before.push(before[i] + (weekStart(first[i + 1] - 1) - weekStart(first[i])) / 7 + 1)
  /** Room for the names of all months before each one, and what stands under them. */
  const heads: number[] = [0]
  for (let i = 0; i < MONTHS; i++) {
    const n = Math.min(NOTES, notes(first[i]))
    heads.push(heads[i] + TITLE + (n && n * NOTE + 8))
  }
  const search = (list: number[], x: number) => {
    let a = 0, b = list.length - 1
    while (a < b) {
      const m = (a + b + 1) >> 1
      if (list[m] <= x) a = m
      else b = m - 1
    }
    return a
  }
  /** The month (its number here) of a day, and of a row. */
  const monthOfDay = (day: number) => Math.min(MONTHS - 1, search(first, monthStart(day)))
  const monthOfRow = (w: number) => Math.min(MONTHS - 1, search(before, w))
  const rowOf = (day: number) => {
    const i = monthOfDay(day)
    return before[i] + (weekStart(day) - weekStart(first[i])) / 7
  }
  const top = (w: number, row: number) => heads[monthOfRow(w) + 1] + w * row
  return {
    first,
    before,
    heads,
    count: before[MONTHS],
    monthOfDay,
    monthOfRow,
    rowOf,
    /** Upper edge of a row and of a month's name, in px. */
    top,
    titleTop: (i: number, row: number) => heads[i] + before[i] * row,
    /** The row at a height, and how far into it (0…1; below 0 in the name above it). */
    at: (y: number, row: number) => {
      let a = 0, b = before[MONTHS] - 1
      while (a < b) {
        const m = (a + b + 1) >> 1
        if (top(m, row) - (before[monthOfRow(m)] === m ? heads[monthOfRow(m) + 1] - heads[monthOfRow(m)] : 0) <= y) a = m
        else b = m - 1
      }
      return { w: a, part: (y - top(a, row)) / row }
    },
    /** Monday of a row and the days of it that belong to the month. */
    week: (w: number) => {
      const i = monthOfRow(w), start = weekStart(first[i]) + (w - before[i]) * 7
      return { start, first: Math.max(start, first[i]), last: Math.min(start + 6, first[i + 1] - 1) }
    },
  }
}

// ---------------------------------------------------------------- how much a row shows

/** What a row of a height shows: only numbers, dots for the events, or that many of them. */
export type MonthDetail = 'numbers' | 'dots' | number

export const HEAD = 32
const NUMBERS = 36, DOTS = 46
export const laneHeight = (dayWidth: number) => (dayWidth > 110 ? 22 : 20)

export const monthDetail = (row: number, lane: number): MonthDetail => {
  const n = Math.floor((row - HEAD - 1) / lane)
  return n >= 1 ? n : row >= DOTS ? 'dots' : 'numbers'
}
/** The nearest height at which nothing is cut off: zooming comes to rest there. */
export function restingRow(row: number, lane: number, largest: number) {
  const steps = [NUMBERS, DOTS + 2]
  for (let n = 1; HEAD + 4 + n * lane <= largest; n++) steps.push(HEAD + 4 + n * lane)
  return steps.reduce((best, s) => (Math.abs(Math.log(s / row)) < Math.abs(Math.log(best / row)) ? s : best))
}
export const SMALLEST_ROW = NUMBERS
