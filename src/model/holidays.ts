import { known, tr } from '../i18n'
/*
 * Holidays and other days of the calendar, worked out by rules for any year (300 years need no list to
 * download: from 1826 on every rule holds, and nothing ends).
 *
 * A rule says when a day is (a date, or so many days from Easter), since when it has been kept, and
 * where and when it was a day off (`off`). Where it is not, it is still a day one may know ("Reformationstag"
 * before 1949), without a country. For Germany days off are only noted from 1949 on: before that they
 * differed from town to town.
 *
 * Sources: laws of the Länder, de.wikipedia.org (Gesetzliche Feiertage in Deutschland, Reformationstag,
 * Buß- und Bettag), info.gouv.fr, orf.at. GDR: the five-day week of 1967 took five of its holidays.
 */

const named = (words: Record<string, string>) => Object.fromEntries(Object.entries(words).map(([k, w]) => [k, known(w, 'holiday')]))
export const STATES: Record<string, string> = named({
  BW: 'Baden-Württemberg', BY: 'Bayern', BE: 'Berlin', BB: 'Brandenburg', HB: 'Bremen', HH: 'Hamburg', HE: 'Hessen', MV: 'Mecklenburg-Vorpommern',
  NI: 'Niedersachsen', NW: 'Nordrhein-Westfalen', RP: 'Rheinland-Pfalz', SL: 'Saarland', SN: 'Sachsen', ST: 'Sachsen-Anhalt', SH: 'Schleswig-Holstein', TH: 'Thüringen',
})
const ALL = Object.keys(STATES), EAST = ['BB', 'MV', 'SN', 'ST', 'TH'], WEST = ALL.filter((s) => !EAST.includes(s))
/** What is a state or a country; `part`: only some towns of it. */
const PLACES: Record<string, string> = { ...STATES, ...named({ DDR: 'DDR', AT: 'Österreich', FR: 'Frankreich', FRA: 'Elsass und Moselle', AUG: 'Augsburg' }) }

export type HolidayGroup = 'de' | 'at' | 'fr' | 'custom' | 'world'
export const HOLIDAY_GROUPS: { id: HolidayGroup; label: string }[] = [
  { id: 'de', label: tr('holidays.germany') },
  { id: 'at', label: known('Österreich', 'holiday') },
  { id: 'fr', label: known('Frankreich', 'holiday') },
  { id: 'custom', label: tr('holidays.group-customs') },
  { id: 'world', label: tr('holidays.group-world') },
]

type Where = { in: string[]; from?: number; to?: number; /** only in some towns */ part?: boolean }
type Rule = {
  name: string
  /** "12-25", days from Easter Sunday, or worked out for the year */
  on: string | number | ((y: number) => string)
  from?: number
  to?: number
  off?: Where[]
  /** Not a day off by itself: a custom, or a day of the world. */
  kind?: 'custom' | 'world'
}

const pad = (n: number) => String(n).padStart(2, '0')
const DAY = 86_400_000
const isoOf = (ms: number) => new Date(ms).toISOString().slice(0, 10)
/** Easter Sunday (Gregorian, by Gauss, Meeus and Jones). */
export function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  const n = h + l - 7 * m + 114
  return `${y}-${pad(Math.floor(n / 31))}-${pad((n % 31) + 1)}`
}
/** The `n`th of a weekday (0 = Sunday) in a month. */
const nth = (month: number, weekday: number, n: number) => (y: number) => {
  const first = new Date(Date.UTC(y, month - 1, 1)).getUTCDay()
  return `${pad(month)}-${pad(1 + ((weekday - first + 7) % 7) + (n - 1) * 7)}`
}
/** So many days before the fourth Sunday of Advent, the last one before Christmas Day. */
const beforeChristmas = (days: number) => (y: number) => {
  const eve = Date.UTC(y, 11, 24)
  return isoOf(eve - (new Date(eve).getUTCDay() + days) * DAY).slice(5)
}

/** A day off in all of Germany, as long as there is the Federal Republic; in the GDR as said. */
const germany = (gdr?: [number, number] | false): Where[] => [{ in: WEST, from: 1949 }, { in: EAST, from: 1991 }, ...(gdr === false ? [] : [{ in: ['DDR'], from: gdr?.[0] ?? 1949, to: gdr?.[1] ?? 1990 }])]
const austria = (from = 1945): Where => ({ in: ['AT'], from })

const RULES: Rule[] = [
  { name: 'Neujahr', on: '01-01', off: [...germany([1950, 1990]), austria(1946), { in: ['FR'], from: 1810 }] },
  { name: 'Heilige Drei Könige', on: '01-06', off: [{ in: ['BW', 'BY'], from: 1949 }, { in: ['ST'], from: 1992 }, austria(1946)] },
  { name: 'Frauentag', on: '03-08', from: 1921, kind: 'world', off: [{ in: ['BE'], from: 2019 }, { in: ['MV'], from: 2023 }] },
  { name: 'Karfreitag', on: -2, off: [...germany([1950, 1990]), { in: ['FRA'], from: 1893 }] },
  { name: 'Ostersonntag', on: 0, off: [{ in: ['BB'], from: 1991 }] },
  // the last government of the GDR brought it back
  { name: 'Ostermontag', on: 1, off: [...germany([1950, 1967]), { in: ['DDR'], from: 1990, to: 1990 }, austria(1946), { in: ['FR'], from: 1886 }] },
  { name: 'Tag der Arbeit', on: '05-01', from: 1890, off: [...germany([1950, 1990]), austria(1919), { in: ['FR'], from: 1941, to: 1944 }, { in: ['FR'], from: 1946 }] },
  { name: 'Tag der Befreiung', on: '05-08', from: 1946, off: [{ in: ['DDR'], from: 1950, to: 1967 }, { in: ['DDR'], from: 1985, to: 1985 }, { in: ['BE'], from: 2020, to: 2020 }, { in: ['BE'], from: 2025, to: 2025 }, { in: ['FR'], from: 1953, to: 1958 }, { in: ['FR'], from: 1982 }] },
  { name: 'Tag des Sieges', on: '05-09', from: 1975, to: 1975, off: [{ in: ['DDR'] }] },
  { name: 'Christi Himmelfahrt', on: 39, off: [...germany([1950, 1967]), { in: ['DDR'], from: 1990, to: 1990 }, austria(), { in: ['FR'], from: 1802 }] },
  { name: 'Pfingstsonntag', on: 49, off: [{ in: ['BB'], from: 1991 }] },
  { name: 'Pfingstmontag', on: 50, off: [...germany([1950, 1990]), austria(), { in: ['FR'], from: 1886 }] },
  { name: 'Fronleichnam', on: 60, off: [{ in: ['BW', 'BY', 'HE', 'NW', 'RP', 'SL'], from: 1949 }, { in: ['SN', 'TH'], from: 1991, part: true }, austria()] },
  { name: 'Tag der deutschen Einheit', on: '06-17', from: 1954, to: 1990, off: [{ in: WEST }] },
  { name: 'Volksaufstand in der DDR, 75 Jahre', on: '06-17', from: 2028, to: 2028, off: [{ in: ['BE'] }] },
  { name: 'Französischer Nationalfeiertag', on: '07-14', from: 1880, off: [{ in: ['FR'] }] },
  { name: 'Friedensfest', on: '08-08', from: 1950, off: [{ in: ['AUG'] }] },
  { name: 'Mariä Himmelfahrt', on: '08-15', off: [{ in: ['SL'], from: 1957 }, { in: ['BY'], from: 1949, part: true }, austria(), { in: ['FR'], from: 1802 }] },
  { name: 'Weltkindertag', on: '09-20', from: 1954, kind: 'world', off: [{ in: ['TH'], from: 2019 }] },
  { name: 'Tag der Deutschen Einheit', on: '10-03', from: 1990, off: [{ in: ALL }] },
  { name: 'Tag der Republik', on: '10-07', from: 1950, to: 1989, off: [{ in: ['DDR'] }] },
  { name: 'Österreichischer Nationalfeiertag', on: '10-26', from: 1965, off: [austria(1966)] },
  { name: 'Reformationstag', on: '10-31', off: [{ in: ['DDR'], from: 1950, to: 1966 }, { in: EAST, from: 1990 }, { in: WEST, from: 2017, to: 2017 }, { in: ['HB', 'HH', 'NI', 'SH'], from: 2018 }] },
  { name: 'Allerheiligen', on: '11-01', off: [{ in: ['BW', 'BY', 'NW', 'RP', 'SL'], from: 1949 }, austria(), { in: ['FR'], from: 1802 }] },
  { name: 'Waffenstillstand 1918', on: '11-11', from: 1922, off: [{ in: ['FR'] }] },
  // the Wednesday before the last Sunday of the church year
  { name: 'Buß- und Bettag', on: beforeChristmas(32), from: 1893, off: [{ in: WEST.filter((s) => s !== 'BY'), from: 1949, to: 1994 }, { in: ['BY'], from: 1952, to: 1980, part: true }, { in: ['BY'], from: 1981, to: 1994 }, { in: ['DDR'], from: 1950, to: 1966 }, { in: EAST, from: 1990, to: 1994 }, { in: ['SN'], from: 1995 }] },
  { name: 'Mariä Empfängnis', on: '12-08', off: [austria(1955)] },
  { name: '1. Weihnachtstag', on: '12-25', off: [...germany(), austria(), { in: ['FR'], from: 1802 }] },
  { name: '2. Weihnachtstag', on: '12-26', off: [...germany(), austria(), { in: ['FRA'], from: 1892 }] },

  { name: 'Valentinstag', on: '02-14', from: 1950, kind: 'custom' },
  { name: 'Weiberfastnacht', on: -52, kind: 'custom' },
  { name: 'Rosenmontag', on: -48, kind: 'custom' },
  { name: 'Faschingsdienstag', on: -47, kind: 'custom' },
  { name: 'Aschermittwoch', on: -46, kind: 'custom' },
  { name: 'Palmsonntag', on: -7, kind: 'custom' },
  { name: 'Gründonnerstag', on: -3, kind: 'custom' },
  { name: 'Walpurgisnacht', on: '04-30', kind: 'custom' },
  { name: 'Muttertag', on: nth(5, 0, 2), from: 1923, kind: 'custom' },
  { name: 'Halloween', on: '10-31', from: 1991, kind: 'custom' },
  { name: 'Martinstag', on: '11-11', kind: 'custom' },
  { name: 'Totensonntag', on: beforeChristmas(28), kind: 'custom' },
  { name: '1. Advent', on: beforeChristmas(21), kind: 'custom' },
  { name: '2. Advent', on: beforeChristmas(14), kind: 'custom' },
  { name: '3. Advent', on: beforeChristmas(7), kind: 'custom' },
  { name: '4. Advent', on: beforeChristmas(0), kind: 'custom' },
  { name: 'Nikolaus', on: '12-06', kind: 'custom' },
  { name: 'Heiligabend', on: '12-24', kind: 'custom' },
  { name: 'Silvester', on: '12-31', kind: 'custom' },

  { name: 'Holocaust-Gedenktag', on: '01-27', from: 1996, kind: 'world' },
  { name: 'Trans Day of Visibility', on: '03-31', from: 2009, kind: 'world' },
  { name: 'Tag der Erde', on: '04-22', from: 1970, kind: 'world' },
  { name: 'Tag gegen Queerfeindlichkeit (IDAHOBIT)', on: '05-17', from: 2005, kind: 'world' },
  { name: 'Internationaler Kindertag', on: '06-01', from: 1950, kind: 'world' },
  { name: 'Jahrestag von Stonewall (CSD)', on: '06-28', from: 1970, kind: 'world' },
  { name: 'Coming-out-Tag', on: '10-11', from: 1988, kind: 'world' },
  { name: 'Trans Day of Remembrance', on: '11-20', from: 1999, kind: 'world' },
  { name: 'Welt-Aids-Tag', on: '12-01', from: 1988, kind: 'world' },
  { name: 'Tag der Menschenrechte', on: '12-10', from: 1950, kind: 'world' },
]

/** `places`: where it is a day off that year ("BB", "FR"); `part`: in some towns of these. */
export type Holiday = { id: string; date: string; name: string; groups: HolidayGroup[]; places: string[]; part: string[] }

const groupOf = (place: string): HolidayGroup => (place === 'AT' ? 'at' : place === 'FR' || place === 'FRA' ? 'fr' : 'de')
const within = (y: number, r: { from?: number; to?: number }) => y >= (r.from ?? -Infinity) && y <= (r.to ?? Infinity)
const years = new Map<number, Holiday[]>()

/** All of a year, in their order. */
export function holidaysOf(y: number): Holiday[] {
  const before = years.get(y)
  if (before) return before
  const sunday = Date.parse(easter(y))
  const list = RULES.filter((r) => within(y, r)).map((r): Holiday => {
    const date = typeof r.on === 'number' ? isoOf(sunday + r.on * DAY) : `${y}-${typeof r.on === 'string' ? r.on : r.on(y)}`
    const off = (r.off ?? []).filter((w) => within(y, w)), named = (part: boolean) => off.filter((w) => !!w.part === part).flatMap((w) => w.in)
    const places = named(false), part = named(true)
    // days of the church that were no days off yet, or never everywhere: a custom
    const groups = [...new Set([...[...places, ...part].map(groupOf), ...(r.kind ? [r.kind] : [])])]
    return { id: `holiday:${date}:${r.name}`, date, name: known(r.name, 'holiday'), groups: groups.length ? groups : ['custom'], places, part }
  }).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
  years.set(y, list)
  return list
}

/** What of them is shown: groups that are switched off, and the one state that counts for Germany ('' for all). */
export type HolidayChoice = { off: HolidayGroup[]; state: string }
export const DEFAULT_HOLIDAYS: HolidayChoice = { off: [], state: '' }

const ofState = (h: Holiday, state: string) => !state || h.places.includes(state) || h.part.includes(state) || (state !== 'BY' ? false : h.places.includes('AUG')) || (EAST.includes(state) && h.places.includes('DDR'))
export const holidayShown = (h: Holiday, { off, state }: HolidayChoice) => h.groups.some((g) => !off.includes(g) && (g !== 'de' || ofState(h, state)))

/** Those from one day to another ("2026-12-01"), both included. */
export function holidaysBetween(from: string, to: string, choice: HolidayChoice): Holiday[] {
  const out: Holiday[] = []
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) out.push(...holidaysOf(y).filter((h) => h.date >= from && h.date <= to && holidayShown(h, choice)))
  return out
}

/** Where it is a day off: "Deutschland", "Brandenburg, Sachsen und 7 weitere", "Teile von Bayern"; '' when nowhere. */
export function holidayWhere(h: Holiday, full = false): string {
  const states = h.places.filter((p) => STATES[p]), rest = h.places.filter((p) => !STATES[p])
  // before 1991 all of the Federal Republic is the western states
  const all = states.length === ALL.length || (Number(h.date.slice(0, 4)) < 1991 && WEST.every((s) => states.includes(s)))
  const german = !states.length ? [] : all ? [rest.includes('DDR') ? tr('holidays.frg-and-gdr') : Number(h.date.slice(0, 4)) < 1991 ? tr('holidays.frg') : tr('holidays.germany')] : states.map((s) => STATES[s])
  const names = [...german, ...rest.filter((p) => !(all && p === 'DDR')).map((p) => PLACES[p]), ...h.part.map((p) => tr('holidays.parts-of', { x: PLACES[p] }))]
  if (full || names.length <= 3) return names.join(', ')
  return tr('holidays.and-more', { x: names.slice(0, 2).join(', '), n: names.length - 2 })
}
