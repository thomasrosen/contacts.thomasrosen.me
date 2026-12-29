import { tr } from '../i18n'
import { daysInMonth, formatPartialDate, parseDateParts } from './period'
import { fold } from './text'

/*
 * When a sentence is about, read without AI: "3. Mai 2024", "Anfang 2027", "nächsten Sommer", "in drei Wochen",
 * "von 2019 bis 2021". What is only roughly said becomes the time it can mean ("Anfang 2027": January to
 * March). Words that count from today ("morgen") count from the day the sentence was written.
 */

/** Dates as stored everywhere ("2027", "2027-03", "2027-03-01", "--05-03"); only one of them: since or until then. */
export type When = { start?: string; end?: string; /** the words that say it */ from: number; to: number }
type Period = { start?: string; end?: string }

const MONTHS = ['januar', 'februar', 'marz', 'april', 'mai', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'dezember']
const DAYS = ['sonntag', 'montag', 'dienstag', 'mittwoch', 'donnerstag', 'freitag', 'samstag']
const NUMBERS = ['null', 'ein', 'zwei', 'drei', 'vier', 'funf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwolf']
const SEASONS: Record<string, number> = { fruhjahr: 3, fruhling: 3, sommer: 6, herbst: 9, winter: 12 }

const M = MONTHS.join('|'), N = `\\d{1,3}|ein(?:em|er|e)?|${NUMBERS.slice(2).join('|')}`
const PART = '(anfang|mitte|ende)', THIS = '(diese|nachste|kommende|letzte|vergangene)[mnrs]?'
const YEAR = '((?:19|20)\\d\\d)(?! ?(?:euro|€|km|kilometer|meter|m|kg|gramm|stuck|mal|leute|menschen|personen)(?![a-z]))'
const re = (src: string) => new RegExp(`(?<![a-z\\d.])(?:${src})(?![a-z\\d])`, 'g')

/** What is meant lies ahead, so "im Januar" is the next one. */
const AHEAD = /(?<!\p{L})(?:will|wollen|möcht\p{L}*|würde\p{L}*|wird|werden|wirst|plan\p{L}*|kommt|kommen|\p{L}*kommt|wünsch\p{L}*|soll\p{L}*|brauch\p{L}*|freu\p{L}*|sucht?|vor(?=\s*(?:[,.]|$)))(?!\p{L})/iu
const BEHIND = /(?<!\p{L})(?:war|waren|hatte\p{L}*|wurde\p{L}*|ging\p{L}*|kam\p{L}*)(?!\p{L})/iu

const pad = (n: number) => String(n).padStart(2, '0')
const month = (y: number, m: number) => {
  const d = new Date(y, m - 1, 1)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`
}
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const same = (s: string): Period => ({ start: s, end: s })
const count = (s: string) => (/\d/.test(s) ? Number(s) : NUMBERS.indexOf(s.replace(/^ein.*/, 'ein')))

/** The beginning, the middle or the end of a year or a month. */
function partOf(part: string, whole: string): Period {
  const i = ['anfang', 'mitte', 'ende'].indexOf(part)
  if (whole.length === 4) return { start: `${whole}-${['01', '05', '10'][i]}`, end: `${whole}-${['03', '08', '12'][i]}` }
  const [y, m] = whole.split('-').map(Number)
  return { start: `${whole}-${['01', '11', '21'][i]}`, end: `${whole}-${[10, 20, daysInMonth(m, y)][i]}` }
}
const season = (name: string, y: number): Period => ({ start: month(y, SEASONS[name]), end: month(y, SEASONS[name] + 2) })
/** -1, 0 or 1: "letztes", "dieses", "nächstes" */
const step = (word: string) => (word === 'diese' ? 0 : word === 'letzte' || word === 'vergangene' ? -1 : 1)

type Now = { y: number; m: number; d: number; ahead: boolean }
const at = ({ y, m, d }: Now, days: number) => new Date(y, m - 1, d + days)
/** Monday to Sunday of that week. */
function week(now: Now, days: number): Period {
  const back = (at(now, days).getDay() + 6) % 7
  return { start: day(at(now, days - back)), end: day(at(now, days - back + 6)) }
}
const nextMonth = (now: Now, name: string) => {
  const m = MONTHS.indexOf(name) + 1
  return month(now.y + (m < now.m ? 1 : 0), m)
}
/** "3.5.2024", "3. Mai"; without a year only the day is sure (a birthday), unless it is still to come. */
function date(now: Now, d: string, m: string, y?: string): Period | undefined {
  const mm = /\d/.test(m) ? Number(m) : MONTHS.indexOf(m) + 1, dd = Number(d)
  if (mm < 1 || mm > 12 || dd < 1 || dd > daysInMonth(mm, y ? Number(y) : undefined)) return undefined
  if (y) return same(`${y}-${pad(mm)}-${pad(dd)}`)
  return same(now.ahead ? `${now.y + (mm < now.m || (mm === now.m && dd < now.d) ? 1 : 0)}-${pad(mm)}-${pad(dd)}` : `--${pad(mm)}-${pad(dd)}`)
}

const RULES: [RegExp, (now: Now, g: string[]) => Period | undefined][] = [
  // 3. bis 5. Mai 2027
  [re(`(\\d{1,2})\\. ?(?:bis(?: zum)?|-|–) ?(\\d{1,2})\\. ?(${M})(?: ${YEAR})?`), (now, [a, b, m, y]) => {
    const start = date(now, a, m, y)?.start, end = date(now, b, m, y)?.end
    return start && end ? { start, end } : undefined
  }],
  [re(`(\\d{1,2})\\. ?(?:(\\d{1,2})\\.|(${M})) ?${YEAR}`), (now, [d, m, name, y]) => date(now, d, m ?? name, y)],
  [re(`(\\d{1,2})\\. ?(?:(\\d{1,2})\\.|(${M}))`), (now, [d, m, name]) => date(now, d, m ?? name)],
  [re(`(?:(${Object.keys(SEASONS).join('|')}) (\\d{4}))(?:/\\d{2,4})?`), (_, [s, y]) => season(s, Number(y))],
  [re(`(?:q([1-4])|([1-4])\\. quartal) ${YEAR}`), (_, [a, b, y]) => ({ start: month(Number(y), Number(a ?? b) * 3 - 2), end: month(Number(y), Number(a ?? b) * 3) })],
  [re(`(?:${PART} (?:des (?:jahres )?|von |vom )?)?(?:(${M}) )?${YEAR}`), (_, [part, m, y]) => {
    const whole = m ? `${y}-${pad(MONTHS.indexOf(m) + 1)}` : y
    return part ? partOf(part, whole) : same(whole)
  }],
  [re(`${PART} (${M})`), (now, [part, m]) => (now.ahead ? partOf(part, nextMonth(now, m)) : undefined)],
  [re(`(?<=im )(${M})`), (now, [m]) => (now.ahead ? same(nextMonth(now, m)) : undefined)],
  [re(`(?:${THIS} |(?<=im ))(${Object.keys(SEASONS).join('|')})`), (now, [which, s]) => {
    if (!which && !now.ahead) return undefined
    const over = SEASONS[s] + 2 < now.m
    // "nächsten Sommer" in autumn is the one that comes, "letzten Sommer" too the one before now
    const by = !which || step(which) > 0 ? (over || (step(which ?? 'diese') > 0 && SEASONS[s] <= now.m) ? 1 : 0) : step(which) < 0 ? (over ? 0 : -1) : 0
    return season(s, now.y + by)
  }],
  [re(`${PART} (?:des )?${THIS} (jahre?s|monats)`), (now, [part, which, unit]) => partOf(part, unit === 'monats' ? month(now.y, now.m + step(which)) : String(now.y + step(which)))],
  [re(`${THIS} (jahr|monat|woche|wochenende|${DAYS.join('|')}|${M})`), (now, [which, unit]) => {
    const n = step(which), weekday = DAYS.indexOf(unit), m = MONTHS.indexOf(unit) + 1
    if (unit === 'jahr') return same(String(now.y + n))
    if (unit === 'monat') return same(month(now.y, now.m + n))
    if (unit === 'woche') return week(now, 7 * n)
    if (m) return same(month(now.y + (n > 0 && m <= now.m ? 1 : n < 0 && m >= now.m ? -1 : 0), m))
    const today = at(now, 0).getDay()
    if (weekday >= 0) return same(day(at(now, n < 0 ? -((today - weekday + 7) % 7 || 7) : (weekday - today + 7) % 7 || (n ? 7 : 0))))
    const saturday = today === 0 ? -1 : 6 - today, by = n > 0 && saturday > 0 && today !== 5 ? 0 : 7 * n
    return { start: day(at(now, saturday + by)), end: day(at(now, saturday + by + 1)) }
  }],
  [re(`am (wochenende|${DAYS.join('|')})`), (now, [unit]) => {
    if (!now.ahead) return undefined
    const today = at(now, 0).getDay(), weekday = DAYS.indexOf(unit)
    if (weekday >= 0) return same(day(at(now, (weekday - today + 7) % 7 || 7)))
    const saturday = today === 0 ? -1 : 6 - today
    return { start: day(at(now, saturday)), end: day(at(now, saturday + 1)) }
  }],
  [re(`(in|vor|seit) (${N}) (tag|woche|monat|jahr)(?:en|n|e)?`), (now, [how, words, unit]) => {
    const n = count(words) * (how === 'in' ? 1 : -1)
    // "in zwei Wochen geschafft"
    if (how === 'in' && !now.ahead) return undefined
    const p = unit === 'jahr' ? same(String(now.y + n)) : unit === 'monat' ? same(month(now.y, now.m + n)) : unit === 'tag' ? same(day(at(now, n))) : week(now, 7 * n)
    return how === 'seit' ? { start: unit === 'jahr' ? p.start : p.start!.slice(0, 7) } : p
  }],
  [re(`(weihnachten|silvester)(?: (\\d{4}))?`), (now, [what, y]) => {
    if (!y && !now.ahead) return undefined
    return what === 'silvester' ? same(`${y ?? now.y}-12-31`) : { start: `${y ?? now.y}-12-24`, end: `${y ?? now.y}-12-26` }
  }],
  [re('(vorgestern|gestern|heute|ubermorgen|morgen)'), (now, [word]) => same(day(at(now, ['vorgestern', 'gestern', 'heute', 'morgen', 'ubermorgen'].indexOf(word) - 2)))],
]

/** Every time a sentence names, in its order, each on its own. */
function timesOf(text: string, today: Date) {
  // the same letters without accents, and where each stood
  let s = ''
  const pos: number[] = []
  for (let i = 0; i < text.length; i++) for (const c of fold(text[i])) {
    s += c === '\n' ? ' ' : c
    pos.push(i)
  }
  pos.push(text.length)
  const now: Now = { y: today.getFullYear(), m: today.getMonth() + 1, d: today.getDate(), ahead: AHEAD.test(text) && !BEHIND.test(text) }
  const found: (Period & { a: number; b: number })[] = []
  for (const [rule, read] of RULES)
    for (const m of s.matchAll(rule)) {
      const a = m.index, b = a + m[0].length
      // "am Morgen" is no tomorrow
      if (m[0] === 'morgen' && text[pos[a]] !== 'm') continue
      const p = found.some((f) => a < f.b && b > f.a) ? undefined : read(now, m.slice(1))
      if (p) found.push({ ...p, a, b })
    }
  return { s, pos, found: found.sort((x, y) => x.a - y.a) }
}
/** The same with where the words stand (textFind.ts). */
export const whensIn = (text: string, today: Date): When[] => {
  const { pos, found } = timesOf(text, today)
  return found.map(({ start, end, a, b }) => ({ start, end, from: pos[a], to: pos[b] }))
}
/** The first time a sentence names. */
export function readWhen(text: string, today: Date): When | undefined {
  const { s, pos, found } = timesOf(text, today), [one, two] = found
  if (!one) return undefined
  const till = two && /^ ?(?:bis|-|–|und) ?(?:zum |ende )?$/.test(s.slice(one.b, two.a))
  if (till) return { start: one.start, end: two.end, from: pos[one.a], to: pos[two.b] }
  const before = /(?:^| )((seit|ab|bis)(?: zum| de[mr])? )$/.exec(s.slice(0, one.a)), from = pos[before ? one.a - before[1].length : one.a], to = pos[one.b]
  if (before) return before[2] === 'bis' ? { end: one.end, from, to } : { start: one.start, from, to }
  return { ...(one.start ? { start: one.start } : {}), ...(one.end ? { end: one.end } : {}), from, to }
}

const text = (s: string) => formatPartialDate(parseDateParts(s))
/** "Jan. – März 2027", "seit 2021" */
export function whenText({ start, end }: Period): string {
  if (!start || !end) return start ? tr('dates.since', { x: text(start) }) : end ? tr('dates.until', { x: text(end) }) : ''
  if (start === end) return text(start)
  const a = parseDateParts(start), b = parseDateParts(end), year = !!a.y && a.y === b.y && !!a.m && !!b.m
  return `${formatPartialDate({ d: a.d, ...(year && a.m === b.m ? {} : { m: a.m }), ...(year ? {} : { y: a.y }) }).replace(/\.\?\.$/, '.')} – ${text(end)}`
}
