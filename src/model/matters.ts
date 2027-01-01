import type * as Y from 'yjs'
import { tieOf } from './closest'
import { endOf, eventPeople, eventPlace, eventsOf, liveEvents, span, type EventInfo } from './events'
import { idsIn, liveFacts, mediaIn, mediaPage, type Fact } from './facts'
import { sortTime, takenAt, type Media } from './media'
import { collator, dateVal, dateWithLabel, getThing, kindOf, linksOf, liveThings, memoDoc, resolveWho } from './ops'
import { daysInMonth, parseDateParts } from './period'
import { files, usedBy } from './relevance'
import { KIND } from './schema'
import { specialDays } from './specialDays'
import { liveTasks, responsibleFor, dueBy, eventsOfTask } from './tasks'
import { fold } from './text'
import { otherEnd, togetherWith, type Together } from './together'
import { stem, topicNames } from './topics'

/*
 * What matters to somebody right now. Every list that is sorted by relevance asks here, so that it begins with
 * whom or what they most probably want to look up. Four things count, the first ones most:
 *
 * - now: who and what is part of something that is close, soon or just over: events, tasks, birthdays, facts with a
 *   date, photos just taken together, somebody just met
 * - lately: what one opened, added, changed or wrote about in the last days
 * - close: partner, best friends, friends, parents; organisations one is in; what one shares with them. To be family
 *   alone says little, and work on the family tree is no interest in everybody in it
 * - habit: how often one opens something. Changes count far less than looking
 *
 * Texts (documents, notes, recipes, transcripts) pass a little of it on to whom and what they name, and get a little from
 * them: whom a note of yesterday mentions, and the notes that mention whom one meets tomorrow. Only this one step: after
 * two or three everything leads to everything.
 *
 * Nothing of it is stored. What is the same for all is worked out once and kept until something changes.
 */

const DAY = 86_400_000
/** What the four say at most. */
const NOW = 3, LATELY = 1.5, CLOSE = 2, HABIT = 1
/** After so many days only a third is left. */
const AHEAD = 12, BACK = 8
/** Of those who died little is left but the days that remember them. */
const DEAD = 0.3

const fades = (days: number, by: number) => Math.exp(-Math.max(0, days) / by)
/** Several reasons together are more than one, but never more than 1. */
const both = (a: number, b: number) => 1 - (1 - a) * (1 - b)
/** One of a hundred guests, or of a hundred entries that were imported at once, says less than one of five. */
const among = (n: number) => Math.min(1, Math.sqrt(10 / Math.max(1, n)))
/** The same of names in a text, and of texts that name the same: two or three are meant, fifty are a list. */
const few = (n: number) => Math.min(1, Math.sqrt(3 / Math.max(1, n)))
/** How much a text passes on to those it names, and they to it. */
const NAMES = 0.5, NAMED = 0.3

/** The first and the last moment of a stored date; without a year the next time it comes round. */
function spanOf(s: string, now: number): [number, number] | null {
  const { y, m, d } = parseDateParts(s)
  if (!y && !(m && d)) return null
  const year = y ?? new Date(now).getFullYear()
  const ends = (x: number): [number, number] => [new Date(x, (m ?? 1) - 1, d ?? 1).getTime(), new Date(x, (m ?? 12) - 1, (d ?? daysInMonth(m ?? 12, x)) + 1).getTime()]
  return y || ends(year)[1] > now ? ends(year) : ends(year + 1)
}
/** 1: now, 0: far away. The shorter the time that is meant, the more it says. */
function nearness(from: number, to: number, now: number, ahead = AHEAD, back = BACK) {
  const wide = Math.max(0.3, 1 / (1 + (to - from) / DAY / 180))
  return wide * (now < from ? fades((from - now) / DAY, ahead) : 0.9 * fades((now - to) / DAY, back) + (now < to ? 0.1 : 0))
}
/** The same of stored dates. */
function closeness(start: string, end: string, now: number): number {
  const a = start ? spanOf(start, now) : null, b = end ? spanOf(end, now) : null
  // "seit 2021" says nothing about now, "bis März" is close when that is over
  const from = a?.[0] ?? b?.[0], to = b?.[1] ?? (a && a[0] > now ? a[1] : undefined)
  return from === undefined || to === undefined ? 0 : nearness(from, to, now, 30)
}

/** An event that is close, and who is there. */
type Soon = { people: Set<string>; near: number }
type Now = {
  at: number
  /** the events of `me` */
  events: Soon[]
  near: Map<string, number>
  lately: Map<string, number>
  /** birthdays and other days that come round: how much they say depends on whose they are */
  days: Map<string, number>
  together: Map<string, Together>
  /** whom and what a text names, and how many texts name somebody */
  named: Map<string, string[]>
  texts: Map<string, number>
  /** how many of a kind were added on a day */
  added: Map<string, number>
}

const eventNear = (e: EventInfo, now: number) => {
  const a = span(e.start) ?? span(e.end), b = span(endOf(e)) ?? a
  return a && b ? nearness(a[0].getTime(), b[1].getTime(), now) : 0
}
const peopleAt = (doc: Y.Doc, e: EventInfo) => new Set((['host', 'guest'] as const).flatMap((r) => eventPeople(doc, e.t, r).map((p) => p.id)))
const addedOn = (kind: string, at: number) => `${kind}:${Math.floor(at / DAY)}`

function work(doc: Y.Doc, me: string, at: number): Now {
  const near = new Map<string, number>(), lately = new Map<string, number>(), days = new Map<string, number>(), added = new Map<string, number>()
  const up = (map: Map<string, number>, id: string, n: number) => void (id && n > 0.01 && map.set(id, both(map.get(id) ?? 0, n)))
  const events: Soon[] = []
  const topics = liveThings(doc, KIND.topic).map(([id, t]) => [id, topicNames(t).map((n) => fold(n).split(/[ -]/).map(stem))] as const)
  for (const e of liveEvents(doc)) {
    const close = eventNear(e, at)
    if (close < 0.02) continue
    const people = peopleAt(doc, e), mine = people.has(me), n = close * (mine ? 1 : 0.6)
    if (mine) events.push({ people, near: close })
    up(near, e.id, n)
    for (const id of people) up(near, id, n * among(people.size))
    up(near, resolveWho(doc, eventPlace(e.t)), n * 0.7)
    const words = new Set(e.title.split(/[^\p{L}\p{N}]+/u).filter(Boolean).map(stem))
    if (words.size) for (const [id, names] of topics) if (names.some((n) => n.every((w) => words.has(w)))) up(near, id, n * 0.7)
  }
  for (const task of liveTasks(doc)) {
    const due = task.done ? null : dueBy(task)
    if (due === null) continue
    // what should be done already does not get less urgent
    const n = at > due ? 0.9 : nearness(due - DAY, due, at), who = responsibleFor(doc, task), mine = !who.length || who.includes(me)
    up(near, task.id, n * (mine ? 1 : 0.5))
    for (const id of who) up(near, id, n * 0.6)
    for (const e of eventsOfTask(doc, task.t)) up(near, e.id, n * 0.5)
  }
  for (const day of specialDays(doc, new Date(at))) {
    const s = span(day.start), says = day.kind === 'birthday' ? 1 : day.kind === 'anniversary' ? 0.7 : 0.4
    if (s) for (const id of day.who) days.set(id, Math.max(days.get(id) ?? 0, says * nearness(s[0].getTime(), s[1].getTime(), at, 7, 3)))
  }
  for (const f of liveFacts(doc)) {
    const close = 0.6 * closeness(f.start, f.end, at), ids = new Set(idsIn(f))
    for (const id of ids) {
      up(near, id, close * among(ids.size))
      if (f.by === me) lately.set(id, Math.max(lately.get(id) ?? 0, 0.5 * fades((at - f.at) / DAY, 4)))
    }
  }
  // who was just met
  for (const l of linksOf(doc, me)) {
    const start = dateVal(l.t, 'start'), s = parseDateParts(start).m ? span(start) : null
    if (s && s[0].getTime() <= at) up(near, otherEnd(l, me), 0.5 * fades((at - s[1].getTime()) / DAY, 30))
  }
  // who is on the newest pictures; what has no date was only added
  const pictured = new Map<string, number>()
  for (const m of files.live()) {
    const ago = (at - sortTime(m)) / DAY
    if (ago > 30) break
    const ids = new Set(m.links.map((l) => resolveWho(doc, l.thing))), taken = !!takenAt(m), n = (taken ? 0.6 * fades(ago, BACK) : 0.3 * fades(ago, 4)) * among(ids.size)
    for (const id of ids) {
      const map = taken ? pictured : lately
      map.set(id, Math.max(map.get(id) ?? 0, n))
    }
  }
  for (const [id, n] of pictured) up(near, id, n)
  // whom and what a text names that one opened or wrote in the last days
  const named = files.named(doc), texts = new Map<string, number>(), used = usedBy(doc, me)
  for (const [id, all] of named) {
    const ids = all.filter((x) => x !== me), m = files.one(id), last = used(id).at
    named.set(id, ids)
    const written = m && resolveWho(doc, m.createdBy) === me ? fades((at - m.createdAt) / DAY, 3) : 0
    const fresh = NAMES * Math.max(last ? fades((at - last) / DAY, 3) : 0, written) * few(ids.length)
    for (const x of ids) {
      texts.set(x, (texts.get(x) ?? 0) + 1)
      up(lately, x, fresh)
    }
  }
  for (const [, t] of liveThings(doc)) {
    const key = addedOn(kindOf(t), (t.get('createdAt') as number) ?? 0)
    added.set(key, (added.get(key) ?? 0) + 1)
  }
  return { at, events, near, lately, days, added, named, texts, together: togetherWith(doc, me, files.with(doc, me)) }
}

const KEYS = ['title', 'text', 'about', 'mention', 'stance', 'date', 'host', 'guest', 'partOf', 'adr', 'label', 'labelPast', 'name', 'categoryType', 'role', 'assignee', 'event', 'done']
/** The same for some minutes, unless something in the address book changes: nothing jumps while one reads. */
const KEEP = 10 * 60_000
function nowOf(doc: Y.Doc, me: string): Now {
  const kept = memoDoc(doc, `matters:${me}`, { keys: KEYS, links: true }, () => ({ key: '', now: null as Now | null }))
  const at = Date.now(), key = `${Math.floor(at / KEEP)}:${files.live().length > 0}:${files.state()}`
  if (!kept.now || kept.key !== key) Object.assign(kept, { key, now: work(doc, me, at) })
  return kept.now!
}

export type Matters = {
  /** How much somebody or something matters now: a person, an organisation, an event, a file … 0: not at all. */
  of: (id: string) => number
  /** The same of a fact; `page`: whose page it stands on, that it names them says nothing there. */
  fact: (f: Fact, page?: string) => number
  /** how close their birthday is, 0 to 1 */
  birthday: (id: string) => number
  events: Soon[]
  at: number
}

/** What matters to `me` now. For a whole list ask once and keep it: what was asked is not worked out again. */
export function matters(doc: Y.Doc, me: string): Matters {
  const now = nowOf(doc, me), used = usedBy(doc, me), known = new Map<string, number>()
  const closes = new Map<string, number>()
  let facts: Map<string, Fact> | undefined
  const ago = (at: number) => (now.at - at) / DAY

  function close(id: string): number {
    let n = closes.get(id)
    if (n === undefined) closes.set(id, (n = tieOf(doc, me, id, now.together.get(id))))
    return n
  }
  /** What is coming up with somebody or something. A birthday says more the closer they are. */
  const near = (id: string) => both(now.near.get(id) ?? 0, now.days.has(id) ? now.days.get(id)! * (0.2 + 0.8 * Math.min(1, close(id))) : 0)
  function file(id: string, m: Media | undefined): number {
    const ids = now.named.get(id) ?? [], named = NAMED * few(ids.length) * Math.max(0, ...ids.map((x) => near(x) * few(now.texts.get(x) ?? 1)))
    const page = mediaPage(id), soon = [now.near.get(id) ?? 0, now.near.get(page) ?? 0, named].reduce(both), lately = [now.lately.get(id) ?? 0, now.lately.get(page) ?? 0].reduce(both)
    const { views, changes, at } = used(id), habit = views + Math.sqrt(changes)
    const taken = m && takenAt(m) ? 0.5 * fades(ago(sortTime(m)), BACK) : 0, added = m && m.createdBy && resolveWho(doc, m.createdBy) === me ? 0.3 * fades(ago(m.createdAt), 4) : 0
    return NOW * both(taken, soon) + LATELY * [at ? fades(ago(at), 3) : 0, added, lately].reduce(both) + HABIT * (habit / (habit + 25))
  }
  function fact(f: Fact, page = ''): number {
    const ids = [...new Set(idsIn(f))].filter((id) => id !== page && id !== me)
    return NOW * closeness(f.start, f.end, now.at) + 0.6 * Math.max(0, ...ids.map(of)) + 0.5 * fades(ago(f.at), 14)
  }
  function score(id: string): number {
    const t = getThing(doc, id)
    if (!t) return file(mediaIn(id) || id, files.one(mediaIn(id) || id))
    const kind = kindOf(t)
    if (kind === KIND.fact) {
      facts ??= new Map(liveFacts(doc).map((f) => [f.id, f]))
      const f = facts.get(id)
      return f ? fact(f) : 0
    }
    const { views, changes, at } = used(id), habit = views + Math.sqrt(changes)
    const created = (t.get('createdAt') as number) ?? 0, mine = resolveWho(doc, String(t.get('createdBy') ?? '')) === me
    const updated = resolveWho(doc, String(t.get('updatedBy') ?? '')) === me ? ((t.get('updatedAt') as number) ?? 0) : 0
    const lately = [
      at ? fades(ago(at), 3) : 0,
      mine ? 0.5 * fades(ago(created), 5) * among(now.added.get(addedOn(kind, created)) ?? 1) : 0,
      updated ? 0.2 * fades(ago(updated), 3) : 0,
      now.lately.get(id) ?? 0,
    ].reduce(both)
    const tie = kind === KIND.person || kind === KIND.org ? close(id) : 0
    const gone = (kind === KIND.person && dateWithLabel(t, 'Todestag')) || (kind === KIND.org && dateWithLabel(t, 'Aufgelöst')) ? DEAD : 1
    return NOW * near(id) + LATELY * lately + gone * (CLOSE * tie + HABIT * (habit / (habit + 25)))
  }
  function of(id: string): number {
    let n = known.get(id)
    if (n !== undefined) return n
    // whatever leads back here adds nothing
    known.set(id, 0)
    known.set(id, (n = score(id)))
    return n
  }
  return { of, fact, birthday: (id) => now.days.get(id) ?? 0, events: now.events, at: now.at }
}

/** The events somebody has in these days, and who else is there. */
export const soonOf = (doc: Y.Doc, who: string, now: number): Soon[] =>
  eventsOf(doc, who).flatMap(({ event }) => {
    const near = eventNear(event, now)
    return near < 0.05 ? [] : [{ near, people: peopleAt(doc, event) }]
  })

/** What matters most to `me` first; the same much: by name. */
export function byMatter<T>(doc: Y.Doc, me: string, list: T[], id: (x: T) => string, name: (x: T) => string): T[] {
  const { of } = matters(doc, me)
  return list
    .map((x) => ({ x, n: of(id(x)), name: name(x) }))
    .sort((a, b) => b.n - a.n || collator.compare(a.name, b.name))
    .map(({ x }) => x)
}

/** The people somebody most probably means, without themselves. */
export const likelyPeople = (doc: Y.Doc, me: string, n: number, not: ReadonlySet<string> = new Set()): string[] => {
  const { of } = matters(doc, me)
  return liveThings(doc, KIND.person)
    .flatMap(([id]) => (id === me || not.has(id) ? [] : [{ id, n: of(id) }]))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n)
    .slice(0, n)
    .map((x) => x.id)
}
