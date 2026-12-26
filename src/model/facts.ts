import type * as Y from 'yjs'
import { knownNames } from './factNames'
import { readFact, type Reading, type ReadMention, type ReadOptions, type Span, type Stance } from './factRead'
import type { Token } from './filter'
import { familyMembers, kinName, relationOf } from './kinship'
import { addLink, addProp, createThing, dateVal, dateWithLabel, displayName, getThing, isDeleted, kindOf, linksBetween, liveCategories, liveThings, memoDoc, propsOf, propValue, removeProp, resolveWho, setDate, setVal, val } from './ops'
import { readWhen, type When } from './factWhen'
import { KIND, type YThing } from './schema'
import { fold } from './text'
import { stem, topicFor } from './topics'
import { relevance } from './usage'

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
 * - `stance`: what they think of it, see factRead.ts; dates "Beginn" and "Ende" like everywhere else.
 * - `read`: by what it was read: 'rules' or 'local' on the device, 'ai' (see factAi.ts), 'asked' when that had
 *   no answer, or 'hand' once somebody corrected it. `asks`: people without a name ("sein") were looked for.
 * - `checked`: somebody looked at what it is connected with; from then on only people change that.
 * - `dismissed`: suggestions made from it that were turned down.
 * "Ich" is whoever wrote it (createdBy). Things (kind `topic`) come into being by being named.
 */

/** A photo, a video or a file of the library as something a fact is about: they are no things of the document, so their id says what it is. */
const MEDIA = 'media:'
export const mediaPage = (id: string) => MEDIA + id
/** The photo or file such an id means, '' for anything else. */
export const mediaIn = (id: string) => (id.startsWith(MEDIA) ? id.slice(MEDIA.length) : '')

export type Mention = { propId: string; id: string; words: string; /** -1: not in the sentence */ at: number; guess: boolean; many: boolean; stance: Stance }
/** The same words with everybody they mean. */
export type FactLink = { words: string; at: number; ids: string[]; guess: boolean; many: boolean }
export type Fact = { id: string; t: YThing; text: string; stance: Stance; about: string[]; mentions: Mention[]; links: FactLink[]; checked: boolean; start: string; end: string; /** the words that say when */ when?: When; by: string; at: number; read: string }

const FACT_KEYS = ['text', 'about', 'mention', 'stance', 'date', 'read', 'dismissed', 'checked', 'asks']

/** Sentences stay the same, so each is read once. */
const whens = new Map<string, When | undefined>()
function whenOf(text: string, at: number) {
  const day = at ? new Date(at) : new Date(), key = `${day.toDateString()}|${text}`
  if (!whens.has(key)) whens.set(key, readWhen(text, day))
  return whens.get(key)
}

function factOf(doc: Y.Doc, id: string, t: YThing): Fact {
  const alive = (x: string) => {
    if (mediaIn(x)) return x
    const now = x && resolveWho(doc, x)
    return now && !isDeleted(getThing(doc, now)) ? now : ''
  }
  const text = val(t, 'text'), at = (t.get('createdAt') as number) ?? 0, when = whenOf(text, at), mentions: Mention[] = [], links: FactLink[] = []
  let pos = 0
  for (const [propId, p] of propsOf(t, 'mention')) {
    const id = alive(propValue(p)), words = String(p.get('label') ?? '')
    // whoever it was is gone
    if (!id && propValue(p)) continue
    let at = p.has('pos') ? Number(p.get('pos')) : -1
    // from before the position was kept: in the order of the sentence
    if (words && at < 0) {
      at = text.indexOf(words, pos)
      if (at >= 0) pos = at + words.length
    }
    const guess = p.get('guess') === '1', many = p.get('many') === '1'
    // two devices may have found the same
    if (mentions.some((m) => m.at === at && m.words === words && m.id === id)) continue
    mentions.push({ propId, id, words, at, guess, many, stance: (p.get('stance') as Stance) ?? '' })
    const same = at >= 0 && links.find((l) => l.at === at)
    if (same) {
      if (id) same.ids.push(id)
      same.many ||= many
      same.guess &&= guess
    } else links.push({ words, at, ids: id ? [id] : [], guess, many })
  }
  return {
    id,
    t,
    text,
    stance: val(t, 'stance') as Stance,
    about: [...new Set(propsOf(t, 'about').map(([, p]) => alive(propValue(p))).filter(Boolean))],
    mentions,
    links: links.sort((a, b) => a.at - b.at),
    checked: val(t, 'checked') === '1',
    // what the sentence says itself counts; an AI may have understood more
    start: when ? (when.start ?? '') : dateVal(t, 'start'),
    end: when ? (when.end ?? '') : dateVal(t, 'end'),
    ...(when ? { when } : {}),
    by: resolveWho(doc, t.get('createdBy')),
    at,
    read: val(t, 'read'),
  }
}

/** All facts, the newest first. */
export const liveFacts = (doc: Y.Doc): Fact[] =>
  memoDoc(doc, 'facts', { keys: FACT_KEYS }, () => liveThings(doc, KIND.fact).map(([id, t]) => factOf(doc, id, t)).sort((a, b) => b.at - a.at))

export const idsIn = (f: Fact) => [...f.about, ...f.mentions.map((m) => m.id).filter(Boolean)]

const factIndex = (doc: Y.Doc) =>
  memoDoc(doc, 'factIndex', { keys: FACT_KEYS }, () => {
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
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'de')),
  )

/** Only those the search is narrowed down to: about somebody or something, their family, or with these words. */
export function narrowFacts(doc: Y.Doc, facts: Fact[], tokens: Token[]): Fact[] {
  const tests = tokens.flatMap((t): ((f: Fact) => boolean)[] => {
    if (t.k === 'thing' || t.k === 'family') {
      const ids = new Set(t.k === 'family' ? familyMembers(doc, t.id) : [t.id])
      return [(f) => idsIn(f).some((id) => ids.has(id))]
    }
    return t.k === 'text' ? [(f) => fold(t.id).split(/\s+/).every((w) => fold(f.text).includes(w))] : []
  })
  return tests.length ? facts.filter((f) => tests.every((is) => is(f))) : facts
}

// ---------------------------------------------------------------- connected or not

/** Whether somebody has to say something about it: it is connected with nothing, or it is not sure with whom. */
export const isOpen = (f: Fact) => !idsIn(f).length || f.links.some((l) => l.words && (!l.ids.length || l.guess))

// ---------------------------------------------------------------- write

const addMention = (doc: Y.Doc, user: string, t: YThing, m: ReadMention, value: string) =>
  addProp(doc, user, t, 'mention', { value, label: m.words, extra: { ...(m.words ? { pos: String(m.at) } : {}), ...(m.guess ? { guess: '1' } : {}), ...(m.many ? { many: '1' } : {}), ...(m.stance ? { stance: m.stance } : {}) } })

/** Puts what was read from the sentence next to it, in place of what stood there. */
export function applyReading(doc: Y.Doc, user: string, id: string, r: Reading, by: 'rules' | 'ai' | 'local' | 'hand') {
  const t = getThing(doc, id)
  if (!t) return
  const text = val(t, 'text')
  doc.transact(() => {
    for (const key of ['about', 'mention']) for (const [p] of propsOf(t, key)) removeProp(doc, user, t, p)
    for (const a of r.about) addProp(doc, user, t, 'about', { value: a })
    let pos = 0
    for (const m of r.mentions) {
      const value = m.id ?? (m.thing ? topicFor(doc, user, m.thing) : '')
      const at = m.at ?? (m.words ? text.indexOf(m.words, pos) : -1)
      if (m.words && at < 0) continue
      if (m.at === undefined && at >= 0) pos = at + m.words.length
      addMention(doc, user, t, { ...m, at }, value)
    }
    setVal(doc, user, t, 'asks', '1')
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
}
export const newDraft = (text = '', on: string[] = []): Draft => ({ text, fixed: [], skip: [], on })

/** Whom the last fact this person wrote is about, if that was just now: "sein" may mean them. */
function justBefore(doc: Y.Doc, writer: string, at: number, not = '') {
  const last = liveFacts(doc).find((f) => f.id !== not && f.by === writer && f.at <= at && f.about.length)
  return last && at - last.at < 3_600_000 && last.about.length === 1 && last.about[0] !== writer && !mediaIn(last.about[0]) ? last.about[0] : ''
}
/** Relatives of somebody by what they are called; 'partner': a couple now. */
const relativesCalled = (doc: Y.Doc) => (owner: string, name: string) =>
  liveThings(doc, KIND.person).flatMap(([id]) => (id !== owner && (name === 'partner' ? relationOf(doc, id, owner).kind === 'partner' : kinName(doc, id, owner) === name) ? [id] : []))

/** What a sentence says, with what is settled about it. */
export function readDraft(doc: Y.Doc, writer: string, { text, fixed, skip, on }: Draft, { at = Date.now(), id = '' }: { /** when it was written, and which fact it is */ at?: number; id?: string } = {}): Reading {
  const options: ReadOptions = {
    writer,
    today: new Date(at),
    on: on[0],
    fixed: fixed.map((f) => ({ ...f, person: f.ask || anyPerson(doc, f.ids) })),
    skip,
    before: justBefore(doc, writer, at, id),
    kin: relativesCalled(doc),
    rank: (x) => relevance(doc, x, writer),
  }
  const r = readFact(text, knownNames(doc), options)
  if (on.length > 1 && r.about[0] === on[0]) return { ...r, about: [...new Set([...r.about, ...on])] }
  // written on a page without naming it: it stays there, also where it is about somebody else
  const left = on.filter((x) => !r.mentions.some((m) => m.id === x))
  return left.length ? { ...r, mentions: [...r.mentions, ...left.map((x) => ({ words: '', id: x }))] } : r
}

const spanOf = (l: FactLink): Span => ({ from: l.at, to: l.at + l.words.length, ids: l.ids, ...(l.guess ? { guess: true } : {}), ...(l.many ? { many: true } : {}), ...(l.guess || !l.ids.length ? { ask: true } : {}) })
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

/** Adds a fact and reads it on the device; gives its id (sources are added to the thing itself, see sources.ts). */
export function createFact(doc: Y.Doc, user: string, { text = '', about = [], draft }: { text?: string; /** whom it is about, where the sentence itself does not say it (their page) */ about?: string[]; draft?: Draft }): string {
  let id = ''
  const d = trimmed(draft ?? newDraft(text, about))
  doc.transact(() => {
    id = createThing(doc, user, KIND.fact, [{ key: 'text', value: d.text }])
    applyReading(doc, user, id, readDraft(doc, user, d, { id }), 'rules')
  })
  return id
}
/** Without spaces around it. An "@" was only typed to find a name. */
function trimmed(d: Draft): Draft {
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
      const before = new Set(idsIn(f)), now = new Set(mentions.flatMap((m) => m.id ?? []))
      const same = [...before].every((id) => now.has(id)) && [...now].every((id) => before.has(id) || kindOf(getThing(doc, id)) !== KIND.person)
      const about = same ? f.about : r.about
      const old = (m: ReadMention) => f.mentions.find((x) => x.at === (m.at ?? -1) && x.words === m.words)
      const start = f.start, end = f.end
      applyReading(doc, user, f.id, { stance: f.stance, about, start, end, mentions: mentions.map((m) => ({ ...m, stance: old(m) ? old(m)!.stance : m.stance })) }, (f.read || 'rules') as 'rules' | 'ai' | 'local' | 'hand')
    }
    setVal(doc, user, f.t, 'checked', '1')
  })
}

/** What the rules say about a fact as it stands. */
export function readByRules(doc: Y.Doc, f: Fact): Reading {
  const fixed = f.links.filter((l) => l.words && l.at >= 0).map(spanOf)
  const r = readDraft(doc, f.by, { text: f.text, fixed, skip: [], on: pagesOf(f) }, f)
  return { ...r, about: f.about, mentions: f.mentions.map(({ id, words, at, guess, many, stance }) => ({ words, ...(at >= 0 ? { at } : {}), ...(id ? { id } : { ask: true }), ...(guess ? { guess } : {}), ...(many ? { many } : {}), ...(stance ? { stance } : {}) })) }
}

/** Facts from before people without a name were looked for: adds them, still open. Nothing else changes. */
export function askAboutOld(doc: Y.Doc, user: string) {
  const old = liveFacts(doc).filter((f) => f.by === user && !val(f.t, 'asks'))
  if (!old.length) return
  doc.transact(() => {
    for (const f of old) {
      setVal(doc, user, f.t, 'asks', '1')
      if (f.checked) continue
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

// ---------------------------------------------------------------- what somebody likes

/** What one person thinks of what, from all facts about them; `things`: what the opinion is about. */
export type Opinion = { stance: Stance; id: string; who: string; fact: Fact }
export function opinionsOf(doc: Y.Doc, who: string): Opinion[] {
  const out: Opinion[] = []
  for (const f of factsOf(doc, who)) {
    if (!f.about.includes(who)) continue
    for (const m of f.mentions) if (m.id && m.words && !f.about.includes(m.id)) out.push({ stance: m.stance || f.stance, id: m.id, who, fact: f })
  }
  return out
}

/** Attitudes that stand together, in the order they are shown. */
export const STANCE_GROUPS: { key: Stance; label: string }[] = [
  { key: 'avoid', label: 'Verträgt nicht' },
  { key: 'like', label: 'Mag' },
  { key: 'dislike', label: 'Mag nicht' },
  { key: 'wish', label: 'Wünscht sich' },
  { key: 'can', label: 'Kann' },
]

// ---------------------------------------------------------------- questions

const QUESTION = /^\s*(wer|wem|wen|was|welche\w*|wo|wann)(?![\p{L}])|\?\s*$/iu
export const isQuestion = (s: string) => QUESTION.test(s)

/** The facts that answer a question ("Wer mag Marmelade?"), or that contain the words. people: whom they are about. */
export function askFacts(doc: Y.Doc, question: string, user: string): { facts: Fact[]; people: string[] } {
  const all = liveFacts(doc), text = question.replace(/^\s*(wer|wem|wen|was|welche\w*|wo|wann)(?![\p{L}])/iu, '').replace(/\?\s*$/, '')
  const words = fold(question).split(/\s+/).filter(Boolean)
  if (!isQuestion(question)) return { facts: all.filter((f) => words.every((w) => fold([f.text, ...idsIn(f).map((id) => displayName(getThing(doc, id)))].join(' ')).includes(w))), people: [] }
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
  return { facts, people: /^\s*we[rmn](?![\p{L}])/iu.test(question) ? [...new Set(facts.flatMap((f) => f.about))].filter((id) => !mediaIn(id)) : [] }
}

// ---------------------------------------------------------------- suggestions

/** Something a fact says that has a field of its own in the address book. */
export type Suggestion = { key: string; fact: Fact; label: string; value: string; /** the two to connect, where the direction has to be chosen by hand */ pair?: [string, string]; accept: (user: string) => void }

export function suggestionsOf(doc: Y.Doc, f: Fact): Suggestion[] {
  const out: Suggestion[] = []
  const text = fold(f.text), who = f.about.length === 1 ? f.about[0] : ''
  const t = getThing(doc, who)
  // not while it is only likely that it is about them
  if (!t || kindOf(t) !== KIND.person || f.links.some((l) => l.guess && l.ids.includes(who))) return []
  const day = f.start || f.end
  if (/\bgeburtstag\b|\bgeboren\b/.test(text) && day && !dateWithLabel(t, 'Geburtstag')?.[1].get('value')) out.push({ key: `birthday:${day}`, fact: f, label: 'Geburtstag', value: day, accept: (user) => addProp(doc, user, t, 'date', { label: 'Geburtstag', value: day }) })
  for (const m of f.mentions) {
    const other = getThing(doc, m.id), kind = kindOf(other)
    if (m.guess || m.id === who || (kind !== KIND.person && kind !== KIND.org) || linksBetween(doc, who, m.id).length) continue
    const words = kind === KIND.org ? /\barbeite|\bstudier|\bmitglied|\bjobb?t\b|\bangestellt/ : /\bbefreundet\b|\bfreund|\bbruder|\bschwester|\bmutter\b|\bvater\b|\bsohn\b|\btochter\b|\bpartner|\bverheiratet|\bzusammen mit|\bkolleg|\bkennt\b/
    if (!words.test(text)) continue
    const c = liveCategories(doc).find((x) => x.label && !x.directed && text.includes(stem(x.label)))
    out.push({ key: `link:${m.id}`, fact: f, label: c?.label ?? 'Verbindung', value: displayName(other), ...(c ? {} : { pair: [who, m.id] as [string, string] }), accept: (user) => c && addLink(doc, user, who, m.id, c.id) })
  }
  const no = new Set(propsOf(f.t, 'dismissed').map(([, p]) => propValue(p)))
  return out.filter((s) => !no.has(s.key))
}
export const dismissSuggestion = (doc: Y.Doc, user: string, s: Suggestion) => addProp(doc, user, s.fact.t, 'dismissed', { value: s.key })
