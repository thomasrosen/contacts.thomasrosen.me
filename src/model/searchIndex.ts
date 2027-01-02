import type * as Y from 'yjs'
import { addressText, type AddressParts } from './address'
import { addDays, eventPeople, eventPlace, liveEvents, monthOf } from './events'
import { asPlace, factPlace, factPlaceList, isPlaceId, placeIdOf, type FactPlace } from './factPlaces'
import { idsIn, liveFacts, mediaPage, type Fact } from './facts'
import { namesOf } from './fuzzy'
import { PLACE_FACETS } from './geoData'
import { isDocument, isNote, takenAt, type Media } from './media'
import { labelWords, labelsOn } from './mediaLabels'
import { docStamp, fixedAddresses, getThing, kindOf, linkEnded, linksOf, liveThings, propsOf, propValue, resolveWho, val } from './ops'
import { holidaysIn } from './ownHolidays'
import { MONTH_NAMES } from './period'
import { categoriesOf, linkedPlace, livePlaces, placeTitle, whereIs } from './places'
import { KIND, type YThing } from './schema'
import { dayText, specialDays, type DayKind } from './specialDays'
import { assigneesOf, eventsOfTask, liveTasks } from './tasks'
import { fold } from './text'
import { topicNames } from './topics'

/*
 * Everything the search knows, as nodes that are linked with each other: a fact with everybody it
 * names, a photo with everybody on it, a person with the town they live in. The links are ids and the
 * names are read when the index is made, so something that was renamed is found by its new name.
 *
 * How well a node fits a word is a number from 0 to 1 (`scores`):
 *   its own name     1 the whole name, 0.9 begins with it, 0.85 a word of it, 0.8 begins a word, 0.6 inside a word
 *   its own text     0.6 a word of it, 0.5 begins a word, 0.4 inside a word
 *   an ending more   0.75 in a name, 0.5 in a text ("gelbe" finds "gelb")
 *   typing mistakes  the same times how alike the words are (letters that are right / letters typed)
 *   linked with      half of what the linked one has by itself, a quarter one corner further on
 * What speaks for a node in several ways is put together as `either`: it rises, but never above 1.
 */

export type NodeKind = 'person' | 'org' | 'place' | 'event' | 'task' | 'fact' | 'topic' | 'media' | 'day'
export type Day = { start: string; kind: DayKind | 'holiday'; who: string[]; title: string; /** "36. Geburtstag" */ what: string; event?: string }
export type Node = {
  id: string
  kind: NodeKind
  /** folded; the first is what it is called */
  names: string[]
  /** folded: everything else that is known about it by itself */
  text: string
  /** the place in the list of nodes, and how close they are (0 to 1), one after the other */
  next: number[]
  t?: YThing
  media?: Media
  fact?: Fact
  /** a town, a street, a country: something that only stands in addresses */
  area?: FactPlace
  day?: Day
}
export type SearchIndex = {
  nodes: Node[]
  at: Map<string, number>
  files: Media[]
  /** every word there is, and in whose names and texts */
  words: string[]
  inNames: number[][]
  inTexts: number[][]
  /** scores by word, kept as long as the index */
  kept: Map<string, Float32Array>
}

const NAME = { whole: 1, begins: 0.9, word: 0.85, wordBegins: 0.8, stem: 0.75, inside: 0.6 }
const TEXT = { word: 0.6, wordBegins: 0.5, stem: 0.5, inside: 0.4 }
/** What is left of a score one link further on. */
const HOP = 0.5
/** An ended connection counts a little less. */
const ENDED = 0.8
/** Less than this is no find. */
export const LEAST = 0.2
/** At least this: in the thing itself, or the name of something it is directly linked with. */
export const CLOSE = 0.31
/** That people know each other says less than where they live or belong. */
const PEOPLE = 0.6
/** Words have to be this alike. */
const ALIKE = 0.75

/** Two reasons for the same thing: more than each alone, never more than 1. */
export const either = (a: number, b: number) => 1 - (1 - a) * (1 - b)

/** Texts are cut into words once, however often the index is made. */
const cut = new Map<string, string[]>()
function wordsOf(s: string) {
  let w = cut.get(s)
  if (!w) {
    if (cut.size > 200_000) cut.clear()
    cut.set(s, (w = [...new Set(s.split(/[^\p{L}\p{N}]+/u))].filter(Boolean)))
  }
  return w
}

// ---------------------------------------------------------------- the nodes

/** The keys of everything a node is made of. */
const KEYS = ['givenName', 'familyName', 'additionalName', 'nickname', 'name', 'note', 'email', 'tel', 'social', 'url', 'adr', 'geo', 'title', 'host', 'guest', 'partOf', 'orgCategory', 'label', 'labelPast', 'text', 'about', 'mention', 'date', 'role', 'legalForm', 'taxNo', 'day', 'shift', 'hidden', 'event', 'assignee']
const TEXTS = ['note', 'email', 'social', 'url', 'taxNo']

const digits = (s: string) => s.replace(/\D/g, '')

function docNodes(doc: Y.Doc) {
  const nodes: Node[] = [], at = new Map<string, number>(), places = new Map(livePlaces(doc).map((p) => [p.id, p]))
  const add = (n: Omit<Node, 'next' | 'names' | 'text'> & { names: string[]; text: (string | undefined)[] }) => {
    at.set(n.id, nodes.length)
    nodes.push({ ...n, names: [...new Set(n.names.map((x) => fold(x.trim())).filter(Boolean))], text: fold(n.text.filter(Boolean).join(' \n')), next: [] })
  }
  const adrText = (t: YThing) => fixedAddresses(t).flatMap(([, p]) => [propValue(p), addressText('', whereIs(doc, p).parts)])
  for (const kind of [KIND.person, KIND.org])
    for (const [id, t] of liveThings(doc, kind))
      add({
        id, kind, t,
        names: namesOf(t),
        text: [
          ...TEXTS.flatMap((k) => propsOf(t, k).map(([, p]) => propValue(p))),
          ...propsOf(t, 'tel').flatMap(([, p]) => [propValue(p), digits(propValue(p))]),
          ...adrText(t),
          ...categoriesOf(doc, t).flatMap((c) => labelWords(doc, c)),
          ...linksOf(doc, id).flatMap((l) => propsOf(l.t, 'role').map(([, p]) => propValue(p))),
        ],
      })
  for (const p of places.values()) add({ id: p.id, kind: 'place', t: p.t, names: [p.name, placeTitle(p)], text: [addressText('', p.parts), ...propsOf(p.t, 'note').map(([, x]) => propValue(x)), ...categoriesOf(doc, p.t).map((c) => c.label)] })
  for (const p of factPlaceList(doc)) if (p.uses) add({ id: p.id, kind: 'place', area: p, names: [p.name], text: [] })
  for (const e of liveEvents(doc)) add({ id: e.id, kind: 'event', t: e.t, names: [e.title], text: [monthOf(e), eventPlace(e.t), ...adrText(e.t), ...propsOf(e.t, 'note').map(([, p]) => propValue(p))] })
  for (const x of liveTasks(doc)) add({ id: x.id, kind: 'task', t: x.t, names: [x.title], text: [...propsOf(x.t, 'note').map(([, p]) => propValue(p)), ...categoriesOf(doc, x.t).flatMap((c) => labelWords(doc, c))] })
  for (const [id, t] of liveThings(doc, KIND.topic)) add({ id, kind: 'topic', t, names: topicNames(t), text: propsOf(t, 'note').map(([, p]) => propValue(p)) })
  for (const f of liveFacts(doc)) add({ id: f.id, kind: 'fact', t: f.t, fact: f, names: [], text: [f.text] })
  const today = new Date().toISOString().slice(0, 10)
  for (const d of specialDays(doc)) add({ id: `day:${d.id}`, kind: 'day', day: d, names: [], text: [d.title, dayText(doc, d.what)] })
  for (const h of holidaysIn(doc, addDays(today, -365), addDays(today, 365))) if (!h.event) add({ id: `day:${h.id}`, kind: 'day', day: { start: h.date, kind: 'holiday', who: [], title: h.name, what: '' }, names: [h.name], text: [] })

  const link = (a: number, id: string, w = 1) => {
    let b = at.get(id)
    // a town nobody has an address in
    if (b === undefined && isPlaceId(id)) {
      const area = factPlace(doc, id)
      if (area) add({ id, kind: 'place', area, names: [area.name], text: [] })
      b = at.get(id)
    }
    if (b === undefined || a === b) return
    nodes[a].next.push(b, w)
    nodes[b].next.push(a, w)
  }
  const linkPlaces = (a: number, t: YThing) => {
    for (const [, p] of fixedAddresses(t)) {
      const place = linkedPlace(doc, p), w = String(p.get('end') ?? '') ? ENDED : 1
      if (place) link(a, place.id, w)
      if (p.get('org')) link(a, resolveWho(doc, p.get('org')), w)
      linkParts(a, whereIs(doc, p).parts, w)
    }
  }
  const linkParts = (a: number, parts: AddressParts, w = 1) => {
    for (const facet of PLACE_FACETS) {
      const id = placeIdOf(facet, parts)
      if (at.has(id)) link(a, id, w)
    }
  }
  for (let a = 0, n = nodes.length; a < n; a++) {
    const { id, kind, t, fact, day } = nodes[a]
    if (kind === 'person' || kind === 'org') {
      for (const l of linksOf(doc, id)) if (l.from === id) link(a, l.to, (linkEnded(l) ? ENDED : 1) * (kind === 'person' && kindOf(getThing(doc, l.to)) === KIND.person ? PEOPLE : 1))
      linkPlaces(a, t!)
    } else if (kind === 'event') {
      for (const role of ['host', 'guest'] as const) for (const p of eventPeople(doc, t!, role)) link(a, p.id)
      if (val(t, 'partOf')) link(a, val(t, 'partOf'))
      linkPlaces(a, t!)
    } else if (kind === 'task') {
      for (const p of assigneesOf(doc, t!)) link(a, p.id)
      for (const e of eventsOfTask(doc, t!)) link(a, e.id)
      if (val(t, 'partOf')) link(a, val(t, 'partOf'))
    } else if (kind === 'fact') for (const x of new Set(idsIn(fact!))) link(a, x)
    else if (kind === 'day') for (const x of day!.who) link(a, x)
    else if (kind === 'place' && t) linkParts(a, places.get(id)!.parts)
  }
  return { nodes, at }
}

const files = new WeakMap<Media, { labels: string; names: string[]; text: string }>()
function aboutFile(doc: Y.Doc, m: Media) {
  const on = labelsOn(doc, m), labels = on.map((l) => l.name).join(), before = files.get(m)
  if (before?.labels === labels) return { names: before.names, text: before.text }
  const [y, mo] = takenAt(m).split('-'), name = m.name.replace(/\.[a-z0-9]{1,5}$/i, '')
  // what a camera calls it is no name
  const names = [m.props.title ?? '', ...(isDocument(m) && !isNote(m) ? [name] : [])].map((x) => fold(x.trim())).filter(Boolean)
  const text = fold([m.name, m.props.camera?.model, m.props.camera?.make, y, mo && MONTH_NAMES[Number(mo) - 1], ...on.flatMap((l) => labelWords(doc, l))].filter(Boolean).join(' \n'))
  files.set(m, { labels, names, text })
  return { names, text }
}

/** Whom and what a file is linked with: on it, made by, a note on it. */
function mediaLinks(doc: Y.Doc, m: Media): string[] {
  const on = m.props.noteOf, t = on ? getThing(doc, on) : undefined
  const ends = t && kindOf(t) === KIND.link ? [val(t, 'from'), val(t, 'to')] : on ? [on] : []
  return [...new Set([...m.links.map((l) => l.thing), ...(m.props.madeBy ?? []), ...ends].map((id) => asPlace(doc, resolveWho(doc, id))))].filter(Boolean)
}

/** The library: which files there are, and what changes when any of them does. */
export type Files = { list: Media[]; stamp: unknown }
const NO_FILES: Files = { list: [], stamp: '' }

const indexes = new WeakMap<Y.Doc, { stamp: string; files: unknown; index: SearchIndex }>()

/** The index as things are now; made again when something changed. */
export function searchIndex(doc: Y.Doc, library: Files = NO_FILES): SearchIndex {
  const stamp = `${docStamp(doc, { keys: KEYS, links: true })}|${new Date().toDateString()}`, before = indexes.get(doc)
  if (before?.stamp === stamp && before.files === library.stamp) return before.index
  const { nodes, at } = docNodes(doc)
  for (const m of library.list) {
    const id = mediaPage(m.id)
    at.set(id, nodes.length)
    nodes.push({ id, kind: 'media', media: m, ...aboutFile(doc, m), next: [] })
  }
  for (const m of library.list) {
    const a = at.get(mediaPage(m.id))!
    for (const id of [...mediaLinks(doc, m), ...(m.props.comment ? [mediaPage(m.props.comment.on), m.props.comment.on] : []), ...(m.props.transcriptOf ? [mediaPage(m.props.transcriptOf)] : [])]) {
      const b = at.get(id)
      if (b !== undefined && b !== a) {
        nodes[a].next.push(b, 1)
        nodes[b].next.push(a, 1)
      }
    }
  }
  const byWord = new Map<string, number>(), words: string[] = [], inNames: number[][] = [], inTexts: number[][] = []
  const put = (list: number[][], w: string, n: number) => {
    let i = byWord.get(w)
    if (i === undefined) {
      byWord.set(w, (i = words.length))
      words.push(w)
      inNames.push([])
      inTexts.push([])
    }
    if (list[i].at(-1) !== n) list[i].push(n)
  }
  nodes.forEach((n, i) => {
    for (const x of n.names) for (const w of wordsOf(x)) put(inNames, w, i)
    for (const w of wordsOf(n.text)) put(inTexts, w, i)
  })
  const index = { nodes, at, files: library.list, words, inNames, inTexts, kept: new Map() }
  indexes.set(doc, { stamp, files: library.stamp, index })
  return index
}

// ---------------------------------------------------------------- how well a word fits

/** How many letters of `a` have to change until `b` begins with it (swapped neighbours count as one), as how alike they are: 0 to 1. */
export function alikeness(a: string, b: string): number {
  const max = Math.floor(a.length * (1 - ALIKE))
  if (!max || b.length < a.length - max) return 0
  let before: number[] = [], last = Array.from({ length: Math.min(b.length, a.length + max) + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    let least = i
    for (let j = 1; j < last.length; j++) {
      let d = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d = Math.min(d, before[j - 2] + 1)
      row.push(d)
      if (d < least) least = d
    }
    if (least > max) return 0
    before = last
    last = row
  }
  return 1 - Math.min(...last) / a.length
}

/** How well names fit what was typed as a whole. */
function wholeName(names: string[], q: string): number {
  let best = 0
  for (const n of names) best = Math.max(best, n === q ? NAME.whole : n.startsWith(q) ? NAME.begins : 0)
  return best
}

/** What only the device knows about files: which have a word (folded) in what is written, said or to be seen in them, 0 to 1. */
export type Inside = (word: string, exact: boolean, files: Media[]) => Map<string, number>

/** What each node has by itself for a word or a phrase (folded). */
function own(ix: SearchIndex, q: string, exact: boolean, inside?: Inside): Float32Array {
  const out = new Float32Array(ix.nodes.length)
  const see = (i: number, s: number) => {
    if (s > out[i]) out[i] = s
  }
  const phone = /^\+?[\d ()/-]{5,}$/.test(q) ? digits(q).replace(/^0+/, '') : ''
  if (exact || phone || /[^\p{L}\p{N}]/u.test(q)) {
    const word = phone || q, edge = new RegExp(`(?<![\\p{L}\\p{N}])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u')
    ix.nodes.forEach((n, i) => {
      if (n.names.some((x) => x.includes(word))) see(i, wholeName(n.names, word) || (n.names.some((x) => edge.test(x)) ? NAME.word : exact ? 0 : NAME.inside))
      if (n.text.includes(word)) see(i, edge.test(n.text) ? TEXT.word : exact ? 0 : TEXT.inside)
    })
  } else {
    const guess = q.length > 3 && !/^\d+$/.test(q)
    ix.words.forEach((w, k) => {
      const how = w === q ? 'word' : w.startsWith(q) ? 'wordBegins' : w.length > 3 && q.length - w.length < 3 && q.startsWith(w) ? 'stem' : q.length > 2 && w.includes(q) ? 'inside' : null
      const alike = how || !guess ? 0 : alikeness(q, w)
      if (!how && !alike) return
      for (const i of ix.inNames[k]) see(i, how ? Math.max(NAME[how], wholeName(ix.nodes[i].names, q)) : alike * NAME.wordBegins)
      const inText = how ? TEXT[how] : q.length > 4 ? alike * TEXT.inside : 0
      if (inText) for (const i of ix.inTexts[k]) see(i, inText)
    })
  }
  for (const [id, s] of inside?.(q, exact, ix.files) ?? []) {
    const i = ix.at.get(mediaPage(id))
    if (i !== undefined) see(i, s)
  }
  return out
}

/** Where a lot meets (a town of hundreds), it says little that two are linked with it. */
const passes = (n: Node) => 1 / (1 + Math.max(0, Math.log10(n.next.length / 20)))

/** How well every node fits a word or a phrase, by itself and by what it is linked with. */
export function scores(ix: SearchIndex, typed: string, { exact = false, inside }: { exact?: boolean; inside?: Inside } = {}): Float32Array {
  const q = fold(typed.trim()), key = `${exact ? '"' : ''}${q}`, before = ix.kept.get(key)
  if (before) return before
  const mine = own(ix, q, exact, inside), near = new Float32Array(mine.length), far = new Float32Array(mine.length)
  for (let i = 0; i < mine.length; i++) {
    if (!mine[i]) continue
    const { next } = ix.nodes[i]
    for (let k = 0; k < next.length; k += 2) {
      const b = next[k], s = mine[i] * HOP * next[k + 1]
      if (s > near[b]) near[b] = s
    }
  }
  for (let b = 0; b < near.length; b++) {
    if (!near[b]) continue
    const s = near[b] * HOP * passes(ix.nodes[b])
    if (s < LEAST) continue
    const { next } = ix.nodes[b]
    for (let k = 0; k < next.length; k += 2) if (s * next[k + 1] > far[next[k]]) far[next[k]] = s * next[k + 1]
  }
  const out = new Float32Array(mine.length)
  for (let i = 0; i < out.length; i++) {
    // the way back to itself is no other reason, nor is the same word reached over a detour
    const away = mine[i] ? Math.max(0, far[i] - mine[i] * HOP * HOP) : far[i], s = either(mine[i], Math.max(near[i], away))
    out[i] = s < LEAST ? 0 : s
  }
  // typed letter by letter: the last ones are enough
  if (ix.kept.size > 60) ix.kept.clear()
  ix.kept.set(key, out)
  return out
}
