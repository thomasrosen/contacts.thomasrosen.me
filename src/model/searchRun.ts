import type * as Y from 'yjs'
import { hasParts, matchesFacet, type AddressParts } from './address'
import { areasCalled } from './areaNames'
import { alikeness, CLOSE, either, LEAST, scores, type Inside, type Node, type SearchIndex } from './searchIndex'
import { endOf, eventOf, splitWhen } from './events'
import { asPlace, factPlace, isPlaceId, placeCalled, type FactPlace } from './factPlaces'
import { idsIn, mediaIn } from './facts'
import { familyMembers } from './kinship'
import { areasOfFile, docKind, isDocument, isNote, isPicture, isVideo, sortTime, takenAt, type Media } from './media'
import { labelWords, labelsOn } from './mediaLabels'
import { addressTypeOf, areasOf, categoryOf, collator, dateWithLabel, fixedAddresses, getThing, isPassing, linkEnded, linksOf, nickOf, propsOf, propValue, resolveWho, val } from './ops'
import { parseDateParts, periodRange } from './period'
import { hasColor, parseColor } from './photoColors'
import { distance } from './geoData'
import { categoriesOf, orgCategories, parseGeo, placeInfo, whereIs, type LngLat } from './places'
import { getRoots, type YThing } from './schema'
import { isLeaf, isWord, nearOf, partsOf, type Leaf, type Query, type SearchKind } from './searchLanguage'
import { WEEK } from './searchDates'
import { taskOf } from './tasks'
import { fold } from './text'
import { textsOf } from './words'

/*
 * Carries out a search (searchLanguage.ts) on everything there is (searchIndex.ts). What was understood
 * leaves only what fits; words say how well something fits, from 0 to 1: with several, the average, so
 * that what has all of them stands above what has only some.
 */

/** What only a device knows of the world: where places are, and itself. */
export type World = { spot: (parts: AddressParts) => LngLat | undefined; /** undefined: not known here */ within: (place: FactPlace, at: LngLat) => boolean | undefined; me?: LngLat }
export type RunOptions = {
  inside?: Inside
  world?: World
  /** every word has to be in it or in something directly linked with it: for narrowing down a view */
  strict?: boolean
  /** what was typed as words, to find it as a whole */
  phrase?: string
  now?: Date
}
export type Hit = { i: number; s: number }
type Test = (n: Node, i: number) => number

const NO = 0, YES = 1

// ---------------------------------------------------------------- who and where is meant

const SOMEBODY = ['person', 'org', 'event', 'topic', 'place']
/** Whom a name means: those who are called exactly that, else those it begins, else those it is nearly like. */
export function meant(ix: SearchIndex, name: string, kinds: readonly string[] = SOMEBODY): Set<number> {
  const q = fold(name.trim()), words = q.split(/[\s-]+/).filter(Boolean), tiers: number[][] = [[], [], []]
  if (!words.length) return new Set()
  ix.nodes.forEach((n, i) => {
    if (!kinds.includes(n.kind)) return
    if (n.names.includes(q)) return void tiers[0].push(i)
    const own = n.names.flatMap((x) => x.split(/[\s-]+/))
    if (words.every((w) => own.some((o) => o.startsWith(w)))) tiers[1].push(i)
    else if (!tiers[0].length && !tiers[1].length && words.every((w) => own.some((o) => o.startsWith(w) || alikeness(w, o) > 0))) tiers[2].push(i)
  })
  return new Set(tiers.find((t) => t.length) ?? [])
}

// ---------------------------------------------------------------- times

/** "2024-05" as the first and the last minute it can mean. */
const from = (v: string) => `${v}${'0000-01-01T00:00'.slice(v.length)}`
const until = (v: string) => (v.length === 13 ? `${v}:59` : v.length === 7 ? `${v}-31T23:59` : v.length === 4 ? `${v}-12-31T23:59` : v.length === 10 ? `${v}T23:59` : v)
/** What something has as its time: '' is open; a day without a year: "--05-03". */
type Time = { a: string; b: string }

export function timeTest(value: string): (t: Time) => boolean {
  const weekday = WEEK.indexOf(value)
  if (weekday >= 0)
    return ({ a, b }) => {
      if (a.length < 10 || a[0] === '-') return false
      const first = new Date(`${a.slice(0, 10)}T12:00Z`).getUTCDay(), days = b.length < 10 ? 0 : Math.round((Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86_400_000)
      return (weekday - first + 7) % 7 <= days
    }
  const [lo, hi = lo] = value.includes('..') ? value.split('..') : [value]
  if ((lo || hi).startsWith('--')) {
    // "--05-03" as 503; only the month: all its days
    const at = (v: string, end: boolean) => Number(v.slice(2, 4)) * 100 + (v.length > 5 ? Number(v.slice(5, 7)) : end ? 31 : 1)
    const x = at(lo, false), y = at(hi, true), fits = (c: number, d: number) => c <= y && d >= x
    return ({ a, b }) => {
      const yearless = a.startsWith('--')
      if (a.length < 7) return false
      const day = (v: string, end: boolean) => (yearless ? at(v, end) : Number(v.slice(5, 7)) * 100 + (v.length > 9 ? Number(v.slice(8, 10)) : end ? 31 : 1))
      const c = day(a, false), d = day(b.length < 7 ? a : b, true)
      if (!yearless && b && Number(b.slice(0, 4)) - Number(a.slice(0, 4)) > 1) return true
      const mine = !yearless && b.slice(0, 4) > a.slice(0, 4) ? [[c, 1231], [101, d]] : [[c, d]]
      return mine.some(([c, d]) => (x <= y ? fits(c, d) : d >= x || c <= y))
    }
  }
  const x = lo && from(lo), y = hi && until(hi)
  return ({ a, b }) => (a || b) !== '' && !a.startsWith('--') && !b.startsWith('--') && (!y || !a || from(a) <= y) && (!x || !b || until(b) >= x)
}
const iso = (at: number) => {
  const d = new Date(at), pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
/** A stored date without what is not known at its end ("2024-XX-03" is 2024). */
const known = (s: string) => s.trim().replace(/-XX.*$/, '')

/** A task is about the day it is due. */
function due(n: Node): Time | null {
  const at = known(taskOf(n.id, n.t!).due)
  return at && !at.startsWith('T') ? { a: at, b: at } : null
}
function whenOf(n: Node): Time | null {
  if (n.media) {
    const at = known(takenAt(n.media)) || iso(sortTime(n.media))
    return { a: at, b: at }
  }
  if (n.kind === 'event') {
    const e = eventOf(n.id, n.t!), a = known(splitWhen(e.start).time ? e.start : splitWhen(e.start).date), b = known(endOf(e))
    return a || b ? { a: a || b, b: b || a } : null
  }
  if (n.kind === 'task') return due(n)
  if (n.fact) return n.fact.start || n.fact.end ? { a: known(n.fact.start), b: known(n.fact.end) } : null
  return n.day ? { a: n.day.start, b: n.day.start } : null
}
const labelled = (t: YThing | undefined, ...labels: string[]) => {
  for (const l of labels) {
    const p = dateWithLabel(t, l)?.[1], v = p ? known(propValue(p)) : ''
    if (v) return v
  }
  return ''
}

// ---------------------------------------------------------------- conditions

const formatOf = (m: Media) => (/\.([a-z0-9]{1,5})$/i.exec(m.name)?.[1] ?? m.mime.split('/')[1] ?? '').toLowerCase().replace(/^jpeg$/, 'jpg').replace(/^heif$/, 'heic').replace(/^tif$/, 'tiff')
const isKind = (n: Node, k: SearchKind): boolean => {
  const m = n.media
  if (!m) return n.day ? n.day.kind === k : n.kind === k
  if (k === 'photo') return isPicture(m)
  if (k === 'video') return isVideo(m)
  if (k === 'note') return isNote(m)
  if (isNote(m)) return false
  return k === 'document' ? isDocument(m) : (k === 'pdf' || k === 'table' || k === 'text' || k === 'audio') && docKind(m) === k
}

/** Names that begin like "A*", lie in "A..G", or have the word. */
function nameTest(value: string): (name: string) => boolean {
  const [a, b] = fold(value).split('..')
  if (b !== undefined) return (n) => !!n && n.slice(0, a.length) >= a && n.slice(0, b.length) <= b
  if (a.endsWith('*')) return (n) => n.startsWith(a.slice(0, -1))
  return (n) => n === a || ` ${n} `.includes(` ${a} `)
}
const best = (tests: Test[]): Test => (n, i) => {
  let top = 0, hits = 0
  for (const t of tests) {
    const s = t(n, i)
    if (s) hits++
    if (s > top) top = s
  }
  // whoever fits several of them stands higher
  return tests.length > 1 && top ? top * (0.8 + (0.2 * hits) / tests.length) : top
}

/** `at`: the times that are asked for next to it: a place and a time belong together. */
function condition(doc: Y.Doc, ix: SearchIndex, { key, values }: Leaf, at: ((t: Time) => boolean)[], beside: boolean, { world, now = new Date() }: RunOptions): Test {
  const has = (set: Set<number>, n: Node) => {
    for (let k = 0; k < n.next.length; k += 2) if (set.has(n.next[k])) return true
    return false
  }
  const ids = (set: Set<number>) => new Set([...set].map((i) => ix.nodes[i].id))
  const shown = (m: Media) => [...m.links.map((l) => asPlace(doc, resolveWho(doc, l.thing))), ...(m.props.noteOf ? [m.props.noteOf] : [])]
  const makers = (m: Media) => (m.props.madeBy ?? []).map((x) => resolveWho(doc, x))
  const each = (make: (v: string) => Test) => best(values.map(make))
  /** Only a certain few people, and whatever is about one of them. */
  const circle = (of: (id: string) => string[]) =>
    each((v) => {
      const set = new Set<number>()
      for (const i of meant(ix, v, ['person', 'org'])) for (const id of [ix.nodes[i].id, ...of(ix.nodes[i].id)]) if (ix.at.has(id)) set.add(ix.at.get(id)!)
      return (n, i) => (n.kind === 'person' || n.kind === 'org' ? Number(set.has(i)) : n.kind === 'place' || n.kind === 'topic' ? NO : Number(has(set, n)))
    })
  const times = (of: (n: Node) => Time | null) => {
    const tests = values.map(timeTest)
    return best(tests.map((t): Test => (n) => {
      const w = of(n)
      return w && t(w) ? YES : NO
    }))
  }
  const single = (v: string): Time | null => (v ? { a: v, b: v } : null)
  const amount = (of: (n: Node) => number | undefined) => each((v) => {
    const [, sign, n, unit] = /^([<>])([\d.]+)(\w+)$/.exec(v)!, by = { kb: 1e3, mb: 1e6, gb: 1e9, s: 1, min: 60, h: 3600 }[unit.toLowerCase()] ?? 1
    return (x) => {
      const y = of(x)
      return y === undefined ? NO : Number(sign === '<' ? y < Number(n) * by : y > Number(n) * by)
    }
  })

  switch (key) {
    case 'kind': return each((v) => (n) => Number(isKind(n, v as SearchKind)))
    case 'format': return (n) => Number(!!n.media && values.map((v) => v.toLowerCase()).includes(formatOf(n.media)))
    case 'is': return each((v) => {
      const core = getRoots(doc).core
      if (v === 'core') return (n) => Number(n.kind === 'person' ? core.has(n.id) : n.kind !== 'org' && n.next.some((b, k) => !(k % 2) && core.has(ix.nodes[b].id)))
      if (v === 'unassigned') return (n) => Number(!!n.media && !shown(n.media).some((id) => ['person', 'org'].includes(ix.nodes[ix.at.get(id) ?? -1]?.kind)))
      return () => NO
    })
    case 'with': return each((v) => {
      const [name, nick] = v.split('='), set = meant(ix, name), who = ids(set)
      return (n) => {
        if (!n.media) return Number(has(set, n))
        if (nick) return Number(n.media.links.some((l) => who.has(resolveWho(doc, l.thing)) && l.as && fold(nickOf(doc, l.thing, l.as)?.name ?? '') === fold(nick)))
        return Number(shown(n.media).some((id) => who.has(id)))
      }
    })
    case 'made': return each((v) => {
      const who = ids(meant(ix, v, ['person', 'org']))
      return (n) => Number(n.media ? makers(n.media).some((id) => who.has(id)) : !!n.fact && who.has(n.fact.by))
    })
    case 'about': case 'only': return each((v) => {
      const set = meant(ix, v), who = ids(set)
      return (n, i) => (set.has(i) ? YES : has(set, n) ? 0.9 : Number(key === 'about' && !!n.fact && who.has(n.fact.by)) * 0.8)
    })
    case 'family': return circle((id) => familyMembers(doc, id))
    case 'links': return circle((id) => linksOf(doc, id).map((l) => (l.from === id ? l.to : l.from)))
    case 'rel': return each((v) => {
      const cutAt = v.indexOf('='), plain = (s: string) => fold(s).replace(/^(?:ist|war|is|was) /, '').trim(), name = plain(v.slice(0, cutAt)), set = new Map<number, number>()
      for (const t of meant(ix, v.slice(cutAt + 1)))
        for (const l of linksOf(doc, ix.nodes[t].id)) {
          const other = l.from === ix.nodes[t].id ? l.to : l.from, c = categoryOf(doc, l.category)
          // read from the other one's side
          const forth = !c.directed || l.dir === 'both' || (l.from === other) === (l.dir !== 'ba'), r = c.reverse && categoryOf(doc, c.reverse.id), says = forth ? c : r
          if (!says || ![says.name, says.namePast, ...Object.values(textsOf(doc, says.name)), ...Object.values(textsOf(doc, says.namePast))].some((x) => x && plain(x) === name)) continue
          const i = ix.at.get(other)
          if (i !== undefined) set.set(i, Math.max(set.get(i) ?? 0, linkEnded(l) ? 0.8 : YES))
        }
      return (_, i) => set.get(i) ?? NO
    })
    case 'name': case 'first': case 'last': return each((v) => {
      const fits = nameTest(v), part = key === 'first' ? 'givenName' : 'familyName'
      return (n) => {
        if (key !== 'name') return Number(n.kind === 'person' && propsOf(n.t, part).some(([, p]) => fits(fold(propValue(p).trim()))))
        return Number(!!n.names[0] && fits(n.names[0]))
      }
    })
    case 'in': case 'lives': return each((v) => placeTest(doc, ix, v, key === 'lives', at, world))
    case 'near': return each((v) => {
      const { place, sign, metres } = nearOf(v), center = place === 'me' ? world?.me : centerOf(doc, ix, place, world)
      if (!center) return () => NO
      return (n) => {
        const spots = spotsOf(doc, n, world)
        if (!spots.length) return NO
        const near = Math.min(...spots.map((s) => distance(center, s)))
        return Number(sign === '<' ? near <= metres : near > metres)
      }
    })
    case 'date': {
      const test = times(whenOf), any = values.map(timeTest)
      return (n, i) => {
        if (n.kind !== 'person' && n.kind !== 'org') return test(n, i)
        // where they lived then was looked at with the place
        if (beside) return YES
        return Number(propsOf(n.t, 'date').some(([, p]) => {
          const w = single(known(propValue(p)))
          return !!w && any.some((t) => t(w))
        }))
      }
    }
    case 'born': return times((n) => (n.kind === 'person' ? single(labelled(n.t, 'Geburtstag')) : n.kind === 'org' ? single(labelled(n.t, 'Gegründet')) : null))
    case 'died': return times((n) => (n.kind === 'person' ? single(labelled(n.t, 'Todestag')) : n.kind === 'org' ? single(labelled(n.t, 'Aufgelöst')) : null))
    case 'added': return times((n) => single(n.media ? iso(n.media.createdAt) : n.t?.get('createdAt') ? iso(n.t.get('createdAt') as number) : ''))
    case 'changed': return times((n) => single(n.media ? iso(n.media.updatedAt) : n.t?.get('updatedAt') ? iso(n.t.get('updatedAt') as number) : ''))
    case 'age': return each((v) => {
      const [, sign, a, b] = /^([<>]?)(\d+)(?:\.\.(\d+))?$/.exec(v)!
      return (n) => {
        const { y, m = 1, d = 1 } = n.kind === 'person' ? parseDateParts(labelled(n.t, 'Geburtstag')) : {}
        // 1604: the year is not known
        if (!y || y === 1604 || dateWithLabel(n.t, 'Todestag')) return NO
        const years = now.getFullYear() - y - Number(now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d))
        return Number(sign === '<' ? years < Number(a) : sign === '>' ? years > Number(a) : years >= Number(a) && years <= Number(b ?? a))
      }
    })
    case 'size': return amount((n) => n.media?.size)
    case 'length': return amount((n) => n.media?.props.seconds ?? n.media?.props.video?.seconds)
    case 'label': return each((v) => {
      const q = fold(v), all = orgCategories(doc), exact = all.filter((c) => [...Object.values(textsOf(doc, c.name)), c.label].some((x) => fold(x) === q))
      const which = new Set((exact.length ? exact : all.filter((c) => labelWords(doc, c).some((w) => w.startsWith(q)))).map((c) => c.id))
      const of = (t: YThing | undefined) => categoriesOf(doc, t).some((c) => which.has(c.id))
      return (n) => Number(n.media ? labelsOn(doc, n.media).some((l) => which.has(l.id)) || shown(n.media).some((id) => of(getThing(doc, id))) : !!n.t && of(n.t))
    })
    case 'color': return each((v) => {
      const hex = parseColor(v.startsWith('#') ? v : `#${v}`)
      return (n) => Number(!!hex && !!n.media && hasColor(n.media.props.colors, hex))
    })
    case 'area': return each((v) => {
      const which = new Set(areasCalled(doc, v)), has = (t: YThing | undefined) => areasOf(t).some((a) => which.has(a))
      return (n) => Number(n.media ? areasOfFile(n.media).some((a) => which.has(a)) : n.day ? n.day.who.some((id) => has(getThing(doc, id))) : has(n.t))
    })
    case 'sort': return () => YES
  }
}

// ---------------------------------------------------------------- places

const areaOf = (doc: Y.Doc, name: string) => {
  const id = placeCalled(doc, name)
  return id && isPlaceId(id) ? factPlace(doc, id) : undefined
}
function centerOf(doc: Y.Doc, ix: SearchIndex, name: string, world?: World): LngLat | undefined {
  for (const i of meant(ix, name, ['place', 'org'])) {
    const [at] = spotsOf(doc, ix.nodes[i], world)
    if (at) return at
  }
  const area = areaOf(doc, name)
  return area && world?.spot(area.parts)
}
/** Where something is, as far as this device knows. */
function spotsOf(doc: Y.Doc, n: Node, world?: World): LngLat[] {
  if (n.media) return [parseGeo(n.media.props.geo ?? '')].filter((x) => !!x)
  if (n.area) return [world?.spot(n.area.parts)].filter((x) => !!x)
  if (n.kind === 'place') {
    const p = placeInfo(doc, n.id, n.t)
    return [p.geo ?? (hasParts(p.parts) ? world?.spot(p.parts) : undefined)].filter((x) => !!x)
  }
  if (!n.t || n.fact || n.kind === 'topic' || n.kind === 'task') return []
  return fixedAddresses(n.t).flatMap(([, p]) => {
    if (addressTypeOf(doc, p.get('label')) === 'wish') return []
    const { geo, parts } = whereIs(doc, p)
    return geo ?? (hasParts(parts) ? world?.spot(parts) : undefined) ? [(geo ?? world!.spot(parts))!] : []
  })
}

function placeTest(doc: Y.Doc, ix: SearchIndex, name: string, lives: boolean, at: ((t: Time) => boolean)[], world?: World): Test {
  const area = areaOf(doc, name), things = meant(ix, name, ['place', 'org'])
  // a town and an organisation of the same name: the town
  const direct = new Set([...things].filter((i) => ix.nodes[i].kind === 'place' || !area).map((i) => ix.nodes[i].id))
  const there = (parts: AddressParts) => !!area && hasParts(parts) && matchesFacet(area.facet, area.parts, parts)
  const spot = (geo: LngLat | undefined) => !!geo && !!area && world?.within(area, geo) === true
  const inIt = (id: string): boolean => {
    if (direct.has(id)) return true
    if (isPlaceId(id)) return there(factPlace(doc, id)?.parts ?? {})
    const n = ix.nodes[ix.at.get(id) ?? -1]
    if (n?.kind !== 'place' || !n.t) return false
    const p = placeInfo(doc, id, n.t)
    return there(p.parts) || spot(p.geo)
  }
  return (n) => {
    if (n.media) {
      if (lives) return NO
      if (spot(parseGeo(n.media.props.geo ?? ''))) return YES
      return n.media.links.some((l) => inIt(asPlace(doc, resolveWho(doc, l.thing)))) ? YES : NO
    }
    if (n.fact) return lives ? NO : Number(idsIn(n.fact).some((id) => !mediaIn(id) && inIt(id)))
    if (n.kind === 'place') return lives ? NO : Number(inIt(n.id))
    if (!n.t || (lives && n.kind !== 'person')) return NO
    let top = 0
    for (const [, p] of fixedAddresses(n.t)) {
      const type = addressTypeOf(doc, p.get('label')), start = String(p.get('start') ?? ''), end = String(p.get('end') ?? '')
      if (type === 'wish' || (lives && (isPassing(type) || type === 'work'))) continue
      if (n.kind === 'person' && at.length) {
        const time = { a: known(start), b: known(end) || (type === 'visit' ? known(start) : '') }
        // nothing is known: it may have been then
        if ((time.a || time.b) && !at.some((t) => t(time))) continue
      } else if (lives && end && periodRange(start, end)[1] < thisMonth()) continue
      const { parts, place, geo } = whereIs(doc, p)
      if (!((place && direct.has(place.id)) || direct.has(String(p.get('org') ?? '')) || there(parts) || spot(geo))) continue
      top = Math.max(top, type === 'visit' ? 0.6 : end && !at.length ? 0.8 : YES)
    }
    return top
  }
}
const thisMonth = () => {
  const d = new Date()
  return periodRange(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, '')[0]
}

// ---------------------------------------------------------------- carried out

/** `s`: how well the words fit (`n`: how many there are), `f`: how well the conditions do. */
type Mark = { ok: boolean; s: number; n: number; f: number }
type Judge = (n: Node, i: number) => Mark
const OUT: Mark = { ok: false, s: 0, n: 0, f: 0 }

function judge(doc: Y.Doc, ix: SearchIndex, q: Query, o: RunOptions, at: ((t: Time) => boolean)[] = [], beside = false): Judge {
  if (isWord(q)) {
    const list = scores(ix, q.word, { exact: q.exact, inside: o.inside }), word = fold(q.word.trim())
    return (n, i) => {
      // a day of another year: the index only has the next and the last ones
      const s = i >= 0 ? list[i] : Math.max(n.text.includes(word) ? 0.6 : 0, ...n.next.map((b, k) => (k % 2 ? 0 : list[b] * 0.5)))
      return { ok: o.strict ? s >= CLOSE : s > 0, s, n: 1, f: 1 }
    }
  }
  if (isLeaf(q)) {
    const test = condition(doc, ix, q, at, beside, o)
    return (n, i) => {
      const f = test(n, i)
      return f ? { ok: true, s: 0, n: 0, f } : OUT
    }
  }
  if ('not' in q) {
    const inner = q.not, test = judge(doc, ix, inner, o)
    // a word that is only somewhere near does not rule anything out
    return (n, i) => {
      const x = test(n, i)
      return x.ok && (!x.n || x.s / x.n >= 0.4) ? OUT : { ok: true, s: 0, n: 0, f: 1 }
    }
  }
  if ('or' in q) {
    const all = q.or.map((x) => judge(doc, ix, x, o))
    return (n, i) => {
      let top = OUT, value = 0, others = 0
      for (const j of all) {
        const x = j(n, i), v = x.ok ? (x.n ? (x.s / x.n) * x.f : x.f) : 0
        if (v > value) {
          others = Math.max(others, value)
          value = v
          top = x
        } else others = Math.max(others, v)
      }
      // a second one that fits lifts it a little
      return top.ok && top.n ? { ...top, s: either(top.s / top.n, others * 0.2), n: 1 } : top
    }
  }
  const times = q.and.flatMap((x) => (isLeaf(x) && x.key === 'date' ? x.values.map(timeTest) : [])), places = q.and.some((x) => isLeaf(x) && (x.key === 'in' || x.key === 'lives'))
  const words = q.and.filter(isWord).map((x) => judge(doc, ix, x, o)), rest = q.and.filter((x) => !isWord(x)).map((x) => judge(doc, ix, x, o, times, places))
  return (n, i) => {
    let s = 0, count = 0, f = 0
    for (const j of rest) {
      const x = j(n, i)
      if (!x.ok) return OUT
      s += x.s
      count += x.n
      f += x.f
    }
    for (const j of words) {
      const x = j(n, i)
      if (o.strict && !x.ok) return OUT
      s += x.s
      count++
    }
    if (words.length && !s) return OUT
    return { ok: true, s, n: count, f: rest.length ? f / rest.length : 1 }
  }
}

/** Whether a single node fits, also one that is not in the index (`i`: -1). */
export function searchTest(doc: Y.Doc, ix: SearchIndex, q: Query, o: RunOptions = {}): (n: Node, i: number) => boolean {
  const test = judge(doc, ix, q, o)
  return (n, i) => test(n, i).ok
}

/** Everything that fits, without an order. */
export function runSearch(doc: Y.Doc, ix: SearchIndex, q: Query, o: RunOptions = {}): Hit[] {
  const test = judge(doc, ix, q, o), out: Hit[] = [], phrase = o.phrase && /\s/.test(o.phrase.trim()) ? fold(o.phrase.trim()) : ''
  ix.nodes.forEach((n, i) => {
    const x = test(n, i)
    if (!x.ok) return
    let s = x.n ? x.s / x.n : 1
    if (phrase) {
      if (n.names.some((name) => name === phrase)) s = 1
      else if (n.names.some((name) => name.startsWith(phrase))) s = Math.max(s, 0.95)
      else if (n.names.some((name) => name.includes(phrase)) || n.text.includes(phrase)) s = either(s, 0.3)
    }
    s *= 0.8 + 0.2 * x.f
    if (s >= LEAST * 0.5) out.push({ i, s })
  })
  return out
}

/** The order that is asked for in the search itself. */
export const sortOf = (q: Query): string | undefined => partsOf(q).flatMap((x) => (isLeaf(x) && x.key === 'sort' ? x.values : []))[0]

const timeOf = (n: Node) => {
  if (n.media) return sortTime(n.media)
  const w = whenOf(n), t = w && Date.parse((w.a || w.b).startsWith('--') ? '' : from(w.a || w.b))
  return t || (n.fact?.at ?? Number.NEGATIVE_INFINITY)
}
/** What it is sorted by; the name of a file is none. */
const nameOf = (n: Node) => (n.media ? (n.media.props.title ?? '') : (n.names[0] ?? n.text))
const stamp = (n: Node, key: 'createdAt' | 'updatedAt') => (n.media ? n.media[key] : ((n.t?.get(key) as number) ?? 0))
/** The best first; what fits equally well by its name, or the newest first. */
export function sorted(ix: SearchIndex, hits: Hit[], sort?: string, relevant?: (id: string) => number): Hit[] {
  const kept = new Map<number, number>()
  const time = (i: number) => {
    let t = kept.get(i)
    if (t === undefined) kept.set(i, (t = timeOf(ix.nodes[i])))
    return t
  }
  const byName = (a: Hit, b: Hit) => collator.compare(nameOf(ix.nodes[a.i]), nameOf(ix.nodes[b.i]))
  const byTime = (a: Hit, b: Hit) => (time(b.i) === time(a.i) ? 0 : time(b.i) > time(a.i) ? 1 : -1)
  const last = (i: number) => {
    const n = ix.nodes[i]
    return n.kind === 'person' ? fold(val(n.t, 'familyName')) || '~' : nameOf(n)
  }
  const by: Record<string, (a: Hit, b: Hit) => number> = {
    name: byName,
    last: (a, b) => collator.compare(last(a.i), last(b.i)) || byName(a, b),
    changed: (a, b) => stamp(ix.nodes[b.i], 'updatedAt') - stamp(ix.nodes[a.i], 'updatedAt'),
    added: (a, b) => stamp(ix.nodes[b.i], 'createdAt') - stamp(ix.nodes[a.i], 'createdAt'),
    relevant: (a, b) => (relevant ? relevant(ix.nodes[b.i].id) - relevant(ix.nodes[a.i].id) : 0) || byName(a, b),
    newest: byTime,
    oldest: (a, b) => byTime(b, a),
  }
  const timed = (n: Node) => n.kind === 'media' || n.kind === 'event' || n.kind === 'task' || n.kind === 'fact' || n.kind === 'day'
  return [...hits].sort((a, b) => (sort && by[sort] ? by[sort](a, b) : Math.round(b.s * 100) - Math.round(a.s * 100)) || (timed(ix.nodes[a.i]) && timed(ix.nodes[b.i]) ? byTime(a, b) : byName(a, b)))
}

/** The search of the rules and that of the AI together: the AI counts twice. */
export function together(rules: Hit[], ai: Hit[]): Hit[] {
  const out = new Map(rules.map((h) => [h.i, h.s / 3]))
  for (const h of ai) out.set(h.i, (out.get(h.i) ?? 0) + (h.s * 2) / 3)
  return [...out].map(([i, s]) => ({ i, s }))
}
