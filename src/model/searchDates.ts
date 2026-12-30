import { LOCALES } from '../i18n'
import { baseOf, locale } from '../i18n/locale'
import { MONTHS_EVERYWHERE } from '../i18n/when'
import { daysInMonth } from './period'
import { SPOKEN, type Says } from './searchWords'
import { fold } from './text'

/*
 * Times in what is searched for, in the language of the app, in English and in German at once: "3. Mai 2024", "May 3, 2024",
 * "letzte 3 Monate", "Sommer 2024", "im Mai", "jeden Montag", "vor 2020". They come out as the formal
 * version has them: "2024-05-03", "2024-06..2024-08", "--05" (every year), "mon", "..2019".
 */

const pad = (n: number) => String(n).padStart(2, '0')
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const month = (y: number, m: number) => day(new Date(y, m - 1, 1)).slice(0, 7)
const names = (f: Intl.DateTimeFormatOptions, dates: Date[]) => SPOKEN.map((l) => dates.map((d) => fold(new Intl.DateTimeFormat(l, { ...f, timeZone: 'UTC' }).format(d)).replace(/\./g, '')))
const twelve = Array.from({ length: 12 }, (_, m) => new Date(Date.UTC(2024, m, 1)))
const LONG = MONTHS_EVERYWHERE.filter((_, i) => (LOCALES[i] ? SPOKEN.includes(LOCALES[i]) : baseOf(locale) === 'cs')).map((l) => l.map(fold)), SHORT = names({ month: 'short' }, twelve)
const monthOf = (w: string, short = true) => {
  for (const list of short ? [...LONG, ...SHORT] : LONG) if (list.includes(w)) return list.indexOf(w) + 1
  return 0
}
export const WEEK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
/** Sunday first; the 1st of September 2024 is one. */
const DAYS = [...names({ weekday: 'long' }, Array.from({ length: 7 }, (_, d) => new Date(Date.UTC(2024, 8, 1 + d)))), ...(baseOf(locale) === 'cs' ? ['neděli pondělí úterý středu čtvrtek pátek sobotu'.split(' ').map(fold)] : [])]
/** "la semana pasada", "l'anno scorso": what is said about it comes after it. */
const AFTERWARDS = ['es', 'fr', 'it'].includes(baseOf(locale))
/** Between day, month and year: "3 de mayo de 2024" */
const OF = /^(?:of|de|del|di|d')$/
const weekdayOf = (w: string) => Math.max(...DAYS.map((l) => l.indexOf(w)))
/** "montags", "Mondays" */
const everyWeekday = (w: string) => (w.endsWith('s') ? weekdayOf(w.slice(0, -1)) : -1)

const TURNS = [['last', -1], ['this', 0], ['next', 1]] as const
/** First and last month of each. */
const SEASONS = [['spring', 3], ['summer', 6], ['autumn', 9], ['winter', 12]] as const

/** A time as it is read: from its first to its last day (or month, or year). */
type Point = { a: string; b: string; n: number; /** comes round */ round?: boolean }
export type FoundDate = { value: string; n: number; /** only a year, which could also be any number */ bare?: boolean }

const span = (a: string, b = a) => (a === b ? a : `${a}..${b}`)
/** The last one before `v`, as exactly as `v` is. */
function before(v: string) {
  const [y, m, d] = v.split('-').map(Number)
  return d ? day(new Date(y, m - 1, d - 1)) : m ? month(y, m - 1) : String(y - 1)
}
function after(v: string) {
  const [y, m, d] = v.split('-').map(Number)
  return d ? day(new Date(y, m - 1, d + 1)) : m ? month(y, m + 1) : String(y + 1)
}

/** The time that begins with word `at`; `n`: how many words it has. */
export function readDate(s: Says, at: number, today: Date): FoundDate | null {
  const { is, w } = s, Y = today.getFullYear(), M = today.getMonth() + 1, D = today.getDate()
  const year = (i: number) => (/^(?:19|20)\d\d$/.test(w(i)) ? Number(w(i)) : 0)
  /** The same after "de"; `n`: how many words that is */
  const yearAfter = (i: number) => (year(i) ? { y: year(i), n: 1 } : OF.test(w(i)) && year(i + 1) ? { y: year(i + 1), n: 2 } : { y: 0, n: 0 })
  const small = (i: number, max: number) => {
    const n = /^(\d{1,2})(?:\.|st|nd|rd|th|er|º|°)?$/.exec(w(i))?.[1]
    return n && Number(n) > 0 && Number(n) <= max ? Number(n) : 0
  }
  const unit = (i: number) => (['day', 'week', 'month', 'year'] as const).map((u) => ({ u, n: is(i, u) })).find((x) => x.n)
  const back = (u: string, n: number) => (u === 'year' ? new Date(Y - n, M - 1, D) : u === 'month' ? new Date(Y, M - 1 - n, Math.min(D, daysInMonth(((M - 1 - n) % 12 + 12) % 12 + 1))) : new Date(Y, M - 1, D - n * (u === 'week' ? 7 : 1)))
  const week = (off: number) => {
    const monday = D - ((today.getDay() + 6) % 7) + off * 7
    return [day(new Date(Y, M - 1, monday)), day(new Date(Y, M - 1, monday + 6))]
  }
  const season = (first: number, y: number, n: number): Point => ({ a: month(y, first), b: month(y, first + 2), n })
  const seasonAt = (i: number) => {
    for (const [k, m] of SEASONS) {
      const n = is(i, k)
      if (n) return { m, n }
    }
    return null
  }

  /** What is at `j` of the last (-1), this (0) or next (1) time: "Woche", "Montag", "Mai", "Sommer" */
  const turned = (j: number, step: number): Point | null => {
    const u = unit(j)
    if (u) {
      const [a, b] = u.u === 'year' ? [String(Y + step), String(Y + step)] : u.u === 'month' ? [month(Y, M + step), month(Y, M + step)] : u.u === 'week' ? week(step) : [day(new Date(Y, M - 1, D + step)), day(new Date(Y, M - 1, D + step))]
      return { a, b, n: u.n }
    }
    const end = is(j, 'weekend')
    if (end) {
      const monday = new Date(`${week(step < 0 || (step > 0 && [0, 6].includes(today.getDay())) ? step : 0)[0]}T12:00`)
      return { a: day(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 5)), b: day(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 6)), n: end }
    }
    const wd = weekdayOf(w(j))
    if (wd >= 0) {
      const by = (wd - today.getDay() + 7) % 7, off = step < 0 ? by - 7 : step > 0 ? by || 7 : by
      return { a: day(new Date(Y, M - 1, D + off)), b: day(new Date(Y, M - 1, D + off)), n: 1 }
    }
    const mm = monthOf(w(j)), se = seasonAt(j)
    if (mm) {
      const y = Y + (step < 0 ? (mm >= M ? -1 : 0) : step > 0 ? (mm <= M ? 1 : 0) : 0)
      return { a: month(y, mm), b: month(y, mm), n: 1 }
    }
    if (se) {
      const over = se.m + 2 < M, y = Y + (step < 0 ? (over ? 0 : -1) : step > 0 ? (se.m <= M ? 1 : 0) : 0)
      return season(se.m, y, se.n)
    }
    return null
  }

  /** One day, month, year … */
  const point = (i: number, loose = false): Point | null => {
    const iso = /^(\d{4})-(\d\d)(?:-(\d\d))?$/.exec(w(i))
    if (iso && Number(iso[2]) <= 12) return { a: w(i), b: w(i), n: 1 }
    const dots = /^(\d{1,2})[./](\d{1,2})[./](\d{4}|\d\d)?$/.exec(w(i))
    if (dots) {
      const d = Number(dots[1]), m = Number(dots[2]), y = dots[3] ? Number(dots[3].padStart(4, '20')) : 0
      if (m < 1 || m > 12 || d < 1 || d > 31) return null
      const v = `${y || '-'}-${pad(m)}-${pad(d)}`
      return { a: v, b: v, n: 1, round: !y }
    }
    for (const [k, off] of [['today', 0], ['yesterday', -1], ['before-yesterday', -2], ['tomorrow', 1], ['after-tomorrow', 2]] as const) {
      const n = is(i, k)
      if (n) return { a: day(new Date(Y, M - 1, D + off)), b: day(new Date(Y, M - 1, D + off)), n }
    }
    // 3. Mai 2024, 3rd of May, May 3, 2024
    const d = small(i, 31)
    if (d) {
      // 3. 5. 2024
      const number = /\.$/.test(w(i)) && /^\d{1,2}\.$/.test(w(i + 1)) ? small(i + 1, 12) : 0
      if (number) {
        const y = year(i + 2), v = `${y || '-'}-${pad(number)}-${pad(d)}`
        return { a: v, b: v, n: y ? 3 : 2, round: !y }
      }
      const of = OF.test(w(i + 1)) ? 1 : 0, m = monthOf(w(i + 1 + of))
      if (m) {
        const { y, n } = yearAfter(i + 2 + of), v = `${y || '-'}-${pad(m)}-${pad(d)}`
        return { a: v, b: v, n: 2 + of + n, round: !y }
      }
    }
    // la semana pasada, 3 derniers mois
    if (AFTERWARDS) {
      const count = s.count(i)
      for (const [k, step] of TURNS) {
        const p = turned(i, step), n = p ? is(i + p.n, k) : 0
        if (p && n) return { ...p, n: p.n + n }
        const m = count && step ? is(i + 1, k) : 0, u = m ? unit(i + 1 + m) : undefined
        if (u) return step < 0 ? { a: day(back(u.u, count)), b: day(today), n: 1 + m + u.n } : { a: day(today), b: day(back(u.u, -count)), n: 1 + m + u.n }
      }
    }
    const m = monthOf(w(i))
    if (m) {
      const { y, n } = yearAfter(i + 1)
      if (y) return { a: month(y, m), b: month(y, m), n: 1 + n }
      const dd = small(i + 1, 31)
      if (dd && !s.unitAt(i + 2)) {
        const y = year(i + 2), v = `${y || '-'}-${pad(m)}-${pad(dd)}`
        return { a: v, b: v, n: y ? 3 : 2, round: !y }
      }
      // alone it may be a name
      return loose && monthOf(w(i), false) ? { a: `--${pad(m)}`, b: `--${pad(m)}`, n: 1, round: true } : null
    }
    const sea = seasonAt(i)
    if (sea) {
      const { y, n } = yearAfter(i + sea.n)
      if (y) return season(sea.m, y, sea.n + n)
      return loose ? { a: `--${pad(sea.m)}`, b: `--${pad(((sea.m + 1) % 12) + 1)}`, n: sea.n, round: true } : null
    }
    for (const [k, step] of TURNS) {
      const n = is(i, k)
      if (!n) continue
      const j = i + n, count = s.count(j)
      if (count && step) {
        const u = unit(j + 1)
        if (u) return step < 0 ? { a: day(back(u.u, count)), b: day(today), n: n + 1 + u.n } : { a: day(today), b: day(back(u.u, -count)), n: n + 1 + u.n }
      }
      const p = turned(j, step)
      return p && { ...p, n: n + p.n }
    }
    // vor 3 Monaten, 3 months ago
    const ago = is(i, 'before') || is(i, 'ago'), n = s.count(i + ago), u = n ? unit(i + ago + 1) : undefined
    if (u) {
      const far = is(i + ago + 1 + u.n, 'ago')
      if (ago || far) {
        const at = back(u.u, n), a = u.u === 'year' ? String(at.getFullYear()) : u.u === 'month' ? day(at).slice(0, 7) : day(at)
        return { a: u.u === 'week' ? week(-n)[0] : a, b: u.u === 'week' ? week(-n)[1] : a, n: ago + 1 + u.n + far }
      }
    }
    // 1990er, in den 90ern, the 90s
    const ten = /^((?:19|20)?\d0)(?:er|ern|s)$/.exec(w(i))?.[1]
    if (ten) {
      const y = Number(ten.length === 2 ? (Number(ten) > 30 ? 19 : 20) + ten : ten)
      return { a: String(y), b: String(y + 9), n: 1 }
    }
    return year(i) ? { a: w(i), b: w(i), n: 1 } : null
  }

  const every = is(at, 'every')
  if (every || everyWeekday(w(at)) >= 0) {
    const j = at + every, wd = every ? weekdayOf(w(j)) : everyWeekday(w(j))
    if (wd >= 0) return { value: WEEK[wd], n: every + 1 }
    const p = point(j, true)
    return p?.round ? { value: span(p.a, p.b), n: every + p.n } : null
  }

  // 3. bis 9. Mai 2024
  const one = small(at, 31), to = one ? is(at + 1, 'to') : 0
  if (to && small(at + 1 + to, 31)) {
    const p = point(at + 1 + to)
    if (p && /-\d\d-\d\d$/.test(p.a)) return { value: span(p.a.slice(0, -2) + pad(one), p.a), n: 1 + to + p.n }
  }
  // zwischen 2019 und 2021
  const between = is(at, 'between')
  if (between) {
    const a = point(at + between, true), and = a ? is(at + between + a.n, 'and') : 0, b = and ? point(at + between + a!.n + and, true) : null
    return a && b && !!a.round === !!b.round ? { value: span(a.a, b.b), n: between + a.n + and + b.n } : null
  }
  const first = point(at)
  if (!first) {
    for (const [k, make] of [
      ['since', (p: Point) => `${p.a}..`],
      ['after', (p: Point) => `${after(p.b)}..`],
      ['before', (p: Point) => `..${before(p.a)}`],
      ['until', (p: Point) => `..${p.b}`],
    ] as const) {
      const n = is(at, k), p = n ? point(at + n) : null
      if (!p || p.round) continue
      const till = k === 'since' ? is(at + n + p.n, 'to') : 0, b = till ? point(at + n + p.n + till) : null
      return b ? { value: span(p.a, b.b), n: n + p.n + till + b.n } : { value: make(p), n: n + p.n }
    }
    // im Mai, am 24. Dezember, von 2019 bis 2021, in 2024
    const n = is(at, 'in') || is(at, 'from')
    if (!n) return null
    const skip = is(at + n, 'filler'), inner = point(at + n + skip, !!is(at, 'in'))
    if (!inner) return null
    const more = is(at, 'from') ? is(at + n + skip + inner.n, 'to') : 0, b = more ? point(at + n + skip + inner.n + more) : null
    return { value: b ? span(inner.a, b.b) : span(inner.a, inner.b), n: n + skip + inner.n + (b ? more + b.n : 0) }
  }
  let end = at + first.n
  const till = is(end, 'to'), second = till ? point(end + till) : null
  if (second && !!second.round === !!first.round) return { value: span(first.a, second.b), n: first.n + till + second.n }
  // 18 bis 22 Uhr, 18:30
  if (/^\d{4}-\d\d-\d\d$/.test(first.a) && first.a === first.b) {
    const clock = (i: number) => {
      const [, h, min, half] = /^(\d{1,2})(?::(\d\d))?(am|pm)?$/.exec(w(i)) ?? []
      const hh = h && Number(h) + (half === 'pm' && Number(h) < 12 ? 12 : 0)
      return h && Number(hh) < 25 ? { t: `${pad(Number(hh) % 24)}${min && min !== '00' ? `:${min}` : ''}`, sure: !!(min || half) } : null
    }
    const a = clock(end), to = a ? is(end + 1, 'to') : 0, b = to ? clock(end + 1 + to) : null
    end += b ? 2 + to : 1
    const said = is(end, 'clock')
    if (a && (said || a.sure || b?.sure)) return { value: b ? `${first.a}T${a.t}..${first.a}T${b.t}` : `${first.a}T${a.t}`, n: end + said - at }
  }
  return { value: span(first.a, first.b), n: first.n, bare: !!year(at) && first.n === 1 && first.a === w(at) }
}

/** A time of this year as one that comes round: for birthdays next week. */
export const everyYear = (v: string) => {
  const ends = v.split('..').map((x) => x.replace(/T.*$/, ''))
  return ends.every((x) => /^\d{4}-\d\d/.test(x)) ? ends.map((x) => `-${x.slice(4)}`).join('..') : v
}
