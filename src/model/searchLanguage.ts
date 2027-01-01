/*
 * The formal version of what somebody searches for, in one line: what the rules (searchRules.ts) and
 * the AI turn a sentence into, and the only thing that is carried out (searchRun.ts).
 *
 *   kind:photo with:"Anna" date:2023..      a space: and
 *   (kind:photo in:"Berlin") | kind:event   |: or
 *   kind:org -in:"Berlin"                   -: not
 *   lives:"Berlin"|"Hamburg"                several values: either
 *   museum "alte Schule"                    words, and the exact words
 *   area:"Familie"                          what has something in this area (src/model/areas), by name or id
 */

/** What can stand before the colon. */
export const SEARCH_KEYS = [
  'kind', 'is', 'format',
  'with', 'made', 'about', 'only', 'family', 'links', 'rel',
  'name', 'first', 'last',
  'in', 'lives', 'near',
  'date', 'born', 'died', 'added', 'changed',
  'age', 'size', 'length',
  'label', 'color', 'sort',
  'area',
] as const
export type SearchKey = (typeof SEARCH_KEYS)[number]
export const SEARCH_KINDS = ['person', 'org', 'place', 'event', 'task', 'fact', 'topic', 'photo', 'video', 'audio', 'pdf', 'table', 'text', 'note', 'document', 'birthday', 'anniversary', 'death', 'holiday'] as const
export type SearchKind = (typeof SEARCH_KINDS)[number]
export const SEARCH_SORTS = ['name', 'last', 'changed', 'added', 'relevant', 'newest', 'oldest'] as const

export type Query = { and: Query[] } | { or: Query[] } | { not: Query } | { word: string; exact?: boolean } | { key: SearchKey; values: string[] }
export type Leaf = Extract<Query, { key: SearchKey }>
export type Word = Extract<Query, { word: string }>

export const isLeaf = (q: Query): q is Leaf => 'key' in q
export const isWord = (q: Query): q is Word => 'word' in q
/** Several as one; one alone stays as it is. */
export const all = (qs: Query[]): Query => (qs.length === 1 ? qs[0] : { and: qs.flatMap((q) => ('and' in q ? q.and : [q])) })
export const any = (qs: Query[]): Query => (qs.length === 1 ? qs[0] : { or: qs.flatMap((q) => ('or' in q ? q.or : [q])) })
/** What has to be true at the same time, one by one. */
export const partsOf = (q: Query): Query[] => ('and' in q ? q.and : [q])

// ---------------------------------------------------------------- written down

const quoted = (s: string) => `"${s.replace(/["\\]/g, '\\$&')}"`
/** Values that are read as they are; all others are names, in quotes. */
const PLAIN: SearchKey[] = ['kind', 'is', 'format', 'name', 'first', 'last', 'date', 'born', 'died', 'added', 'changed', 'age', 'size', 'length', 'color', 'sort']
/** "Berlin<10km": a name and how far from it. */
export const nearOf = (v: string) => {
  const [, place = v, sign = '<', n = '10', unit = 'km'] = /^(.*?)([<>])(\d+(?:\.\d+)?)(km|m)$/.exec(v) ?? []
  return { place, sign: sign as '<' | '>', metres: Number(n) * (unit === 'km' ? 1000 : 1) }
}

export function printQuery(q: Query, inside = false): string {
  if ('and' in q) {
    const s = q.and.map((x) => printQuery(x, 'or' in x)).join(' ')
    return inside && q.and.length > 1 ? `(${s})` : s
  }
  if ('or' in q) {
    const s = q.or.map((x) => printQuery(x, true)).join(' | ')
    return inside ? `(${s})` : s
  }
  if ('not' in q) return `-${printQuery(q.not, true)}`
  if ('word' in q) return q.exact || /[\s"()|]|^-|^[a-z]+:/i.test(q.word) ? quoted(q.word) : q.word
  return `${q.key}:${q.values
    .map((v) => {
      if (q.key === 'near') {
        const [, place, rest] = /^(.*?)([<>][^<>]*)$/.exec(v) ?? [v, v, '']
        return (place === 'me' ? 'me' : quoted(place)) + rest
      }
      return PLAIN.includes(q.key) && !/[\s"()|]/.test(v) ? v : quoted(v)
    })
    .join('|')}`
}

// ---------------------------------------------------------------- read

type Piece = { t: '(' | ')' | '|' | '-' } | { t: 'q'; q: Query }

const FORMAL = new RegExp(`(?:${SEARCH_KEYS.join('|')}):`, 'y')
/** Reads the value of a key from `i`: `"Anna"`, `"Berlin"<10km`, `2023..`, several with |. */
function valuesAt(s: string, i: number): { values: string[]; end: number } | null {
  const values: string[] = []
  for (;;) {
    let v = ''
    const quote = s[i] === '"' ? /"((?:\\.|[^"\\])*)"/y : null
    if (quote) {
      quote.lastIndex = i
      const m = quote.exec(s)
      if (!m) return null
      v = m[1].replace(/\\(.)/g, '$1')
      i = quote.lastIndex
    }
    const rest = /[^\s|()"]+/y
    rest.lastIndex = i
    const m = rest.exec(s)
    if (m) {
      v += m[0]
      i = rest.lastIndex
    }
    if (!v.trim()) return values.length ? { values, end: i } : null
    values.push(v)
    if (s[i] !== '|' || /[\s|]/.test(s[i + 1] ?? ' ')) return { values, end: i }
    // "in:a|kind:b" is an or of two
    FORMAL.lastIndex = i + 1
    if (FORMAL.test(s)) return { values, end: i }
    i++
  }
}
/** One `key:value` from `i` of a text, if there is one. */
export function formalAt(s: string, i: number): { q: Query; end: number } | null {
  FORMAL.lastIndex = i
  const m = FORMAL.exec(s)
  if (!m) return null
  const found = valuesAt(s, FORMAL.lastIndex)
  if (!found) return null
  const q = leaf(m[0].slice(0, -1) as SearchKey, found.values)
  return q && { q, end: found.end }
}

const DATE = '(?:\\d{4}(?:-\\d\\d(?:-\\d\\d(?:T\\d\\d(?::\\d\\d)?)?)?)?|--\\d\\d(?:-\\d\\d)?)'
const OF: Partial<Record<SearchKey, RegExp>> = {
  kind: new RegExp(`^(?:${SEARCH_KINDS.join('|')})$`),
  is: /^(?:core|trash|unassigned)$/,
  date: new RegExp(`^(?:${DATE}|${DATE}\\.\\.(?:${DATE})?|\\.\\.${DATE}|mon|tue|wed|thu|fri|sat|sun)$`),
  age: /^(?:[<>]?\d{1,3}|\d{1,3}\.\.\d{1,3})$/,
  size: /^[<>]\d+(?:\.\d+)?(?:kb|mb|gb)$/i,
  length: /^[<>]\d+(?:\.\d+)?(?:min|h|s)$/i,
  color: /^#?(?:[0-9a-f]{3}|[0-9a-f]{6})$/i,
  sort: new RegExp(`^(?:${SEARCH_SORTS.join('|')})$`),
  near: /[<>]\d+(?:\.\d+)?k?m$/,
  rel: /^[^=]+=.+$/s,
}
for (const k of ['born', 'died', 'added', 'changed'] as const) OF[k] = OF.date
/** Such a condition, null when a value makes no sense. */
export function leaf(key: SearchKey, values: string[]): Leaf | null {
  const good = key === 'near' ? values.map((v) => (/[<>]/.test(v) ? v : `${v}<10km`)) : values
  return good.length && good.every((v) => !OF[key] || OF[key].test(v)) ? { key, values: [...new Set(good)] } : null
}

/** Reads the formal version. Strict: null for anything that is none, as an AI may write it. */
export function readFormal(s: string): Query | null {
  const pieces: Piece[] = []
  for (let i = 0; i < s.length; ) {
    const c = s[i]
    if (/\s/.test(c)) {
      i++
      continue
    }
    if (c === '(' || c === ')' || c === '|') {
      pieces.push({ t: c })
      i++
      continue
    }
    if (c === '-' && /\S/.test(s[i + 1] ?? ' ')) {
      pieces.push({ t: '-' })
      i++
      continue
    }
    const formal = formalAt(s, i)
    if (formal) {
      pieces.push({ t: 'q', q: formal.q })
      i = formal.end
      continue
    }
    const m = /"((?:\\.|[^"\\])*)"|[^\s|()"]+/y
    m.lastIndex = i
    const found = m.exec(s)
    if (!found || (found[1] === undefined && /^[a-z]+:/i.test(found[0]))) return null
    pieces.push({ t: 'q', q: found[1] === undefined ? { word: found[0] } : { word: found[1].replace(/\\(.)/g, '$1'), exact: true } })
    i = m.lastIndex
  }
  return arrange(pieces, true)
}

/** Brackets first, then not, and, or. What is left open closes at the end; `strict`: then it is nothing. */
export function arrange(pieces: Piece[], strict = false): Query | null {
  let i = 0, bad = false
  const either = (): Query | null => {
    const out: Query[] = []
    for (;;) {
      const q = both()
      if (q) out.push(q)
      else if (pieces[i]?.t === '|' || out.length) bad = true
      if (pieces[i]?.t !== '|') return out.length ? any(out) : null
      i++
    }
  }
  const both = (): Query | null => {
    const out: Query[] = []
    while (i < pieces.length && pieces[i].t !== '|' && pieces[i].t !== ')') {
      const q = one()
      if (q) out.push(q)
    }
    return out.length ? all(out) : null
  }
  const one = (): Query | null => {
    const p = pieces[i++]
    if (!p) return null
    if (p.t === 'q') return p.q
    if (p.t === '-') {
      const q = i < pieces.length && pieces[i].t !== '|' && pieces[i].t !== ')' ? one() : null
      if (!q) bad = true
      return q && ('not' in q ? q.not : { not: q })
    }
    const q = either()
    if (pieces[i]?.t === ')') i++
    else bad = true
    return q
  }
  const q = either()
  return i < pieces.length || (strict && bad) ? null : q
}
export type { Piece }
