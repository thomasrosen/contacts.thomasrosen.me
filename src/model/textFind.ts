import type * as Y from 'yjs'
import { MONTHS_EVERYWHERE } from '../i18n/when'
import { plainDate } from './factDates'
import { knownNames } from './factNames'
import { mediaIn, mediaPage } from './facts'
import { whensIn } from './factWhen'
import { frontEnd } from './guide'
import { beginning } from './longText'
import type { Media, TextPart } from './media'
import { takenAt, TAKEN } from './media'
import { getThing, kindOf, liveThings, memoDoc, propsOf, propValue, resolveWho, val } from './ops'
import { daysInMonth } from './period'
import { KIND } from './schema'
import { fold } from './text'
import { saidIn } from './transcript'
import { MARK, mentionsIn, mentionText } from './writtenText'

/*
 * What a longer text names that the address book knows: people, organisations, places, events, things and
 * files, also by their phone number and email address, and dates and times. For everything that is read
 * (pictures, videos, PDFs), said (transcripts) or written. Without AI, on the device and on the server.
 * A sentence of a fact is read more closely (factRead.ts); here a name has to be clear, or it is a guess.
 *
 * In a written text what is found becomes `@{ID|words}` (`linkSource`). What was only read stays as it is:
 * there it is found anew each time, so it is always what the address book says now; only what somebody said
 * about it is kept (`means`, `notOn`).
 */

export type FoundKind = 'thing' | 'date' | 'time' | 'tel' | 'email'
export type Found = {
  from: number
  to: number
  words: string
  kind: FoundKind
  /** whom or what it means, as in facts: things, places, dates, files (`media:…`); none: a number nobody has, or a time of day */
  ids: string[]
  /** only the first of these is likely, or only by a first name */
  guess?: boolean
  /** who else goes by that name */
  maybe?: string[]
  /** date "2026-12-24" or "2026-12", time "15:42", number or address to call or write to */
  value?: string
}
export type FileName = { id: string; title: string }
export type FindOptions = {
  /** the day it was written, said or taken: for "gestern" and dates without a year */
  day?: string
  /** files that can be named by their title; the same list as long as nothing changes */
  files?: FileName[]
  /** who has to do with it: a first name is enough for them */
  near?: string[]
  /** who or what is not meant by anything here */
  not?: string[]
  means?: Record<string, string[]>
}

/** Longer texts are not looked through to the end. */
const MAX_TEXT = 400_000
/** More than this is a list, not a text about somebody. */
const MOST = 1000

// ---------------------------------------------------------------- names

type Entry = { words: string[]; ids: string[]; /** starts with a capital */ capital: boolean; name: string; first?: boolean; loose?: boolean; place?: boolean; vague?: boolean; /** somebody said what it means */ said?: boolean }
const WORD = /[\p{L}\p{N}]+/gu
const wordsOf = (s: string) => fold(s).match(WORD) ?? []
type Names = Map<string, Entry[]>
function put(all: Names, name: string, ids: string[], more: Partial<Entry> = {}) {
  const words = wordsOf(name), [one] = words
  if (!one || words.join('').length < 2) return
  const list = all.get(one) ?? []
  if (!all.has(one)) all.set(one, list)
  list.push({ words, ids, name: name.trim(), capital: /^[^\p{L}\p{N}]*\p{Lu}/u.test(name), ...more })
}
const sorted = (all: Names) => {
  for (const list of all.values()) list.sort((a, b) => b.words.length - a.words.length || Number(!!a.vague) - Number(!!b.vague))
  return all
}

/** The names of the address book by their first word. */
const namesOf = (doc: Y.Doc): Names =>
  memoDoc(doc, 'textNames', { keys: ['givenName', 'familyName', 'additionalName', 'nickname', 'name', 'label', 'title', 'adr', 'geo'] }, () => {
    const all: Names = new Map()
    for (const k of knownNames(doc)) {
      const words = wordsOf(k.name), kind = kindOf(getThing(doc, k.ids[0]))
      // one word alone: a first name can be anybody's, the title of an event anything ("Geburtstag")
      const first = !!k.person && words.length < 2
      put(all, k.name, k.ids, { first, loose: k.loose, place: k.word, vague: first || (words.length < 2 && kind === KIND.event) })
    }
    // as in lists: "Becker, Anna"
    for (const [id, t] of liveThings(doc, KIND.person)) {
      const given = val(t, 'givenName').trim(), family = val(t, 'familyName').trim()
      if (given && family) put(all, `${family} ${given}`, [id])
    }
    return sorted(all)
  })

/** What a file is called when nobody gave it a title. */
const NO_TITLE = /^(?:transkript|transcript|notiz|note|fakt|fact|foto|photo|bild|image|video|audio|aufnahme|recording|scan|dokument|document|text|datei|file|unbenannt|untitled)[\s\d_.()-]*$/i
const titles = new WeakMap<FileName[], Names>()
function titlesOf(files: FileName[]): Names {
  let all = titles.get(files)
  if (!all) {
    const byTitle = new Map<string, FileName[]>()
    for (const f of files) {
      const words = wordsOf(f.title), key = words.join(' ')
      if (key.length < 5 || NO_TITLE.test(f.title.trim())) continue
      byTitle.set(key, [...(byTitle.get(key) ?? []), f])
    }
    all = new Map()
    for (const [key, same] of byTitle) put(all, same[0].title, same.map((f) => mediaPage(f.id)), { vague: !key.includes(' ') && !/\d/.test(key) })
    titles.set(files, sorted(all))
  }
  return all
}

/** What may stand between two words of one name; its line may end there. */
const GAP = /^(?:[ \t\u00a0]*\n?[ \t]*|[ \t]*[-–.'’&,/][ \t]*)$/
const IN = /(?<!\p{L})(?:in|nach|aus|bei|von|über|ab|bis|Stadt)\s$/iu

type Span = { from: number; to: number }
type Token = Span & { key: string }

function findNames(text: string, names: Names[], free: (s: Span) => boolean, not: Set<string>, now: (id: string) => string): Found[] {
  const tokens: Token[] = [...text.matchAll(WORD)].map((m) => ({ from: m.index, to: m.index + m[0].length, key: fold(m[0]) }))
  const out: Found[] = []
  /** the last word of a name: "Annas", "Oliven" */
  const ends = (key: string, want: string, e: Entry) => key === want || (e.loose ? /^(?:en|n|e|s|er)$/.test(key.slice(want.length)) && key.startsWith(want) && want.length > 2 : key === `${want}s`)
  for (let i = 0; i < tokens.length; i++) {
    const at = tokens[i], start = text[at.from], fits: { e: Entry; last: number }[] = []
    // "Annas": looked up without its last letters
    const keys = [at.key, ...[1, 2].map((n) => at.key.slice(0, -n)).filter((k) => k.length > 1)]
    for (const [k, key] of keys.entries())
      for (const all of names)
        for (const e of all.get(key) ?? []) {
          const n = e.words.length
          if (k && n > 1) continue
          if (n > 1 ? !e.words.every((w, j) => { const t = tokens[i + j]; return !!t && (j === n - 1 ? ends(t.key, w, e) : t.key === w) && (!j || GAP.test(text.slice(tokens[i + j - 1].to, t.from))) }) : !ends(at.key, e.words[0], e)) continue
          // "mark" is not Mark
          if (n < 2 && e.capital && start === start.toLowerCase() && /\p{L}/u.test(start)) continue
          // short ones only exactly as they are written: "DRK", not "Drk"
          if (n < 2 && e.words[0].length < 4 && !e.first && !e.said && !text.startsWith(e.name, at.from)) continue
          if (e.place && !IN.test(text.slice(Math.max(0, at.from - 12), at.from))) continue
          fits.push({ e, last: i + n - 1 })
        }
    // the longest; of those as long the one that is sure
    const most = Math.max(...fits.map((f) => f.e.words.length)), best = fits.filter((f) => f.e.words.length === most).sort((a, b) => Number(!!a.e.vague) - Number(!!b.e.vague))[0]
    if (!best) continue
    const { e, last } = best, span = { from: at.from, to: tokens[last].to }
    if (!free(span)) continue
    // "Anna Müller" is not the Anna who is known
    if (e.first && /^ \p{Lu}\p{Ll}/u.test(text.slice(span.to, span.to + 3))) continue
    const ids = [...new Set(e.ids.map(now))].filter((id) => id && !not.has(id))
    if (!ids.length) continue
    out.push({ ...span, words: text.slice(span.from, span.to), kind: 'thing', ids: [ids[0]], ...(e.vague || ids.length > 1 ? { guess: true } : {}), ...(ids.length > 1 ? { maybe: ids } : {}) })
    i = last
  }
  return out
}

// ---------------------------------------------------------------- numbers and addresses

const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)*\.\p{L}{2,}/gu
const PAGE = /(?:https?:\/\/|www\.)[^\s<>()]+/gi
const PHONE = /(?<!\d[ .,/-]?)(?<![\p{L}\d+])(?:\+|00|\(?0)[\d ()/\u00a0–-]{5,22}\d(?![ ]?\d)/gu
const digits = (s: string) => s.replace(/\(0\)/g, '').replace(/\D/g, '').replace(/^0+/, '')
/** Written with the country or without it. */
const sameNumber = (a: string, b: string) => a === b || (Math.min(a.length, b.length) >= 7 && Math.abs(a.length - b.length) <= 3 && (a.endsWith(b) || b.endsWith(a)))

/** Who has a number (by its last digits) or an email address. */
const reached = (doc: Y.Doc) =>
  memoDoc(doc, 'textReached', { keys: ['tel', 'email'] }, () => {
    const tel = new Map<string, { number: string; id: string }[]>(), email = new Map<string, string[]>()
    for (const kind of [KIND.person, KIND.org])
      for (const [id, t] of liveThings(doc, kind)) {
        for (const [, p] of propsOf(t, 'tel')) {
          const number = digits(propValue(p)), key = number.slice(-6)
          if (number.length > 5) tel.set(key, [...(tel.get(key) ?? []), { number, id }])
        }
        for (const [, p] of propsOf(t, 'email')) {
          const key = propValue(p).trim().toLowerCase()
          if (key) email.set(key, [...(email.get(key) ?? []), id])
        }
      }
    return { tel, email }
  })
/** Whoever is reached there; several who share it are a guess. */
function whose(ids: string[], not: Set<string>): Pick<Found, 'ids' | 'guess' | 'maybe'> {
  const all = [...new Set(ids)].filter((id) => !not.has(id))
  return all.length > 1 ? { ids: [all[0]], guess: true, maybe: all } : { ids: all }
}

// ---------------------------------------------------------------- dates and times

const two = (n: number | string) => String(n).padStart(2, '0')
const MONTHS = new Map<string, number>([
  ...MONTHS_EVERYWHERE.flatMap((names) => names.map((name, i): [string, number] => [fold(name), i + 1])),
  ...['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].map((n, i): [string, number] => [n, i + 1]),
  ...([['mrz', 3], ['sept', 9], ['okt', 10], ['dez', 12]] as [string, number][]),
])
const M = [...new Set([...MONTHS.keys(), ...MONTHS_EVERYWHERE.flat().map((n) => n.toLowerCase())])].sort((a, b) => b.length - a.length).map((n) => n.replace(/^marz$/, 'm(?:ä|a|ae)rz')).join('|'), YEAR = '((?:19|20)\\d\\d)'
const monthOf = (s: string) => MONTHS.get(fold(s).replace('maerz', 'marz')) ?? 0
const rule = (src: string) => new RegExp(`(?<![\\p{L}\\d.,/:-])(?:${src})(?![\\p{L}\\d]|[-/:]\\d)`, 'giu')
const DATES: [RegExp, (g: string[]) => [y: string, m: number, d: number]][] = [
  [rule(`${YEAR}-(\\d\\d)-(\\d\\d)`), ([y, m, d]) => [y, Number(m), Number(d)]],
  [rule(`(\\d{1,2})\\. ?(\\d{1,2})\\. ?${YEAR}`), ([d, m, y]) => [y, Number(m), Number(d)]],
  [rule('(\\d{1,2})\\.(\\d{1,2})\\.(\\d\\d)'), ([d, m, y]) => [(Number(y) > (new Date().getFullYear() % 100) + 10 ? '19' : '20') + y, Number(m), Number(d)]],
  // 24/12/2026; the month first where it can't be anything else
  [rule(`(\\d{1,2})/(\\d{1,2})/${YEAR}`), ([a, b, y]) => (Number(b) > 12 ? [y, Number(a), Number(b)] : [y, Number(b), Number(a)])],
  [rule(`(\\d{1,2})(?:\\.|st|nd|rd|th|er|º|°)? ?(?:of |de )?(${M})\\.?,? (?:del? )?${YEAR}`), ([d, m, y]) => [y, monthOf(m), Number(d)]],
  [rule(`(${M})\\.? (\\d{1,2})(?:st|nd|rd|th)?,? ${YEAR}`), ([m, d, y]) => [y, monthOf(m), Number(d)]],
  [rule(`(${M})\\.? (?:del? )?${YEAR}`), ([m, y]) => [y, monthOf(m), 0]],
]
const DAY_BEFORE = /(?:(?<!\p{L})(?:am|vom|bis|ab|seit|den|dem|zum)|\p{L}*tag,?|(?<!\p{L})(?:Mo|Di|Mi|Do|Fr|Sa|So)[.,]*)\s*$/iu
/** The year in which a day without one is nearest to another. */
function yearOf(md: string, day: string) {
  const at = Date.parse(day), y = Number(day.slice(0, 4))
  return [y - 1, y, y + 1].map((n) => ({ s: `${n}-${md}`, off: Math.abs(Date.parse(`${n}-${md}`) - at) })).sort((a, b) => a.off - b.off)[0].s
}

type Dated = Span & { start: string; end: string }
function findDates(text: string, day: string, free: (s: Span) => boolean): Dated[] {
  const out: Dated[] = [], open = (s: Span) => free(s) && !out.some((x) => s.from < x.to && s.to > x.from)
  for (const [is, read] of DATES)
    for (const m of text.matchAll(is)) {
      const span = { from: m.index, to: m.index + m[0].length }, [y, mm, d] = read(m.slice(1))
      if (mm < 1 || mm > 12 || d > daysInMonth(mm, Number(y)) || (d < 1 && /\d\D+\d/.test(m[0])) || !open(span)) continue
      const at = d ? `${y}-${two(mm)}-${two(d)}` : `${y}-${two(mm)}`
      out.push({ ...span, start: at, end: at })
    }
  // everything else as facts say it: "3. bis 5. Mai", "gestern", "nächsten Sommer"
  const today = day ? new Date(`${day}T12:00:00`) : new Date()
  let from = 0
  for (const line of text.split(/(?<=[!?\n]|(?<!\d)\.(?=\s))/)) {
    if (line.length < 2000 && /\d|\p{L}{4}/u.test(line))
      for (const w of whensIn(line, today)) {
        const span = { from: from + w.from, to: from + w.to }, words = text.slice(span.from, span.to)
        let start = w.start ?? w.end!, end = w.end ?? w.start!
        // a year alone says little, and "3.5." may be a chapter
        if (/^\d{4}$/.test(words.trim()) || /^\d{4}$/.test(start) || (/^[\d. ]+$/.test(words) && !DAY_BEFORE.test(text.slice(Math.max(0, span.from - 16), span.from)))) continue
        const own = /(?:19|20)\d\d/.test(words)
        // counted from a day nobody knows
        if (!own && !day) continue
        if (start.startsWith('--')) [start, end] = [start, end].map((s) => (s.startsWith('--') ? yearOf(s.slice(2), day) : s))
        if (open(span)) out.push({ ...span, start, end })
      }
    from += line.length
  }
  return out
}

const CLOCKS: [RegExp, (g: string[]) => [h: number, m: number]][] = [
  [/(?<![\d:.,])(\d{1,2}):([0-5]\d)(?::[0-5]\d)?(?: ?(am|pm|a\.m\.|p\.m\.)| ?(?:Uhr|h)(?!\p{L}))?(?![\d:]|[.,]\d| ?(?:Std|Stunde|Min|hour|hrs?(?!\p{L})))/giu, ([h, m, half]) => [hour(h, half), Number(m)]],
  [/(?<![\d:.,])(\d{1,2})\.([0-5]\d) ?Uhr(?!\p{L})/giu, ([h, m]) => [Number(h), Number(m)]],
  [/(?<![\d:.,])(\d{1,2}) ?Uhr(?: ([0-5]\d)(?!\d))?(?!\p{L})/giu, ([h, m]) => [Number(h), Number(m ?? 0)]],
  [/(?<![\d:.,])(\d{1,2}) ?(am|pm|a\.m\.|p\.m\.)(?!\p{L})/giu, ([h, half]) => [hour(h, half), 0]],
]
const hour = (h: string, half?: string) => (half ? (Number(h) % 12) + (/^p/i.test(half) ? 12 : 0) : Number(h))

// ---------------------------------------------------------------- all together

/** Everything a text names, in its order. Words that are linked already are left out. */
export function findIn(doc: Y.Doc, whole: string, { day = '', files, near = [], not = [], means = {} }: FindOptions = {}): Found[] {
  const text = whole.slice(0, MAX_TEXT), taken: Span[] = [], out: Found[] = []
  // most of them stand in their order: looked at from the end
  const free = (s: Span) => !taken.some((x) => s.from < x.to && s.to > x.from)
  const add = (f: Found) => {
    taken.push(f)
    const said = means[fold(f.words)]
    // somebody said what it is, or that it is nothing
    if (said) return said.length ? void out.push({ ...f, ids: said, guess: undefined, maybe: undefined }) : undefined
    out.push(f)
  }
  const now = (id: string) => (getThing(doc, id) ? resolveWho(doc, id) : id), off = new Set(not.map(now))
  // what a text says about itself at its top is no text
  if (frontEnd(text)) taken.push({ from: 0, to: frontEnd(text) })
  for (const m of mentionsIn(text)) taken.push(m)
  // the second something was said at is no time of day; who said it can be linked, except where it is written as until 1.18.0
  for (const s of saidIn(text)) if (s.at) taken.push({ from: s.from, to: s.old ? s.words : s.at[1] })
  for (const is of [MARK, /\]\([^)\n]*\)/g]) for (const m of text.matchAll(is)) taken.push({ from: m.index, to: m.index + m[0].length })
  const spans = (is: RegExp) => [...text.matchAll(is)].map((m) => ({ m, from: m.index, to: m.index + m[0].length, words: m[0] })).filter(free)

  const known = reached(doc)
  for (const { from, to, words } of spans(EMAIL)) add({ from, to, words, kind: 'email', value: words, ...whose(known.email.get(words.toLowerCase()) ?? [], off) })
  for (const { from, to } of spans(PAGE)) taken.push({ from, to })
  // "Protokoll 2026-10-04" is that file, not the day
  if (files) for (const f of findNames(text, [titlesOf(files)], free, off, now)) if (!f.guess && /\d/.test(f.words)) add(f)
  for (const { from, to, start, end } of findDates(text, day.slice(0, 10), free)) add({ from, to, words: text.slice(from, to), kind: 'date', value: start, ids: [plainDate(start, end)] })
  for (const [is, read] of CLOCKS)
    for (const { m, from, to, words } of spans(is)) {
      const [h, min] = read(m.slice(1))
      if (h < 24) add({ from, to, words, kind: 'time', value: `${two(h)}:${two(min)}`, ids: [] })
    }
  for (const { from, to, words } of spans(PHONE)) {
    const number = digits(words)
    if (number.length < 6 || number.length > 15) continue
    add({ from, to, words, kind: 'tel', value: words.replace(/\(0\)/, '').replace(/(?!^\+)\D/g, ''), ...whose((known.tel.get(number.slice(-6)) ?? []).filter((x) => sameNumber(x.number, number)).map((x) => x.id), off) })
  }
  // words somebody said something about go before all names
  const said: Names = new Map()
  for (const [words, ids] of Object.entries(means)) put(said, words, ids.length ? ids : ['-'], { said: true })
  const names = findNames(text, [sorted(said), namesOf(doc), ...(files ? [titlesOf(files)] : [])], free, off, now)
  // a first name is clear where the whole name stands too, or where they have to do with it
  const here = new Set([...near.map(now), ...names.flatMap((f) => (f.guess ? [] : f.ids)), ...out.flatMap((f) => (f.guess ? [] : f.ids))])
  for (const f of names) {
    const fits = f.guess ? (f.maybe ?? f.ids).filter((id) => here.has(id)) : []
    add(fits.length === 1 ? { ...f, ids: fits, guess: undefined, maybe: undefined } : f)
  }
  return out.filter((f) => f.ids[0] !== '-').sort((a, b) => a.from - b.from).slice(0, MOST)
}

/** What can be linked without asking: it is clear, and there is something to open. */
export const isSure = (f: Found) => !f.guess && f.ids.length > 0

/** A written text in which what was found is a mention. The words stay exactly as they are. */
export function linkSource(source: string, found: Found[]): string {
  let out = '', at = 0
  for (const f of [...found].sort((a, b) => a.from - b.from)) {
    if (!f.ids.length || f.from < at || source.slice(f.from, f.to) !== f.words) continue
    out += source.slice(at, f.from) + mentionText(f.ids.map((id) => mediaIn(id) || id), f.words)
    at = f.to
  }
  return out + source.slice(at)
}

// ---------------------------------------------------------------- in a file of the library

export const textOf = (parts: Pick<TextPart, 'text'>[]) => beginning(parts, MAX_TEXT)
/** What a file names. `files`: all that can be named (itself does not count). */
export function foundIn(doc: Y.Doc, m: Media, parts: Pick<TextPart, 'text'>[], files?: FileName[]): Found[] {
  const text = textOf(parts), names = namesOf(doc)
  // who speaks in a transcript has to do with it
  const speak = saidIn(text).flatMap(({ id, name }) => {
    const words = wordsOf(name ?? '')
    return id ?? (names.get(words[0] ?? '') ?? []).flatMap((e) => (!e.vague && e.ids.length === 1 && e.words.join(' ') === words.join(' ') ? e.ids : []))
  })
  const near = [...m.links.map((l) => l.thing), ...(m.props.madeBy ?? []), ...speak].filter(Boolean)
  return findIn(doc, text, { day: takenAt(m), files, near, not: [...(m.props.notOn ?? []), mediaPage(m.id)], means: m.props.means })
}
/** Titles of files, to name them by. */
export const fileNames = (all: Media[]): FileName[] =>
  all.flatMap((m) => {
    const title = m.props.title || (/^(image|video)\//.test(m.mime) ? '' : m.name.replace(/\.[a-z0-9]{1,5}$/i, ''))
    return title && !m.deletedAt && !m.purged && !m.props.fact && !m.props.comment && !m.props.noteOf ? [{ id: m.id, title }] : []
  })
/** By which words somebody or something can stand in a text, for looking where. */
export function wordsFor(doc: Y.Doc, id: string, title = ''): string[] {
  const t = getThing(doc, id), names = title ? [title] : knownNames(doc).filter((k) => k.ids.includes(id)).map((k) => k.name)
  return [...new Set([...names, ...propsOf(t, 'email').map(([, p]) => propValue(p)), ...propsOf(t, 'tel').flatMap(([, p]) => propValue(p).match(/\d{3,}/g)?.at(-1) ?? [])].map((s) => s.trim()).filter((s) => s.length > 1))]
}

/** What a picture says about when it is from, where that is not what is noted: "2026-12-24T15:42". */
export function whenOn(m: Media, found: Found[]): string | undefined {
  const all = (kind: FoundKind) => [...new Set(found.flatMap((f) => (f.kind === kind && f.value && (kind === 'time' || f.value.length === 10) ? [f.value] : [])))]
  const dates = all('date'), times = all('time'), taken = takenAt(m), day = taken.slice(0, 10), clock = taken.slice(11, 16)
  // several say nothing about the picture itself
  if (dates.length > 1 || times.length > 1 || (!dates.length && !times.length)) return undefined
  const [date = day] = dates, [time = ''] = times, minutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  // a poster names a day that is still to come, a photographed letter one long ago: the camera knows better
  if (date.length < 10 || Date.parse(date) > (day.length === 10 ? Date.parse(day) : m.createdAt) + 86_400_000 || (m.props.camera && day.length === 10 && date !== day)) return undefined
  const off = time && clock ? Math.abs(minutes(time) - minutes(clock)) : time ? Infinity : 0
  if (date === day && Math.min(off, 1440 - off) < 3) return undefined
  const value = time ? `${date}T${time}` : date
  return m.props.means?.[value] ? undefined : value
}
/** The dates of a file with that one as the time it was taken. */
export function takenThen(m: Media, value: string, id: () => string) {
  const dates = m.props.dates ?? [], old = dates.find((d) => d.label === TAKEN) ?? dates[0]
  return old ? dates.map((d) => (d === old ? { ...d, value, approx: undefined } : d)) : [{ id: id(), label: TAKEN, value }]
}
