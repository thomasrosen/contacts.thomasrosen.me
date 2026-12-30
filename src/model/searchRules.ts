import { all, any, arrange, formalAt, isLeaf, isWord, leaf, SEARCH_KINDS, type Leaf, type Piece, type Query, type SearchKey } from './searchLanguage'
import { everyYear, readDate } from './searchDates'
import { baseOf, locale } from '../i18n/locale'
import { says, shortened } from './searchWords'
import { fold } from './text'

/*
 * Reads what somebody typed as a search, on the device and at once: "Fotos mit Anna oder Ben 2024",
 * "people who live in Berlin", "Termine <10 km um Köln", and the formal version (searchLanguage.ts) in
 * between. What is not understood stays a word to look for; nothing is ever wrong.
 */

/** The names the address book has. Each says how many of the words from the first on are one (0: none). */
export type Known = {
  /** somebody or something with a name; `begun`: the last word may only be begun */
  who: (words: string[], begun: boolean) => number
  place: (words: string[], begun: boolean) => number
  label: (words: string[], begun: boolean) => number
  /** an area of the address book (src/model/areas) */
  area: (words: string[], begun: boolean) => number
  /** kinds of connections by how they are said ("mitglied von"): what they are called */
  relations: Map<string, string>
}
export type Part = { q: Query; /** where it stands in the text */ from: number; to: number }
export type Understood = { q: Query | null; /** what was understood, in the order of the text, without the words */ parts: Part[]; /** everything that is only words, as typed */ plain: string }

type Sign = { t: 'w'; w: string } | { t: '(' | ')' | '|' | '&' | '-' | ',' | '<' | '>' | '…' } | { t: 'q'; q: Query } | { t: '@' }
type Token = Sign & { from: number; to: number; raw: string }

const FORMATS = ['png', 'jpg', 'jpeg', 'heic', 'gif', 'webp', 'svg', 'tiff', 'dng', 'raw', 'mp4', 'mov', 'mp3', 'm4a', 'wav', 'docx', 'doc', 'xlsx', 'xls', 'pptx', 'csv', 'txt', 'md', 'zip', 'vcf', 'ics', 'html', 'json', 'epub']
/** Of these, "und" means either: nothing is in two places or two times, or of two kinds. */
const EITHER: SearchKey[] = ['kind', 'format', 'in', 'lives', 'near', 'date', 'born', 'died', 'added', 'changed', 'name', 'first', 'last', 'color', 'age']

function cut(text: string): Token[] {
  const out: Token[] = []
  const add = (t: Sign, from: number, to: number) => out.push({ ...t, from, to, raw: text.slice(from, to) })
  for (let i = 0; i < text.length; ) {
    const c = text[i], rest = text.slice(i), starts = i === 0 || /[\s(|]/.test(text[i - 1]) || (/['’]/.test(text[i - 1]) && out.at(-1)?.to === i)
    if (/\s/.test(c)) {
      i++
      continue
    }
    const formal = starts || text[i - 1] === '-' ? formalAt(text, i) : null
    if (formal) {
      add({ t: 'q', q: formal.q }, i, formal.end)
      i = formal.end
      continue
    }
    const quote = /^(?:"([^"]+)"|„([^“”"]+)[“”"]|“([^”]+)”|«([^»]+)»|‘([^’]+)’)/.exec(rest)
    if (quote) {
      add({ t: 'q', q: { word: quote.slice(1).find((x) => x !== undefined)!.trim(), exact: true } }, i, i + quote[0].length)
      i += quote[0].length
      continue
    }
    if ('()|<>,;"„“”«»'.includes(c)) {
      // May 3, 2024
      const inDate = c === ',' && /\d$/.test(text.slice(0, i)) && /^, ?\d{4}(?!\d)/.test(rest) && !/\d{4}$/.test(text.slice(0, i))
      if (!'"„“”«»'.includes(c) && !inDate) add({ t: (c === ';' ? ',' : c) as '(' }, i, i + 1)
      i++
      continue
    }
    if (c === '&' && (i + 1 === text.length || /\s/.test(text[i + 1])) && starts) {
      add({ t: '&' }, i, ++i)
      continue
    }
    if (/[-–—]/.test(c)) {
      const free = /\s/.test(text[i + 1] ?? ' ')
      if (free && starts && out.length) add({ t: '…' }, i, i + 1)
      else if (!free && starts && c === '-') add({ t: '-' }, i, i + 1)
      i++
      continue
    }
    if (c === '@' && /[\p{L}"„]/u.test(text[i + 1] ?? '')) {
      add({ t: '@' }, i, ++i)
      continue
    }
    const phone = /^(?:\+|0)[\d()/-]*(?: ?[\d()/-]+)*/.exec(rest)?.[0].trimEnd()
    if (phone && phone.replace(/\D/g, '').length > 5 && !/^0\d-\d/.test(phone)) {
      add({ t: 'q', q: { word: phone } }, i, i + phone.length)
      i += phone.length
      continue
    }
    // 2019-2021, 20–30, 3.-9., A–G
    const range = /^(\d{1,4}\.?|\p{L})[-–](\d{1,4}\.?|\p{L})(?![\p{L}\p{N}.-])/u.exec(rest)
    if (range && !/^\d{4}-(?:0\d|1[0-2])$/.test(range[0]) && /\d/.test(range[1]) === /\d/.test(range[2])) {
      const a = i + range[1].length
      add({ t: 'w', w: fold(range[1]) }, i, a)
      add({ t: '…' }, a, a + 1)
      add({ t: 'w', w: fold(range[2]) }, a + 1, i + range[0].length)
      i += range[0].length
      continue
    }
    const measured = /^(\d+(?:[.,]\d+)?)(\p{L}{1,3})(?![\p{L}\p{N}])/u.exec(rest)
    if (measured && says((k) => (k ? '' : fold(measured[2])), () => false).unitAt(0)) {
      const a = i + measured[1].length
      add({ t: 'w', w: measured[1].replace(',', '.') }, i, a)
      add({ t: 'w', w: fold(measured[2]) }, a, i + measured[0].length)
      i += measured[0].length
      continue
    }
    const whole = /^[^\s()|<>,;"„“”«»]+/.exec(rest)?.[0] ?? c, word = whole.slice(0, shortened(whole) || undefined)
    const clean = word.replace(/[?!:]+$/, ''), bare = /^\d{1,2}\.$|^\d{1,2}\.\d{1,2}\.$/.test(clean) ? clean : clean.replace(/\.+$/, '')
    if (bare) add({ t: 'w', w: fold(bare).replace('’', "'") }, i, i + bare.length)
    i += word.length
  }
  return out
}

/** Czech endings of names and what may stand there without them. */
const ENDINGS: [RegExp, string[]][] = [
  [/ovou$|ové$/, ['ová']],
  [/ou$/, ['a', 'á']],
  [/ze$/, ['ha', 'z']],
  [/ce$/, ['ka', 'k', 'c']],
  [/ře$/, ['ra', 'r']],
  [/ovi$|em$/, ['']],
  [/ého$|ému$|ým$/, ['ý']],
  [/[yuai]$/, ['a', '']],
  [/[ěe]$/, ['a', '']],
]
/** The word itself, and every name it can be a form of. */
const undeclined = (word: string) => [...new Set([word, ...ENDINGS.flatMap(([end, by]) => (end.test(word) && word.length > 2 ? by.map((x) => word.replace(end, x)) : []))])]

/** What a sentence searches for. */
export function readSearch(text: string, known: Known, today = new Date()): Understood {
  const tokens = cut(text)
  const w = (i: number) => (tokens[i]?.t === 'w' ? tokens[i].w : '')
  const s = says(w, (i) => tokens[i]?.t === '…'), { is } = s
  type Item = { op: '|' | '&' | '(' | ')' | '-' | ',' } | (Part & { op?: undefined; /** the words around it that it needs */ slot?: 'in' | 'with' })
  const items: Item[] = [], dropped: Token[] = []
  const last = () => {
    const x = items.at(-1)
    return x && !x.op ? x : undefined
  }
  const lastLeaf = (...keys: SearchKey[]) => {
    const x = last()
    return x && isLeaf(x.q) && keys.includes(x.q.key) ? (x as Part & { q: Leaf }) : undefined
  }
  const words = (i: number) => {
    const out: string[] = []
    for (let k = i; k < Math.min(i + 6, tokens.length) && w(k); k++) out.push(w(k))
    return out
  }
  const begun = (i: number) => /\S$/.test(text) && i < tokens.length
  const raw = (i: number, n: number) => text.slice(tokens[i].from, tokens[i + n - 1].to)
  /** Whom words from `i` on mean, as they are written. */
  const named = (i: number, what: 'who' | 'place' | 'label'): { value: string; n: number } | null => {
    const at = tokens[i]?.t === '@' ? 1 : 0, t = tokens[i + at]
    if (t?.t === 'q' && isWord(t.q)) return { value: t.q.word, n: at + 1 }
    const skip = !at && is(i, 'filler') && !known[what](words(i), false) ? is(i, 'filler') : 0, list = words(i + at + skip)
    const first = i + at + skip, open = list.length < 6 && first + list.length === tokens.length && begun(i)
    const n = list.length ? known[what](list, open) : 0
    if (!n && list.length) {
      // "D'Angelo", taken apart
      const one = /'$/.test(list[0]) && list[1] ? known[what]([list[0] + list[1], ...list.slice(2)], open) : 0
      if (one) return { value: raw(first, one + 1), n: at + skip + one + 1 }
      const said = declined(i + at + skip, list.length, what)
      if (said) return { value: said.value, n: at + skip + said.n }
    }
    return n ? { value: raw(i + at + skip, n), n: at + skip + n } : at && list.length ? { value: raw(i + 1, 1), n: 2 } : null
  }
  /** "s Annou", "v Berlíně": names have endings in Czech. The longest that is known without them. */
  const declined = (i: number, most: number, what: 'who' | 'place' | 'label') => {
    if (baseOf(locale) !== 'cs') return null
    let tried: string[] = [''], best: { value: string; n: number } | null = null
    for (let k = 0; k < Math.min(most, 3); k++) {
      tried = tried.flatMap((x) => undeclined(raw(i + k, 1)).map((y) => (x ? `${x} ${y}` : y)))
      const value = tried.find((x) => known[what](fold(x).split(' '), false) === k + 1)
      if (value) best = { value, n: k + 1 }
    }
    return best
  }
  const whoOrPlace = (i: number) => named(i, 'who') ?? named(i, 'place')

  /** Adds a condition; the same kind right before, only with "und" or "oder" between, becomes one with several values. */
  const put = (key: SearchKey, values: string[], from: number, n: number): number => {
    const q = leaf(key, values)
    if (!q) return 0
    const op = items.at(-1)?.op, joined = op === '&' || op === '|' || op === ',', before = joined ? items.at(-2) : items.at(-1)
    const start = tokens[from].from, end = tokens[from + n - 1].to
    if (before && !before.op && isLeaf(before.q) && before.q.key === key && (EITHER.includes(key) || op === '|') && !(items.at(joined ? -3 : -2)?.op === '-' )) {
      if (joined) items.pop()
      before.q = { key, values: [...new Set([...before.q.values, ...q.values])] }
      before.to = end
      return n
    }
    items.push({ q, from: start, to: end })
    return n
  }
  const turn = (x: Part & { q: Leaf }, key: SearchKey, to: number, values = x.q.values) => {
    const q = leaf(key, values)
    if (!q) return false
    x.q = q
    x.to = Math.max(x.to, to)
    return true
  }

  /** "A", "A oder B", "A bis G", "Jo*", as patterns for names; `any`: also longer beginnings. */
  const letters = (i: number, longer = false): { values: string[]; n: number } | null => {
    const values: string[] = []
    let n = 0
    for (;;) {
      const skip = is(i + n, 'filler') && w(i + n).length > 1 ? is(i + n, 'filler') : 0, x = w(i + n + skip)
      if (!(longer ? /^\p{L}+\*?$/u : /^\p{L}\*?$|^\p{L}+\*$/u).test(x) || (longer && is(i + n + skip, 'begins'))) break
      const tok = raw(i + n + skip, 1).replace('*', ''), to = is(i + n + skip + 1, 'to'), b = to ? w(i + n + skip + 1 + to) : ''
      if (to && /^\p{L}{1,2}$/u.test(b)) {
        values.push(`${tok.toUpperCase()}..${raw(i + n + skip + 1 + to, 1).toUpperCase()}`)
        n += skip + 2 + to
      } else {
        values.push(`${tok[0].toUpperCase()}${tok.slice(1)}*`)
        n += skip + 1
      }
      const more = is(i + n, 'or') || is(i + n, 'and') || (tokens[i + n] && '|&,'.includes(tokens[i + n].t) ? 1 : 0)
      if (!more || !(longer ? /^\p{L}+\*?$/u : /^\p{L}\*?$|^\p{L}+\*$/u).test(w(i + n + more))) break
      n += more
    }
    return values.length ? { values, n } : null
  }
  const date = (i: number) => readDate(s, i, today)

  /** "10 km", "> 30 Jahre", "20 bis 30 Jahre", "über 5 Minuten" */
  const amount = (i: number): number => {
    const tok = tokens[i]?.t, words = is(i, 'over') || is(i, 'older'), less = is(i, 'under') || is(i, 'younger')
    const sign = tok === '<' || less ? '<' : tok === '>' || words ? '>' : '', aged = is(i, 'older') || is(i, 'younger') || is(i, 'aged')
    const j = i + (tok === '<' || tok === '>' ? 1 : words || less || is(i, 'aged')), num = /^\d+(?:\.\d+)?$/.test(w(j)) ? w(j) : ''
    if (!num) return 0
    const to = is(j + 1, 'to'), second = to && /^\d+$/.test(w(j + 1 + to)) ? w(j + 1 + to) : '', k = j + 1 + (second ? to + 1 : 0)
    const old = is(k, 'years-old')
    if ((old || aged) && Number(num) < 130) return put('age', [second ? `${num}..${second}` : `${sign}${num}`], i, k + old - i)
    for (const u of ['kb', 'mb', 'gb'] as const) if (sign && is(k, u)) return put('size', [`${sign}${num}${u.toUpperCase()}`], i, k + 1 - i)
    for (const [u, short] of [['minutes', 'min'], ['hours', 'h'], ['seconds', 's']] as const) if (sign && is(k, u)) return put('length', [`${sign}${num}${short}`], i, k + 1 - i)
    const km = is(k, 'km'), m = km ? 0 : is(k, 'metres')
    if (!km && !m) return 0
    const far = `${sign || '<'}${num}${km ? 'km' : 'm'}`, end = k + (km || m), around = is(end, 'around')
    if (around) {
      const me = is(end + around, 'me'), place = me ? null : named(end + around, 'place')
      if (me || place) return put('near', [(me ? 'me' : place!.value) + far], i, end + around + (me || place!.n) - i)
    }
    // Berlin < 10 km
    const before = last()
    if (before && (isWord(before.q) || (isLeaf(before.q) && before.q.key === 'in'))) {
      const place = isWord(before.q) ? before.q.word : (before.q as Leaf).values[0]
      if (known.place(fold(place).split(' '), false)) {
        before.q = leaf('near', [place + far])!
        before.to = tokens[end - 1].to
        return end - i
      }
    }
    return 0
  }

  /** What stands at `i`; how many words of it were understood. */
  const step = (i: number): number => {
    const tok = tokens[i]
    if (tok.t === 'q') return items.push({ q: tok.q, from: tok.from, to: tok.to }) && 1
    if (tok.t === '(' || tok.t === ')' || tok.t === '|' || tok.t === '&' || tok.t === ',') return items.push({ op: tok.t }) && 1
    if (tok.t === '-') return items.push({ op: '-' }) && 1
    if (tok.t === '<' || tok.t === '>') return amount(i) || 1
    if (tok.t === '@') {
      const x = whoOrPlace(i)
      return x ? put('only', [x.value], i, x.n) : 1
    }
    if (tok.t !== 'w') return 1
    const word = tok.w
    if (word[0] === '#' && word.length > 1) {
      const n = known.label([word.slice(1), ...words(i + 1)], false), one = raw(i, 1).slice(1)
      if (!n && /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(one)) return put('color', [`#${one.toLowerCase()}`], i, 1)
      return put('label', [raw(i, n || 1).slice(1)], i, n || 1)
    }

    // "im Bereich Familie"
    const inArea = is(i, 'area')
    if (inArea) {
      const list = words(i + inArea), n = list.length ? known.area(list, i + inArea + list.length === tokens.length && begun(i)) : 0
      if (n) return put('area', [raw(i + inArea, n)], i, inArea + n)
    }

    // the second of "in Berlin und Hamburg", "mit Anna oder Ben"
    const op = items.at(-1)?.op, joined = items.at(-2)
    if ((op === '&' || op === '|' || op === ',') && joined && !joined.op && isLeaf(joined.q)) {
      const { key } = joined.q
      if (key === 'in' || key === 'lives' || key === 'near') {
        const x = named(i, 'place')
        if (x) return put(key, [key === 'near' ? x.value + /[<>][^<>]*$/.exec(joined.q.values[0])![0] : x.value], i, x.n)
      }
      if (key === 'with' || key === 'made' || key === 'about' || key === 'family' || key === 'links' || key === 'rel' || key === 'only') {
        const x = whoOrPlace(i)
        if (x) return put(key, [key === 'rel' ? `${joined.q.values[0].split('=')[0]}=${x.value}` : x.value], i, x.n)
      }
      if (key === 'name' || key === 'first' || key === 'last') {
        const x = letters(i)
        if (x) return put(key, x.values, i, x.n)
      }
      if (key === 'area') {
        const list = words(i), n = list.length ? known.area(list, i + list.length === tokens.length && begun(i)) : 0
        if (n) return put(key, [raw(i, n)], i, n)
      }
    }

    for (const sort of ['sort-newest', 'sort-oldest'] as const) if (is(i, sort)) return put('sort', [sort.slice(5)], i, is(i, sort))
    const sorted = is(i, 'sort')
    if (sorted) {
      const j = i + sorted
      for (const [what, as] of [['last-name', 'last'], ['sort-changed', 'changed'], ['sort-added', 'added'], ['sort-relevant', 'relevant'], ['first-name', 'name'], ['name', 'name'], ['changed', 'changed'], ['added', 'added']] as const) if (is(j, what)) return put('sort', [as], i, sorted + is(j, what))
      return 0
    }

    for (const x of ['is-unassigned', 'is-core', 'is-trash'] as const) if (is(i, x)) return put('is', [x.slice(3)], i, is(i, x))
    // A bis G
    if (/^\p{L}$/u.test(word) && is(i + 1, 'to') && /^\p{L}$/u.test(w(i + 1 + is(i + 1, 'to')))) {
      const x = letters(i)!
      return put('name', x.values, i, x.n)
    }
    if (is(i, 'or') || is(i, 'and')) return items.push({ op: is(i, 'or') ? '|' : '&' }) && 1

    const when = date(i)
    if (when) {
      const end = i + when.n, born = is(end, 'born'), had = is(end, 'has-birthday'), died = is(end, 'died'), added = is(end, 'added'), changed = is(end, 'changed')
      if (born || had) return put('born', [had ? everyYear(when.value) : when.value], i, when.n + (born || had))
      if (died || added || changed) return put(died ? 'died' : added ? 'added' : 'changed', [when.value], i, when.n + (died || added || changed))
      if (when.bare && tokens.length === 1) return items.push({ q: any([{ word }, { key: 'date', values: [when.value] }]), from: tok.from, to: tok.to }) && 1
      return put('date', [when.value], i, when.n)
    }
    for (const [what, key] of [['born', 'born'], ['has-birthday', 'born'], ['died', 'died'], ['added', 'added'], ['changed', 'changed']] as const) {
      const n = is(i, what), fill = n ? is(i + n, 'filler') : 0, x = n ? (date(i + n) ?? date(i + n + fill)) : null
      if (!x) continue
      const gap = date(i + n) ? 0 : fill
      return put(key, [what === 'has-birthday' ? everyYear(x.value) : x.value], i, n + gap + x.n)
    }

    for (const kind of SEARCH_KINDS) {
      const n = is(i, `kind-${kind}`)
      if (n) return put('kind', [kind], i, n)
    }
    if (FORMATS.includes(word)) return put('format', [word === 'jpeg' ? 'jpg' : word], i, 1)

    const measured = amount(i)
    if (measured) return measured
    const me = is(i, 'near-me')
    if (me) return put('near', ['me<5km'], i, me)
    const near = is(i, 'near'), close = near ? (is(i + near, 'around') && !named(i + near, 'place') ? is(i + near, 'around') : 0) : 0
    if (near) {
      const self = is(i + near + close, 'me'), x = self ? null : named(i + near + close, 'place')
      if (self || x) return put('near', [self ? 'me<5km' : `${x!.value}<10km`], i, near + close + (self || x!.n))
    }

    // names that begin with …
    for (const [what, key] of [['last-name', 'last'], ['first-name', 'first'], ['name', 'name'], ['names-with', 'name']] as const) {
      const n = is(i, what)
      if (!n) continue
      let j = i + n
      for (const x of ['with', 'names-with', 'begins', 'from', 'name', 'filler']) if (!/^\p{L}\*?$/u.test(w(j))) j += is(j, x)
      const list = letters(j) ?? (what === 'name' ? null : letters(j, true))
      if (!list) continue
      const end = j + list.n + is(j + list.n, 'begins')
      // "Nachname Becker" is the whole of it
      const values = list.values.map((v) => ((key === 'last' || key === 'first') && v.length > 3 && !v.includes('..') && !raw(j, list.n).includes('*') && end === j + list.n && j === i + n ? v.slice(0, -1) : v))
      return put(key, values, i, end - i)
    }
    if (word.includes('*')) {
      const x = letters(i)
      if (x) return put('name', x.values, i, x.n)
    }
    const withName = is(i, 'with') || is(i, 'from')
    if (withName) {
      let j = i + withName
      for (let k = 0; k < 2 && !/^\p{L}\*?$/u.test(w(j)); k++) j += is(j, 'filler') || (is(j, 'name') && !is(j, 'last-name') ? is(j, 'name') : 0)
      const list = letters(j) ?? letters(j, true), begins = list ? is(j + list.n, 'begins') : 0
      if (list && (begins || letters(j))) return put('name', list.values, i, j - i + list.n + begins)
      if (is(j, 'last-name') || is(j, 'first-name')) return j - i
    }
    // connections, as the address book calls them
    const list = words(i)
    for (let n = Math.min(list.length, 6); n > 0; n--) {
      const rel = known.relations.get(list.slice(0, n).join(' '))
      if (!rel) continue
      const x = whoOrPlace(i + n)
      if (x) return put('rel', [`${rel}=${x.value}`], i, n + x.n)
    }

    for (const [what, key] of [['made', 'made'], ['family', 'family'], ['links', 'links'], ['with', 'with'], ['from', 'about']] as const) {
      const n = is(i, what), x = n ? whoOrPlace(i + n) : null
      if (!n || !x) continue
      const as = key === 'with' ? is(i + n + x.n, 'as') : 0, nick = as ? w(i + n + x.n + as) : ''
      const all = n + x.n + (nick ? as + 1 : 0), made = key === 'about' ? is(i + all, 'made-verb') : 0
      return put(made ? 'made' : key, [nick ? `${x.value}=${raw(i + n + x.n + as, 1)}` : x.value], i, all + made)
    }
    const lives = is(i, 'lives')
    if (lives) {
      const before = lastLeaf('in')
      if (before && turn(before, 'lives', tokens[i + lives - 1].to)) return lives
    }
    const at = lives ? is(i + lives, 'in') : is(i, 'in')
    if (at) {
      const x = named(i + lives + at, 'place')
      if (x) {
        const n = lives + at + x.n, after = lives ? 0 : is(i + n, 'lives')
        return put(lives || after ? 'lives' : 'in', [x.value], i, n + after)
      }
    }
    const made = is(i, 'made-verb')
    if (made && lastLeaf('date')) return made
    if (made && lastLeaf('about')) return turn(lastLeaf('about')!, 'made', tokens[i + made - 1].to) ? made : 0
    if (made && date(i + made)) return made
    if (is(i, 'has-birthday') && lastLeaf('date')) {
      const x = lastLeaf('date')!
      return turn(x, 'born', tok.to, x.q.values.map(everyYear)) ? 1 : 0
    }
    if (is(i, 'not')) return items.push({ op: '-' }) && is(i, 'not')
    return 0
  }

  for (let i = 0; i < tokens.length; ) {
    const n = step(i)
    if (n) {
      i += n
      continue
    }
    const small = ['filler', 'with', 'from', 'in', 'begins', 'lives'].map((x) => is(i, x)).find(Boolean) ?? 0
    if (small) dropped.push(...tokens.slice(i, i + small))
    else {
      const t = tokens[i]
      items.push({ q: { word: raw(i, 1) }, from: t.from, to: t.to })
    }
    i += small || 1
  }

  let pieces: Piece[] = items.flatMap((x): Piece[] => (x.op === undefined ? [{ t: 'q', q: x.q }] : x.op === '&' || x.op === ',' ? [] : [{ t: x.op }]))
  // an "oder" or "ohne" with nothing after it is not finished yet
  while (pieces.length && (pieces.at(-1)!.t === '|' || pieces.at(-1)!.t === '-')) pieces = pieces.slice(0, -1)
  const wordsLeft = items.flatMap((x) => (x.op === undefined && isWord(x.q) ? [x] : []))
  const parts = items.flatMap((x) => (x.op === undefined && !isWord(x.q) && !('or' in x.q) ? [{ q: x.q, from: x.from, to: x.to }] : []))
  // only small words: then they are what is looked for
  if (!pieces.some((p) => p.t === 'q')) return { q: tokens.some((t) => t.t === 'w') ? all(tokens.flatMap((t) => (t.t === 'w' ? [{ word: t.raw }] : []))) : null, parts: [], plain: text.trim() }
  const plain = [...wordsLeft, ...dropped].sort((a, b) => a.from - b.from).map((x) => text.slice(x.from, x.to)).join(' ')
  return { q: arrange(pieces), parts, plain: wordsLeft.length ? plain : '' }
}
