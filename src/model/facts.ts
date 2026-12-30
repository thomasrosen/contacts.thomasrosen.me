import { locale, tr } from '../i18n'
import type * as Y from 'yjs'
import { addToEvent, createEvent, daysBetween, isFullDate, splitWhen } from './events'
import { dateName, dateSub, factDate, isDateId, occasionsIn, onSameDay, whenLinked, type FactDate } from './factDates'
import { knownNames } from './factNames'
import { asPlace, factPlace, hasAddressAt, isPlaceId, placeCalled, placeIdOf, type FactPlace } from './factPlaces'
import { POSSESSIVE, readFact, type Reading, type ReadMention, type ReadOptions, type Span, type Stance, type Tag } from './factRead'
import type { End, NameKind, Relation, RelationKind } from './factRelations'
import type { Token } from './token'
import { familyMembers, kinName, relationOf } from './kinship'
import { addLink, addProp, createThing, nextTo, dateVal, dateWithLabel, displayName, getThing, isDeleted, kindOf, linksBetween, liveCategories, liveThings, memoDoc, propsOf, propValue, removeProp, resolveWho, setDate, setProp, setVal, UNSET_CATEGORY, val, type CategoryInfo } from './ops'
import { readWhen, whenText, type When } from './factWhen'
import { createPlace, placeInfo, placeTitle } from './places'
import { KIND, type YThing } from './schema'
import { addSource } from './sources'
import { fold } from './text'
import { stem, topicFor } from './topics'
import { relevance } from './relevance'
import { matching } from './searchMatch'

/*
 * Facts: what is known about somebody or something, as plain sentences ("Thomas mag Marmelade").
 *
 * The sentence (`text`) is what counts. What is read from it stands next to it and is replaced
 * whenever the sentence changes:
 * - `about`: whom it is about (an id each)
 * - `mention`: who or what is named (value: the id, label: the words, `pos`: from which letter on). Words that
 *   mean several ("Eltern") have one for each. Without an id nobody said yet who it is, `guess`: it is only the
 *   most likely one; without words the fact was connected with it as a whole (the page it was written on).
 *   `stance` on it where it differs from the fact's own.
 *   Somebody or something new has no id, but `is` (person, org, place) and `name`: it is suggested to add them.
 * - `relation`: who has to do with whom (`a` is the <value> of `b`), `tag`: what an AI
 *   said that other words are (a date, an occasion, a job, an amount …).
 * - `stance`: what they think of it, see factRead.ts; dates "Beginn" and "Ende" like everywhere else.
 * - `read`: by what it was read: 'rules' or 'local' on the device, 'ai' (see factAi.ts), 'asked' when that had
 *   no answer, or 'hand' once somebody corrected it. `asks`: people without a name ("sein") were looked for.
 * - `checked`: somebody looked at what it is connected with; from then on only people change that.
 * - `dismissed`: suggestions made from it that were turned down.
 * Words can also mean a date (`date:…`, factDates.ts): then the fact has that time.
 * "Ich" is whoever wrote it (createdBy). Things (kind `topic`) come into being by being named.
 */

/** A photo, a video or a file of the library as something a fact is about: they are no things of the document, so their id says what it is. */
const MEDIA = 'media:'
export const mediaPage = (id: string) => MEDIA + id
/** The photo or file such an id means, '' for anything else. */
export const mediaIn = (id: string) => (id.startsWith(MEDIA) ? id.slice(MEDIA.length) : '')

export type Mention = { propId: string; id: string; words: string; /** -1: not in the sentence */ at: number; guess: boolean; many: boolean; stance: Stance; kind?: NameKind; name?: string }
/** The same words with everybody they mean. */
export type FactLink = { words: string; at: number; ids: string[]; guess: boolean; many: boolean; /** new: not in the address book */ kind?: NameKind; name?: string }
export type Fact = { id: string; t: YThing; text: string; stance: Stance; about: string[]; mentions: Mention[]; links: FactLink[]; checked: boolean; start: string; end: string; /** the words that say when */ when?: When; by: string; at: number; /** when and by whom the sentence was changed last */ changed?: { at: number; by: string }; read: string; relations: Relation[]; tags: Tag[]; dismissed: Set<string>; /** the dates that are connected (factDates.ts) */ dates: FactDate[]; /** its time is that of what is connected */ dated: boolean }

const FACT_KEYS = ['text', 'about', 'mention', 'stance', 'date', 'read', 'dismissed', 'checked', 'asks', 'relation', 'tag']

/** Sentences stay the same, so each is read once. */
const whens = new Map<string, When | undefined>()
function whenOf(text: string, at: number) {
  const day = at ? new Date(at) : new Date(), key = `${day.toDateString()}|${text}`
  if (!whens.has(key)) whens.set(key, readWhen(text, day))
  return whens.get(key)
}

const tagsOf = (t: YThing): Tag[] => propsOf(t, 'tag').map(([, p]) => ({ kind: propValue(p), words: String(p.get('label') ?? ''), at: Number(p.get('pos')), ...(p.get('means') ? { value: String(p.get('means')) } : {}) }))
/** Words the rules do not know as a time, but the AI does. */
function whenTagged(t: YThing, tags: Tag[]): When | undefined {
  const tag = tags.find((x) => x.kind === 'date'), start = dateVal(t, 'start'), end = dateVal(t, 'end')
  return tag && (start || end) ? { from: tag.at, to: tag.at + tag.words.length, start, end } : undefined
}
const endFrom = (v: unknown): End => (typeof v === 'string' && v.startsWith('@') ? Number(v.slice(1)) : String(v ?? ''))

/** Whom an id means now: somebody may have been merged, a thing may be a place; '' when it is gone. */
export function linkedNow(doc: Y.Doc, x: string) {
  if (mediaIn(x)) return x
  if (isDateId(x)) return factDate(doc, x)?.id ?? ''
  if (isPlaceId(x)) return asPlace(doc, x)
  const now = x && resolveWho(doc, x), t = now && getThing(doc, now)
  return t && !isDeleted(t) ? asPlace(doc, now) : ''
}
/** What somebody or something is called; `file`: finds a file of the library. */
export function linkedName(doc: Y.Doc, id: string, file?: (id: string) => { name: string; props: { title?: string } } | undefined): string {
  const now = linkedNow(doc, id), date = now && factDate(doc, now), place = now && factPlace(doc, now), t = getThing(doc, now)
  const m = now ? undefined : file?.(mediaIn(id) || id)
  return date ? dateName(doc, date) : place ? place.name : m ? m.props.title || m.name.replace(/\.[a-z0-9]{1,5}$/i, '') : t && kindOf(t) === KIND.place ? placeTitle(placeInfo(doc, now, t)) : displayName(t)
}
function factOf(doc: Y.Doc, id: string, t: YThing): Fact {
  const alive = (x: string) => linkedNow(doc, x)
  const text = val(t, 'text'), at = (t.get('createdAt') as number) ?? 0, tags = tagsOf(t), when = whenOf(text, at) ?? whenTagged(t, tags), dismissed = new Set(propsOf(t, 'dismissed').map(([, p]) => propValue(p))), mentions: Mention[] = [], links: FactLink[] = []
  let pos = 0
  for (const [propId, p] of propsOf(t, 'mention')) {
    const words = String(p.get('label') ?? '')
    // a place that was new when it was written, and stands in an address
    const there = !propValue(p) && p.get('is') === 'place' ? placeCalled(doc, String(p.get('name') ?? '')) : ''
    const id = there || alive(propValue(p))
    // whoever it was is gone
    if (!id && propValue(p)) continue
    let at = p.has('pos') ? Number(p.get('pos')) : -1
    // from before the position was kept: in the order of the sentence
    if (words && at < 0) {
      at = text.indexOf(words, pos)
      if (at >= 0) pos = at + words.length
    }
    const kind = (!id && (p.get('is') as NameKind)) || undefined, name = kind ? String(p.get('name') ?? '') : ''
    // somebody said that this is nobody
    if (name && dismissed.has(newKey(name))) continue
    const guess = !there && p.get('guess') === '1', many = p.get('many') === '1'
    // two devices may have found the same
    if (mentions.some((m) => m.at === at && m.words === words && m.id === id)) continue
    mentions.push({ propId, id, words, at, guess, many, stance: (p.get('stance') as Stance) ?? '', ...(kind ? { kind, name } : {}) })
    const same = at >= 0 && links.find((l) => l.at === at)
    if (same) {
      if (id) same.ids.push(id)
      same.many ||= many
      same.guess &&= guess
    } else links.push({ words, at, ids: id ? [id] : [], guess, many, ...(kind ? { kind, name } : {}) })
  }
  // a day somebody chose counts more than the words, these more than what an AI understood
  const linked = whenLinked(doc, text, links.filter((l) => !l.guess)), by = linked && (linked.plain || !when) ? linked : when
  const words = propsOf(t, 'text')[0]?.[1], changedAt = Number(words?.get('updatedAt') ?? 0)
  return {
    id,
    t,
    text,
    stance: val(t, 'stance') as Stance,
    about: [...new Set(propsOf(t, 'about').map(([, p]) => alive(propValue(p))).filter(Boolean))],
    mentions,
    links: links.sort((a, b) => a.at - b.at),
    checked: val(t, 'checked') === '1',
    // only times that stand in the sentence or are connected with it
    start: by?.start ?? '',
    end: by?.end ?? '',
    ...(when ? { when } : {}),
    by: resolveWho(doc, t.get('createdBy')),
    at,
    ...(changedAt > at + 1000 ? { changed: { at: changedAt, by: resolveWho(doc, words!.get('updatedBy')) } } : {}),
    read: val(t, 'read'),
    relations: propsOf(t, 'relation').map(([, p]) => ({ a: endFrom(p.get('a')), kind: propValue(p) as RelationKind, b: endFrom(p.get('b')) })),
    tags,
    dismissed,
    dates: [...new Set(mentions.map((m) => m.id))].flatMap((x) => factDate(doc, x) ?? []),
    dated: !!linked && by === linked,
  }
}

/** All facts, the newest first. */
export const liveFacts = (doc: Y.Doc): Fact[] =>
  memoDoc(doc, 'facts', { keys: [...FACT_KEYS, 'label', 'adr', 'geo'], links: true }, () => liveThings(doc, KIND.fact).map(([id, t]) => factOf(doc, id, t)).sort((a, b) => b.at - a.at))

const namedIn = (f: Fact) => [...f.about, ...f.mentions.map((m) => m.id).filter(Boolean)]
/** Everybody and everything a fact has to do with; whose date is meant is one of them. */
export const idsIn = (f: Fact) => [...namedIn(f), ...f.dates.flatMap((d) => d.who)]

const factIndex = (doc: Y.Doc) =>
  memoDoc(doc, 'factIndex', { keys: [...FACT_KEYS, 'label', 'adr', 'geo'], links: true }, () => {
    const out = new Map<string, Fact[]>()
    for (const f of liveFacts(doc)) for (const id of new Set(idsIn(f))) out.set(id, [...(out.get(id) ?? []), f])
    return out
  })
/** The facts that are about somebody or something, or name them. */
export const factsOf = (doc: Y.Doc, id: string): Fact[] => factIndex(doc).get(id) ?? []

// ---------------------------------------------------------------- things

/** Things named by at least one fact, with how many; the most named first. */
export const topics = (doc: Y.Doc): { id: string; name: string; count: number }[] =>
  memoDoc(doc, 'topics', { keys: [...FACT_KEYS, 'label'] }, () =>
    liveThings(doc, KIND.topic)
      .map(([id, t]) => ({ id, name: displayName(t), count: factsOf(doc, id).length }))
      .filter((t) => t.count)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, locale)),
  )

/** Only those the search is narrowed down to: about somebody or something, their family, or with these words. */
export function narrowFacts(doc: Y.Doc, facts: Fact[], tokens: Token[]): Fact[] {
  const tests = tokens.flatMap((t): ((f: Fact) => boolean)[] => {
    if (t.k === 'thing' || t.k === 'family') {
      const ids = new Set(t.k === 'family' ? familyMembers(doc, t.id) : [t.id])
      return [(f) => idsIn(f).some((id) => ids.has(id))]
    }
    return []
  })
  const fit = matching(doc, tokens)
  if (fit) tests.push((f) => fit.has(f.id))
  return tests.length ? facts.filter((f) => tests.every((is) => is(f))) : facts
}

// ---------------------------------------------------------------- connected or not

/** Whether somebody has to say something about it: it is connected with nothing, or it is not sure with whom. */
export const isOpen = (f: Fact) => (!idsIn(f).length && !f.links.some((l) => l.name)) || f.links.some((l) => l.words && (!l.ids.length || l.guess))

// ---------------------------------------------------------------- write

const addMention = (doc: Y.Doc, user: string, t: YThing, m: ReadMention, value: string) =>
  addProp(doc, user, t, 'mention', { value, label: m.words, extra: { ...(m.words ? { pos: String(m.at) } : {}), ...(m.guess ? { guess: '1' } : {}), ...(m.many ? { many: '1' } : {}), ...(m.stance ? { stance: m.stance } : {}), ...(m.kind && !value ? { is: m.kind, ...(m.name ? { name: m.name } : {}) } : {}) } })

/** Up to where facts from before were read again (see askAboutOld). */
const ASKED = '2'

/** Puts what was read from the sentence next to it, in place of what stood there. */
export function applyReading(doc: Y.Doc, user: string, id: string, r: Reading, by: 'rules' | 'ai' | 'local' | 'hand') {
  const t = getThing(doc, id)
  if (!t) return
  const text = val(t, 'text')
  doc.transact(() => {
    for (const key of ['about', 'mention', 'relation', 'tag']) for (const [p] of propsOf(t, key)) removeProp(doc, user, t, p)
    for (const a of r.about) addProp(doc, user, t, 'about', { value: a })
    let pos = 0
    for (const m of r.mentions) {
      const value = m.id ?? (m.thing ? topicFor(doc, user, m.thing) : '')
      const at = m.at ?? (m.words ? text.indexOf(m.words, pos) : -1)
      if (m.words && at < 0) continue
      if (m.at === undefined && at >= 0) pos = at + m.words.length
      addMention(doc, user, t, { ...m, at }, value)
    }
    const end = (x: End) => (typeof x === 'number' ? `@${x}` : x)
    for (const x of r.relations ?? []) addProp(doc, user, t, 'relation', { value: x.kind, extra: { a: end(x.a), b: end(x.b) } })
    for (const x of r.tags ?? []) addProp(doc, user, t, 'tag', { value: x.kind, label: x.words, extra: { pos: String(x.at), ...(x.value ? { means: x.value } : {}) } })
    setVal(doc, user, t, 'asks', ASKED)
    setVal(doc, user, t, 'stance', r.stance)
    setVal(doc, user, t, 'read', by)
    if (r.start || dateVal(t, 'start')) setDate(doc, user, t, 'start', r.start ?? '')
    if (r.end || dateVal(t, 'end')) setDate(doc, user, t, 'end', r.end ?? '')
  })
}

/** Which of `ids` are people. */
const anyPerson = (doc: Y.Doc, ids: string[]) => ids.some((id) => kindOf(getThing(doc, id)) === KIND.person)

/** A sentence while it is written: what somebody said about its words. */
export type Draft = {
  text: string
  /** words that are settled */
  fixed: Span[]
  /** places nothing is to be connected with */
  skip: { from: number; to: number }[]
  /** what the fact as a whole is connected with (the page it is written on) */
  on: string[]
  /** things that were added while writing it: it is where they come from */
  made?: string[]
}
export const newDraft = (text = '', on: string[] = []): Draft => ({ text, fixed: [], skip: [], on })

/** Whom the last fact this person wrote is about, if that was just now: "sein" may mean them. */
function justBefore(doc: Y.Doc, writer: string, at: number, not = '') {
  const last = liveFacts(doc).find((f) => f.id !== not && f.by === writer && f.at <= at && f.about.length)
  return last && at - last.at < 3_600_000 && last.about.length === 1 && last.about[0] !== writer && !mediaIn(last.about[0]) && !isPlaceId(last.about[0]) ? last.about[0] : ''
}
/** Relatives of somebody by what they are called; 'partner': a couple now. */
const relativesCalled = (doc: Y.Doc) => (owner: string, name: string) =>
  liveThings(doc, KIND.person).flatMap(([id]) => (id !== owner && (name === 'partner' ? relationOf(doc, id, owner).kind === 'partner' : kinName(doc, id, owner) === name) ? [id] : []))

/** What a sentence says, with what is settled about it. */
export function readDraft(doc: Y.Doc, writer: string, { text, fixed, skip, on }: Draft, { at = Date.now(), id = '' }: { /** when it was written, and which fact it is */ at?: number; id?: string } = {}): Reading {
  const pages = on.filter((x) => !isDateId(x))
  const options: ReadOptions = {
    writer,
    today: new Date(at),
    on: pages[0],
    fixed: fixed.map((f) => ({ ...f, person: f.ask || anyPerson(doc, f.ids) })),
    skip,
    before: justBefore(doc, writer, at, id),
    kin: relativesCalled(doc),
    rank: (x) => relevance(doc, x, writer),
    occasions: (people, whose) => occasionsIn(doc, text, people, whose),
  }
  const r = readFact(text, knownNames(doc), options)
  if (pages.length > 1 && r.about[0] === pages[0]) r.about = [...new Set([...r.about, ...pages])]
  // written on a page without naming it: it stays there, also where it is about somebody else
  const left = on.filter((x) => !r.mentions.some((m) => m.id === x) && !(pages.length > 1 && r.about.includes(x)))
  return left.length ? { ...r, mentions: [...r.mentions, ...left.map((x) => ({ words: '', id: x }))] } : r
}

const spanOf = (l: FactLink): Span => ({ from: l.at, to: l.at + l.words.length, ids: l.ids, ...(l.guess ? { guess: true } : {}), ...(l.many ? { many: true } : {}), ...(l.guess || (!l.ids.length && (!l.kind || l.kind === 'person')) ? { ask: true } : {}), ...(l.kind ? { kind: l.kind, name: l.name } : {}) })
const meets = (a: { from: number; to: number }, b: { from: number; to: number }) => a.from < b.to && a.to > b.from
const spansOf = (r: Reading) => r.mentions.flatMap((m) => (m.words && m.at !== undefined ? [{ from: m.at, to: m.at + m.words.length }] : []))
/** A fact as it stands, to change it. */
export function draftOf(doc: Y.Doc, f: Fact): Draft {
  const fixed = f.links.filter((l) => l.words && l.at >= 0).map(spanOf), on = pagesOf(f)
  // what could be found but is not connected stays that way
  const skip = spansOf(readDraft(doc, f.by, { text: f.text, fixed, skip: [], on }, f)).filter((s) => !fixed.some((x) => meets(x, s)))
  return { text: f.text, fixed, skip, on }
}
/** What a fact is connected with as a whole. */
export const pagesOf = (f: Fact) => f.links.flatMap((l) => (l.words ? [] : l.ids))

/** Takes over a change of the text: what is settled about words that are still there moves along. */
export function moveDraft(d: Draft, text: string, move: (pos: number, side: -1 | 1) => number): Draft {
  const letter = (s: string, i: number) => /[\p{L}\p{N}]/u.test(s[i] ?? '')
  const keep = <T extends { from: number; to: number }>(list: T[]) =>
    list.flatMap((s) => {
      const from = move(s.from, 1), to = move(s.to, -1)
      const same = to > from && text.slice(from, to) === d.text.slice(s.from, s.to) && (letter(d.text, s.to) || !letter(text, to)) && (letter(d.text, s.from - 1) || !letter(text, from - 1))
      return same ? [{ ...s, from, to }] : []
    })
  return { ...d, text, fixed: keep(d.fixed), skip: keep(d.skip) }
}
/** Says whom or what words mean; nobody: nothing at all. */
export function linkWords(d: Draft, span: { from: number; to: number }, ids: string[], more: Pick<Span, 'ask' | 'many'> = {}): Draft {
  const rest = (list: Draft['skip']) => list.filter((s) => !meets(s, span))
  const { from, to } = span, fixed = d.fixed.filter((s) => !meets(s, span)), skip = rest(d.skip)
  return ids.length ? { ...d, fixed: [...fixed, { from, to, ids, ...more }], skip } : { ...d, fixed, skip: [...skip, { from, to }] }
}

/** The fact is where these things come from: what is known about them, and small ones (an event, a place) as a whole. */
function sourceFor(doc: Y.Doc, user: string, fact: string, things: string[] = []) {
  for (const id of things) {
    const t = getThing(doc, id)
    if (!t || kindOf(t) === KIND.topic) continue
    // people and organisations are where their fields are from
    if (kindOf(t) !== KIND.person && kindOf(t) !== KIND.org) addSource(doc, user, t, { fact })
    for (const key of SOURCED) for (const [, p] of propsOf(t, key)) addSource(doc, user, p, { fact })
  }
}
const SOURCED = ['givenName', 'familyName', 'name', 'title', 'adr', 'date']

/** Adds a fact and reads it on the device; gives its id (sources are added to the thing itself, see sources.ts). */
export function createFact(doc: Y.Doc, user: string, { text = '', about = [], draft }: { text?: string; /** whom it is about, where the sentence itself does not say it (their page) */ about?: string[]; draft?: Draft }): string {
  let id = ''
  const d = trimmed(draft ?? newDraft(text, about))
  // read before anything is written: while something is being written, the lists of names, places and facts are made anew for every word (ops/links.ts)
  const read = readDraft(doc, user, d)
  // it goes where the page it is written on is, else where those are it is about
  const pages = d.on.filter((x) => !isDateId(x)), near = pages.length ? pages : read.about
  doc.transact(() => {
    id = nextTo(doc, near, () => createThing(doc, user, KIND.fact, [{ key: 'text', value: d.text }]))
    applyReading(doc, user, id, read, 'rules')
    sourceFor(doc, user, id, d.made)
  })
  return id
}
/** Without spaces around it. An "@" was only typed to find a name. */
export function trimmed(d: Draft): Draft {
  let out = d
  const cut = (from: number, to: number) => {
    const n = to - from
    out = moveDraft(out, out.text.slice(0, from) + out.text.slice(to), (p) => (p <= from ? p : p >= to ? p - n : from))
  }
  for (let m; (m = /@(?=\p{L})/u.exec(out.text)); ) cut(m.index, m.index + 1)
  const end = out.text.trimEnd().length
  if (end < out.text.length) cut(end, out.text.length)
  const start = out.text.length - out.text.trimStart().length
  if (start) cut(0, start)
  return out
}

/** Saves a fact somebody looked at: what was only likely is so now, what is still open stays open. */
export function saveFact(doc: Y.Doc, user: string, f: Fact, draft: Draft) {
  const d = trimmed(draft)
  if (!d.text) return
  const r = readDraft(doc, f.by, d, f)
  const mentions = r.mentions.map(({ guess: _, ...m }) => m)
  doc.transact(() => {
    if (d.text !== f.text) {
      setVal(doc, user, f.t, 'text', d.text)
      applyReading(doc, user, f.id, { ...r, mentions }, 'rules')
    } else {
      // the sentence is the same, so what was read about its meaning still holds (perhaps an AI read it)
      const before = new Set(namedIn(f)), now = new Set(mentions.flatMap((m) => m.id ?? []))
      const same = [...before].every((id) => now.has(id)) && [...now].every((id) => before.has(id) || kindOf(getThing(doc, id)) !== KIND.person)
      const about = same ? f.about : r.about
      const old = (m: ReadMention) => f.mentions.find((x) => x.at === (m.at ?? -1) && x.words === m.words)
      // not what comes from a date that is connected: that one may change
      const start = f.dated ? dateVal(f.t, 'start') : f.start, end = f.dated ? dateVal(f.t, 'end') : f.end
      applyReading(doc, user, f.id, { stance: f.stance, about, start, end, relations: f.relations, tags: f.tags, mentions: mentions.map((m) => ({ ...m, stance: old(m) ? old(m)!.stance : m.stance })) }, (f.read || 'rules') as 'rules' | 'ai' | 'local' | 'hand')
    }
    sourceFor(doc, user, f.id, d.made)
    setVal(doc, user, f.t, 'checked', '1')
  })
}

/** What the rules say about a fact as it stands. */
export function readByRules(doc: Y.Doc, f: Fact): Reading {
  const fixed = f.links.filter((l) => l.words && l.at >= 0).map(spanOf)
  const r = readDraft(doc, f.by, { text: f.text, fixed, skip: [], on: pagesOf(f) }, f)
  return { ...r, about: f.about, relations: f.relations, mentions: f.mentions.map(({ id, words, at, guess, many, stance, kind, name }) => ({ words, ...(at >= 0 ? { at } : {}), ...(id ? { id } : kind ? { kind, name, ...(kind === 'person' ? { ask: true } : {}) } : { ask: true }), ...(guess ? { guess } : {}), ...(many ? { many } : {}), ...(stance ? { stance } : {}) })) }
}

/** Facts from before people without a name were looked for: adds them, still open. Nothing else changes. */
export function askAboutOld(doc: Y.Doc, user: string) {
  const old = liveFacts(doc).filter((f) => f.by === user && val(f.t, 'asks') !== ASKED)
  if (!old.length) return
  doc.transact(() => {
    for (const f of old) {
      const first = !val(f.t, 'asks')
      setVal(doc, user, f.t, 'asks', ASKED)
      if (f.checked) continue
      // names that were taken for things: "ein Kind namens Peter"
      if (f.read === 'rules') {
        const now = readDraft(doc, f.by, { text: f.text, fixed: [], skip: [], on: pagesOf(f) }, f)
        if (now.relations || now.mentions.some((m) => m.name)) {
          applyReading(doc, user, f.id, now, 'rules')
          continue
        }
      }
      if (!first) continue
      const fixed = f.links.filter((l) => l.words && l.at >= 0).map(spanOf)
      const r = readDraft(doc, f.by, { text: f.text, fixed, skip: [], on: pagesOf(f) }, f)
      for (const m of r.mentions) if (m.ask && !fixed.some((s) => meets(s, { from: m.at!, to: m.at! + m.words.length }))) addMention(doc, user, f.t, m, m.id ?? '')
      // now it is known whom it is about
      if (!f.about.length) for (const a of r.about) addProp(doc, user, f.t, 'about', { value: a })
    }
  })
}

/** Who may be meant by words, the most likely first: those of that name or relation, then whom the last facts were about, then family. */
export function likelyFor(doc: Y.Doc, user: string, words: string, r: Reading, max = 5): string[] {
  const out = new Set<string>()
  for (const m of r.mentions) if (m.words === words) for (const id of [...(m.id ? [m.id] : []), ...(m.maybe ?? [])]) out.add(id)
  const same = knownNames(doc).find((k) => k.person && fold(k.name) === fold(words))
  for (const id of same?.ids ?? []) out.add(id)
  for (const f of liveFacts(doc)) {
    if (out.size >= max) break
    for (const id of f.about) if (kindOf(getThing(doc, id)) === KIND.person) out.add(id)
  }
  if (out.size < max) {
    const people = liveThings(doc, KIND.person).map(([id]) => ({ id, n: out.has(id) ? 0 : relevance(doc, id, user) })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n)
    for (const p of people.slice(0, max)) out.add(p.id)
  }
  return [...out].slice(0, max)
}

// ---------------------------------------------------------------- questions

const QUESTION = /^\s*(wer|wem|wen|was|welche\w*|wo|wann)(?![\p{L}])|\?\s*$/iu
export const isQuestion = (s: string) => QUESTION.test(s)

/** The facts a search finds, the best first; in the words or in the name of anybody and anything they are linked with. */
export function searchFacts(doc: Y.Doc, query: string): Fact[] {
  const fit = matching(doc, [], query)
  return fit ? liveFacts(doc).filter((f) => fit.has(f.id)) : liveFacts(doc)
}

/** The facts that answer a question ("Wer mag Marmelade?"), or that contain the words. people: whom they are about. */
export function askFacts(doc: Y.Doc, question: string, user: string): { facts: Fact[]; people: string[] } {
  const all = liveFacts(doc), text = question.replace(/^\s*(wer|wem|wen|was|welche\w*|wo|wann)(?![\p{L}])/iu, '').replace(/\?\s*$/, '')
  if (!isQuestion(question)) return { facts: searchFacts(doc, question), people: [] }
  // a word in front, so that the first noun does not count as the start of a sentence
  const r = readFact(`x ${text.trim()}`, knownNames(doc), { writer: user })
  const wanted = r.mentions.flatMap((m) => (m.maybe ? [new Set(m.maybe)] : m.id ? [new Set([m.id])] : []))
  const unknown = r.mentions.flatMap((m) => (m.thing ? [stem(m.thing)] : []))
  const fits = (a: Stance) => !r.stance || r.stance === 'has' || r.stance === 'does' || a === r.stance || (r.stance === 'dislike' && a === 'avoid')
  if (!wanted.length && !unknown.length && !r.stance) return { facts: [], people: [] }
  const facts = all.filter((f) => {
    const ids = idsIn(f)
    if (!wanted.every((w) => ids.some((id) => w.has(id))) || !unknown.every((w) => fold(f.text).includes(w))) return false
    const named = f.mentions.filter((m) => !f.about.includes(m.id) && wanted.some((w) => w.has(m.id)))
    return named.length ? named.some((m) => fits(m.stance || f.stance)) : fits(f.stance) || f.mentions.some((m) => m.stance && fits(m.stance))
  })
  return { facts, people: /^\s*we[rmn](?![\p{L}])/iu.test(question) ? [...new Set(facts.flatMap((f) => f.about))].filter((id) => !mediaIn(id) && !isPlaceId(id)) : [] }
}

// ---------------------------------------------------------------- suggestions

/** Something a fact says that is not in the address book yet. `accept` gives what to open for the rest, if anything is left to say by hand. */
/**
 * `label` and `value` say it in words (API). To look at it is one line: `it` is who or what it is
 * about, `note` what would be done ("Neue Person • Kind von Anna"). `with`: everybody it has to do with.
 */
export type Suggestion = { key: string; fact: Fact; label: string; value: string; it: { /** missing for what would be new */ id?: string; name: string; kind: string; /** its words in the sentence */ at?: number }; note: string; with: string[]; accept: (user: string) => { pair: [string, string] } | void }

const newKey = (name: string) => `new:${fold(name)}`
/** What `a` is to `b`, to be read as "Peter: Kind von Thomas". */
const SAYS: Record<RelationKind, string> = { child: tr('facts.says-child'), parent: tr('facts.says-parent'), sibling: tr('facts.says-sibling'), partner: tr('facts.says-partner'), friend: tr('facts.says-friend'), relative: tr('facts.says-relative'), colleague: tr('facts.says-colleague'), knows: tr('facts.says-knows'), 'works-at': tr('facts.says-works-at'), 'worked-at': tr('facts.says-worked-at'), 'member-of': tr('facts.says-member-of'), 'volunteers-at': tr('facts.says-volunteers-at'), founded: tr('facts.says-founded'), 'lives-in': tr('facts.says-lives-in') }
/** What `b` is to `a`: "Arbeit von Anna". */
const back = (kind: RelationKind, name: string) => {
  switch (kind) {
    case 'child': return tr('facts.back-child', { name })
    case 'parent': return tr('facts.back-parent', { name })
    case 'works-at': return tr('facts.back-works-at', { name })
    case 'worked-at': return tr('facts.back-worked-at', { name })
    case 'member-of': return tr('facts.back-member-of', { name })
    case 'volunteers-at': return tr('facts.back-volunteers-at', { name })
    case 'founded': return tr('facts.back-founded', { name })
    case 'lives-in': return tr('facts.back-lives-in', { name })
    default: return `${SAYS[kind]} ${name}`
  }
}
/** The same said the other way round. */
const MUTUAL = new Set<RelationKind>(['sibling', 'partner', 'friend', 'relative', 'colleague', 'knows'])
const LABEL: Partial<Record<RelationKind, RegExp>> = { friend: /freund/, colleague: /kolleg|arbeitet mit/, knows: /kennt/, partner: /zusammen mit|verheiratet/ }
const TYPE: Partial<Record<RelationKind, CategoryInfo['type']>> = { child: 'child', parent: 'parent', sibling: 'sibling', partner: 'couple', relative: 'relative' }
/** The category of the address book for a relation: by what it is, else by its name. */
function categoryFor(doc: Y.Doc, kind: RelationKind) {
  const all = liveCategories(doc)
  return all.find((c) => c.id === kind) ?? all.find((c) => c.type && c.type === TYPE[kind]) ?? all.find((c) => !!LABEL[kind]?.test(fold(c.label)))
}

/** An end of a relation: who it is, or the name of somebody new. */
type Side = { id: string; name: string; place?: FactPlace }
function sideOf(doc: Y.Doc, f: Fact, end: End): Side | undefined {
  if (end === 'me') return { id: f.by, name: displayName(getThing(doc, f.by)) }
  if (typeof end === 'string') return getThing(doc, end) ? { id: end, name: displayName(getThing(doc, end)) } : undefined
  const l = f.links.find((x) => x.at === end)
  if (!l || l.ids.length > 1 || l.guess || isDateId(l.ids[0] ?? '')) return undefined
  const [id] = l.ids
  const place = id ? factPlace(doc, id) : undefined
  if (place) return { id, name: l.words, place }
  if (id) return { id, name: kindOf(getThing(doc, id)) === KIND.place ? l.words : displayName(getThing(doc, id)) }
  return l.name ? { id: '', name: l.name } : undefined
}

/** Writes a relation down where it belongs; the fact is its source. */
function connect(doc: Y.Doc, user: string, fact: string, a: string, kind: RelationKind, b: string, place: Record<string, string> = {}) {
  const from = getThing(doc, a)
  if (!from) return
  if (kind === 'lives-in') {
    const id = addProp(doc, user, from, 'adr', { extra: place })
    const p = propsOf(from, 'adr').find(([x]) => x === id)?.[1]
    if (p) addSource(doc, user, p, { fact })
    return
  }
  const c = categoryFor(doc, kind)
  const link = getThing(doc, addLink(doc, user, a, b, c?.id ?? UNSET_CATEGORY, c?.directed ? 'ab' : 'both'))
  if (link) addSource(doc, user, link, { fact })
  // the kind of connection is still to be said
  if (!c) return { pair: [a, b] as [string, string] }
}
/** What the address of somebody who lives there says. */
const livingAt = (b: Side): Record<string, string> => (b.place ? { ...(b.place.parts as Record<string, string>) } : { locality: b.name })
const isConnected = (doc: Y.Doc, a: string, kind: RelationKind, b: Side) =>
  kind === 'lives-in' && b.place ? hasAddressAt(doc, a, b.place) : kind === 'lives-in' ? propsOf(getThing(doc, a)!, 'adr').some(([, p]) => fold(String(p.get('locality') ?? '')) === fold(b.name)) : a === b.id || linksBetween(doc, a, b.id).length > 0

/** The day and time an appointment would have: known to the day, and no longer than a month. */
function dayOf(f: Fact) {
  const day = splitWhen(f.start).date
  if (!isFullDate(day) || !f.end) return undefined
  const last = splitWhen(f.end).date, long = isFullDate(last) ? daysBetween(day, last) : null
  return long !== null && long >= 0 && long <= 31 ? { start: f.start, end: f.end === f.start ? '' : f.end } : undefined
}
/** What takes place: the sentence without its time, a long one by the word for the occasion. */
function occasion(f: Fact) {
  if (!f.when || f.text.length > 80 || /\n/.test(f.text)) return f.tags.find((x) => x.kind === 'event')?.words ?? ''
  const before = f.text.slice(0, f.when.from).replace(/(?:^|\s)(?:am|vom|den|um|ab|vor|bis)\s*$/iu, ' ')
  const s = (before + f.text.slice(f.when.to)).replace(/\s+/g, ' ').replace(/\s+([.,!?])/g, '$1').replace(/^[\s,]+|[\s.,!]+$/g, '')
  return s ? s[0].toUpperCase() + s.slice(1) : ''
}

export function suggestionsOf(doc: Y.Doc, f: Fact): Suggestion[] {
  const out: Suggestion[] = []
  const text = fold(f.text), who = f.about.length === 1 ? f.about[0] : '', source = { fact: f.id }
  const relations = f.relations.flatMap(({ a, kind, b }) => {
    const x = sideOf(doc, f, a), y = sideOf(doc, f, b)
    return x && y ? [{ a: x, kind, b: y }] : []
  })
  const it = (id: string): Suggestion['it'] => ({ id, name: displayName(getThing(doc, id)), kind: kindOf(getThing(doc, id)) })
  const itsSide = (x: Side): Suggestion['it'] => (x.place ? { id: x.id, name: x.place.name, kind: KIND.place } : it(x.id))
  /** What one end of a relation is to the other: "Kind von Anna". */
  const noteOf = (r: (typeof relations)[number], from: 'a' | 'b') => (from === 'a' ? `${SAYS[r.kind]} ${r.b.name}` : back(r.kind, r.a.name))
  const says = (r: (typeof relations)[number]) => `${r.a.name}: ${SAYS[r.kind]} ${r.b.name}`

  // somebody or something that is not there yet, with everything it has to do with
  const names = knownNames(doc)
  for (const l of f.links) {
    if (!l.name || l.ids.length || out.some((s) => s.key === newKey(l.name!))) continue
    const { name, kind = 'person' } = l
    const mine = f.mentions.filter((m) => !m.id && m.name === name), link = (user: string, id: string) => {
      mine.forEach((m) => setProp(doc, user, f.t, m.propId, 'value', id))
      // "Peter mag Käse": now it is known whom it is about
      if (kind === 'person' && !f.about.length && f.links.find((x) => x.kind === 'person' || x.ids.some((y) => kindOf(getThing(doc, y)) === KIND.person)) === l) addProp(doc, user, f.t, 'about', { value: id })
    }
    // added in the meantime, or known by this name after all
    const same = names.find((k) => fold(k.name) === fold(name) && !!k.person === (kind === 'person') && k.ids.some((id) => kindOf(getThing(doc, id)) === KIND[kind]))?.ids[0]
    if (same) {
      out.push({ key: `is:${same}`, fact: f, label: tr('facts.means', { words: l.words }), value: kind === 'place' ? name : displayName(getThing(doc, same)), it: { ...it(same), ...(kind === 'place' ? { name, kind: KIND.place } : {}), at: l.at }, note: tr('facts.meant-by', { words: l.words }), with: [same], accept: (user) => link(user, same) })
      if (!f.dismissed.has(`is:${same}`)) continue
    }
    const with_ = relations.filter((r) => (!r.a.id && r.a.name === name && r.b.id) || (!r.b.id && r.b.name === name && r.a.id))
    const more = with_.map((r) => (r.a.id ? MUTUAL.has(r.kind) ? `${SAYS[r.kind]} ${r.a.name}` : `${r.a.name}: ${SAYS[r.kind]} ${name}` : `${SAYS[r.kind]} ${r.b.name}`))
    const isNew = { person: tr('common.person-new'), org: tr('common.org-new'), place: tr('common.place-new') }[kind]
    out.push({
      key: newKey(name),
      fact: f,
      label: isNew,
      value: [name, ...more].join(', '),
      it: { name, kind: KIND[kind], at: l.at },
      note: [isNew, ...with_.map((r) => noteOf(r, r.a.id ? 'b' : 'a'))].join(' • '),
      with: with_.map((r) => r.a.id || r.b.id),
      accept: (user) => {
        let open: { pair: [string, string] } | void = undefined
        doc.transact(() => {
          const [given, ...family] = name.split(/\s+/)
          const id =
            kind === 'place'
              ? // whoever lives there gets it as an address, and then it is a place
                with_.some((r) => r.kind === 'lives-in')
                ? placeIdOf('locality', { locality: name })
                : createPlace(doc, user, { name })
              : createThing(doc, user, KIND[kind], kind === 'org' ? [{ key: 'name', value: name }] : [{ key: 'givenName', value: given }, ...(family.length ? [{ key: 'familyName', value: family.join(' ') }] : [])])
          sourceFor(doc, user, f.id, [id])
          link(user, id)
          for (const r of with_) open = connect(doc, user, f.id, r.a.id || id, r.kind, r.b.id || id, livingAt(r.b)) ?? open
        })
        return open
      },
    })
  }

  // two that are both there
  for (const r of relations) {
    if (!r.a.id || !r.b.id || isConnected(doc, r.a.id, r.kind, r.b)) continue
    // the one it is not about anyway
    const from = r.b.id === who || (r.b.id === f.by && r.a.id !== who) ? 'a' : 'b', label = r.kind === 'lives-in' ? tr('common.address') : tr('common.connection')
    out.push({ key: `link:${r.a.id}:${r.b.id}`, fact: f, label, value: r.kind === 'lives-in' ? `${r.b.name}, ${r.a.name}` : says(r), it: itsSide(r[from]), note: `${label} • ${noteOf(r, from)}`, with: [r.a.id, r.b.id], accept: (user) => connect(doc, user, f.id, r.a.id, r.kind, r.b.id, livingAt(r.b)) })
  }

  const t = getThing(doc, who), birthday = /\bgeburtstag\b|\bgeboren\b/.test(text)
  // not while it is only likely that it is about them
  if (t && kindOf(t) === KIND.person && !f.links.some((l) => l.guess && l.ids.includes(who))) {
    const day = f.start || f.end
    const put = (key: string, value: string, label: string) => (user: string) => {
      const id = addProp(doc, user, t, key, { ...(label ? { label } : {}), value }), p = propsOf(t, key).find(([x]) => x === id)?.[1]
      if (p) addSource(doc, user, p, source)
    }
    if (birthday && day && !dateWithLabel(t, 'Geburtstag')?.[1].get('value')) out.push({ key: `birthday:${day}`, fact: f, label: tr('facts.birthday'), value: day, it: it(who), note: `${tr('facts.birthday')} • ${whenText({ start: day, end: '' })}`, with: [who], accept: put('date', day, 'Geburtstag') })
    for (const { kind, words, value = words } of f.tags) {
      const field = ({ phone: ['tel', tr('common.phone')], email: ['email', tr('common.email')], url: ['url', tr('facts.website')] } as Record<string, [string, string] | undefined>)[kind]
      if (field && !propsOf(t, field[0]).some(([, p]) => propValue(p).replace(/\s/g, '') === value.replace(/\s/g, ''))) out.push({ key: `${kind}:${value}`, fact: f, label: field[1], value, it: it(who), note: `${field[1]} • ${value}`, with: [who], accept: put(field[0], value, '') })
    }
    // what the relations do not say: they know each other somehow
    for (const m of f.mentions) {
      const other = getThing(doc, m.id), kind = kindOf(other)
      if (m.guess || m.id === who || (kind !== KIND.person && kind !== KIND.org) || linksBetween(doc, who, m.id).length || relations.some((r) => [r.a.id, r.b.id].includes(m.id))) continue
      const words = kind === KIND.org ? /\barbeite|\bstudier|\bmitglied|\bjobb?t\b|\bangestellt/ : /\bbefreundet\b|\bfreund|\bbruder|\bschwester|\bmutter\b|\bvater\b|\bsohn\b|\btochter\b|\bpartner|\bverheiratet|\bzusammen mit|\bkolleg|\bkennt\b/
      if (!words.test(text)) continue
      const where = kind !== KIND.org ? undefined : /\bmitglied/.test(text) ? 'member-of' : /\bstudier/.test(text) ? undefined : 'works-at'
      if (where) {
        out.push({ key: `link:${m.id}`, fact: f, label: tr('common.connection'), value: `${displayName(t)}: ${SAYS[where]} ${displayName(other)}`, it: it(m.id), note: `${tr('common.connection')} • ${back(where, displayName(t))}`, with: [who, m.id], accept: (user) => connect(doc, user, f.id, who, where, m.id) })
        continue
      }
      out.push({
        key: `link:${m.id}`,
        fact: f,
        label: tr('common.connection'),
        value: displayName(other),
        it: it(m.id),
        note: tr('facts.connection-with', { name: displayName(t) }),
        with: [who, m.id],
        accept: (user) => {
          const link = getThing(doc, addLink(doc, user, who, m.id, UNSET_CATEGORY))
          if (link) addSource(doc, user, link, source)
          return { pair: [who, m.id] }
        },
      })
    }
  }

  // a date somebody has that the words mean, but nobody connected
  const people = f.links.filter((l) => l.words && l.ids.length === 1 && !l.guess).map((l) => ({ from: l.at, to: l.at + l.words.length, id: l.ids[0] }))
  const whose = (pos: number) => {
    const w = POSSESSIVE.exec(f.text.slice(0, pos))?.[1].toLowerCase()
    return !w ? '' : w === 'mein' || w === 'unser' ? f.by : who
  }
  for (const { from, to, id } of occasionsIn(doc, f.text, people, whose)) {
    const there = f.links.find((l) => l.words && l.at < to && l.at + l.words.length > from), d = factDate(doc, id)!
    // somebody said that it is something else, or nothing
    if (there ? there.ids.some((x) => kindOf(getThing(doc, x)) !== KIND.topic) : f.checked) continue
    out.push({
      key: id,
      fact: f,
      label: tr('facts.means-one', { text: f.text.slice(from, to) }),
      value: `${dateName(doc, d)}, ${dateSub(d)}`,
      it: { id, name: dateName(doc, d), kind: KIND.event, ...(there ? { at: there.at } : {}) },
      note: tr('facts.meant-by', { words: f.text.slice(from, to) }),
      with: d.who,
      accept: (user) =>
        doc.transact(() => {
          for (const m of f.mentions) if (m.words && m.at < to && m.at + m.words.length > from) removeProp(doc, user, f.t, m.propId)
          addMention(doc, user, f.t, { words: f.text.slice(from, to), at: from }, id)
        }),
    })
  }
  // what else was on that very day
  if (!f.dated || f.dates.some((d) => !d.label))
    for (const id of new Set([f.start, f.end].flatMap((day) => onSameDay(doc, day)))) {
      const d = factDate(doc, id), key = `day:${id}`
      if (out.length > 3 || idsIn(f).includes(id) || out.some((s) => s.key === id)) continue
      out.push({ key, fact: f, label: tr('facts.same-day'), value: d ? dateName(doc, d) : displayName(getThing(doc, id)), it: d ? { id, name: dateName(doc, d), kind: KIND.event } : it(id), note: tr('facts.same-day'), with: d ? d.who : [id], accept: (user) => void addMention(doc, user, f.t, { words: '' }, id) })
    }

  const at = f.dated ? undefined : dayOf(f), title = at && !birthday ? occasion(f) : ''
  if (at && title && !idsIn(f).some((id) => kindOf(getThing(doc, id)) === KIND.event)) {
    const guests = [...new Set([...f.links.filter((l) => !l.guess).flatMap((l) => l.ids), ...f.about])].filter((id) => kindOf(getThing(doc, id)) === KIND.person)
    out.push({
      key: 'event',
      fact: f,
      label: tr('common.event-new'),
      value: `${title}, ${whenText(f)}`,
      it: { name: title, kind: KIND.event },
      note: `${tr('common.event-new')} • ${whenText(f)}`,
      with: guests,
      accept: (user) =>
        doc.transact(() => {
          const id = createEvent(doc, user, undefined, at), e = getThing(doc, id)!
          setVal(doc, user, e, 'title', title)
          for (const g of guests) addToEvent(doc, user, e, 'guest', g)
          sourceFor(doc, user, f.id, [id])
          addMention(doc, user, f.t, { words: '' }, id)
        }),
    })
  }
  return out.filter((s) => !f.dismissed.has(s.key))
}
export const dismissSuggestion = (doc: Y.Doc, user: string, s: Suggestion) => addProp(doc, user, s.fact.t, 'dismissed', { value: s.key })
