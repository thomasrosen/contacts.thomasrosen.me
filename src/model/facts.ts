import type * as Y from 'yjs'
import { knownNames } from './factNames'
import { readFact, type Reading, type Stance } from './factRead'
import { addLink, addProp, createThing, dateVal, dateWithLabel, displayName, getThing, isDeleted, kindOf, linksBetween, liveCategories, liveThings, memoDoc, propsOf, propValue, removeProp, resolveWho, setDate, setVal, val } from './ops'
import { KIND, type YThing } from './schema'
import { fold } from './text'

/*
 * Facts: what is known about somebody or something, as plain sentences ("Thomas mag Marmelade").
 *
 * The sentence (`text`) is what counts. What is read from it stands next to it and is replaced
 * whenever the sentence changes:
 * - `about`: whom it is about (an id each)
 * - `mention`: who or what is named (value: the id, label: the words). Without an id several people
 *   go by that name; without words it is the page it was written on. `stance` on it where it differs from the fact's own.
 * - `stance`: what they think of it, see factRead.ts; dates "Beginn" and "Ende" like everywhere else.
 * - `read`: by what it was read: 'rules' on the device, 'ai' (see factAi.ts), 'asked' when that had
 *   no answer, or 'hand' once somebody corrected it.
 * - `dismissed`: suggestions made from it that were turned down.
 * "Ich" is whoever wrote it (createdBy). Things (kind `topic`) come into being by being named.
 */

export type Mention = { propId: string; id: string; words: string; stance: Stance }
export type Fact = { id: string; t: YThing; text: string; stance: Stance; about: string[]; mentions: Mention[]; start: string; end: string; by: string; at: number; read: string }

const FACT_KEYS = ['text', 'about', 'mention', 'stance', 'date', 'read', 'dismissed']

function factOf(doc: Y.Doc, id: string, t: YThing): Fact {
  const alive = (x: string) => {
    const now = x && resolveWho(doc, x)
    return now && !isDeleted(getThing(doc, now)) ? now : ''
  }
  return {
    id,
    t,
    text: val(t, 'text'),
    stance: val(t, 'stance') as Stance,
    about: [...new Set(propsOf(t, 'about').map(([, p]) => alive(propValue(p))).filter(Boolean))],
    mentions: propsOf(t, 'mention').map(([propId, p]) => ({ propId, id: alive(propValue(p)), words: String(p.get('label') ?? ''), stance: (p.get('stance') as Stance) ?? '' })),
    start: dateVal(t, 'start'),
    end: dateVal(t, 'end'),
    by: resolveWho(doc, t.get('createdBy')),
    at: (t.get('createdAt') as number) ?? 0,
    read: val(t, 'read'),
  }
}

/** All facts, the newest first. */
export const liveFacts = (doc: Y.Doc): Fact[] =>
  memoDoc(doc, 'facts', { keys: FACT_KEYS }, () => liveThings(doc, KIND.fact).map(([id, t]) => factOf(doc, id, t)).sort((a, b) => b.at - a.at))

const idsIn = (f: Fact) => [...f.about, ...f.mentions.map((m) => m.id).filter(Boolean)]

const factIndex = (doc: Y.Doc) =>
  memoDoc(doc, 'factIndex', { keys: FACT_KEYS }, () => {
    const out = new Map<string, Fact[]>()
    for (const f of liveFacts(doc)) for (const id of new Set(idsIn(f))) out.set(id, [...(out.get(id) ?? []), f])
    return out
  })
/** The facts that are about somebody or something, or name them. */
export const factsOf = (doc: Y.Doc, id: string): Fact[] => factIndex(doc).get(id) ?? []

// ---------------------------------------------------------------- things

/** "Oliven" and "Olive" are the same thing. */
const stem = (s: string) => fold(s.trim()).replace(/(?<=.{3})(?:en|n|e|s)$/, '')

function topicFor(doc: Y.Doc, user: string, name: string, broader?: string): string {
  const found = liveThings(doc, KIND.topic).find(([, t]) => stem(val(t, 'label')) === stem(name))
  const id = found?.[0] ?? createThing(doc, user, KIND.topic, [{ key: 'label', value: name.trim() }])
  const t = getThing(doc, id)!
  if (broader && stem(broader) !== stem(name) && !val(t, 'broader')) setVal(doc, user, t, 'broader', topicFor(doc, user, broader))
  return id
}

/** Things named by at least one fact, with how many; the most named first. */
export const topics = (doc: Y.Doc): { id: string; name: string; count: number }[] =>
  memoDoc(doc, 'topics', { keys: [...FACT_KEYS, 'label'] }, () =>
    liveThings(doc, KIND.topic)
      .map(([id, t]) => ({ id, name: displayName(t), count: factsOf(doc, id).length }))
      .filter((t) => t.count)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'de')),
  )

// ---------------------------------------------------------------- write

/** Puts what was read from the sentence next to it, in place of what stood there. */
export function applyReading(doc: Y.Doc, user: string, id: string, r: Reading, by: 'rules' | 'ai' | 'hand') {
  const t = getThing(doc, id)
  if (!t) return
  doc.transact(() => {
    for (const key of ['about', 'mention']) for (const [p] of propsOf(t, key)) removeProp(doc, user, t, p)
    for (const a of r.about) addProp(doc, user, t, 'about', { value: a })
    for (const m of r.mentions) {
      const value = m.id ?? (m.thing ? topicFor(doc, user, m.thing, m.broader) : '')
      addProp(doc, user, t, 'mention', { value, label: m.words, extra: m.stance ? { stance: m.stance } : {} })
    }
    setVal(doc, user, t, 'stance', r.stance)
    setVal(doc, user, t, 'read', by)
    if (r.start || dateVal(t, 'start')) setDate(doc, user, t, 'start', r.start ?? '')
    if (r.end || dateVal(t, 'end')) setDate(doc, user, t, 'end', r.end ?? '')
  })
}

export type NewFact = {
  text: string
  /** whom it is about, where the sentence itself does not say it (their page) */
  about?: string[]
  /** names that were chosen from the list while typing */
  picked?: { words: string; id: string }[]
}

function read(doc: Y.Doc, writer: string, text: string, on: string[], picked: NewFact['picked'] = []): Reading {
  const chosen = picked.filter((p) => text.includes(p.words)).map((p) => ({ name: p.words, ids: [p.id], person: kindOf(getThing(doc, p.id)) === KIND.person }))
  const r = readFact(text, [...chosen, ...knownNames(doc)], { writer, on: on[0] })
  if (on.length > 1 && r.about[0] === on[0]) return { ...r, about: [...new Set([...r.about, ...on])] }
  // written on a page without naming it: it stays there, also where it is about somebody else
  const left = on.filter((id) => !r.about.includes(id) && !r.mentions.some((m) => m.id === id))
  return left.length ? { ...r, mentions: [...r.mentions, ...left.map((id) => ({ words: '', id }))] } : r
}
/** The pages a fact belongs to without naming them. */
const writtenOn = (f: Fact) => [...f.about.filter((a) => !f.mentions.some((m) => m.id === a)), ...f.mentions.flatMap((m) => (m.words ? [] : [m.id]))].filter(Boolean)
/** What the rules say about a fact as it stands. */
export const readByRules = (doc: Y.Doc, f: Fact): Reading => read(doc, f.by, f.text, writtenOn(f), f.mentions.flatMap((m) => (m.words && m.id ? [{ words: m.words, id: m.id }] : [])))

/** Adds a fact and reads it on the device; gives its id (sources are added to the thing itself, see sources.ts). */
export function createFact(doc: Y.Doc, user: string, { text, about = [], picked }: NewFact): string {
  let id = ''
  const plain = text.trim().replace(/@(?=[\p{L}])/gu, '')
  doc.transact(() => {
    id = createThing(doc, user, KIND.fact, [{ key: 'text', value: plain }])
    applyReading(doc, user, id, read(doc, user, plain, about, picked), 'rules')
  })
  return id
}

export function changeFact(doc: Y.Doc, user: string, f: Fact, text: string, picked?: NewFact['picked']) {
  const plain = text.trim().replace(/@(?=[\p{L}])/gu, '')
  if (!plain || plain === f.text) return
  doc.transact(() => {
    setVal(doc, user, f.t, 'text', plain)
    applyReading(doc, user, f.id, read(doc, f.by, plain, writtenOn(f), picked), 'rules')
  })
}

/** Says who is meant by a name that several go by. */
export function chooseMention(doc: Y.Doc, user: string, f: Fact, propId: string, id: string) {
  const known = f.mentions.flatMap((m) => (m.propId === propId ? [{ words: m.words, id }] : m.words && m.id ? [{ words: m.words, id: m.id }] : []))
  applyReading(doc, user, f.id, read(doc, f.by, f.text, writtenOn(f), known), 'hand')
}
/** Who goes by the name of a mention that is still open. */
export const whoMaybe = (doc: Y.Doc, words: string) => knownNames(doc).find((k) => k.ids.length > 1 && fold(words).replace(/['’]?s$/, '') === fold(k.name).replace(/s$/, ''))?.ids ?? []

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

/** This and everything that is a kind of it ("Süßes": also Marmelade). */
function withNarrower(doc: Y.Doc, id: string): Set<string> {
  const all = new Set([id])
  const ts = liveThings(doc, KIND.topic)
  for (let n = 0; n !== all.size; ) {
    n = all.size
    for (const [k, t] of ts) if (all.has(val(t, 'broader'))) all.add(k)
  }
  return all
}

/** The facts that answer a question ("Wer mag Marmelade?"), or that contain the words. people: whom they are about. */
export function askFacts(doc: Y.Doc, question: string, user: string): { facts: Fact[]; people: string[] } {
  const all = liveFacts(doc), text = question.replace(/^\s*(wer|wem|wen|was|welche\w*|wo|wann)(?![\p{L}])/iu, '').replace(/\?\s*$/, '')
  const words = fold(question).split(/\s+/).filter(Boolean)
  if (!isQuestion(question)) return { facts: all.filter((f) => words.every((w) => fold([f.text, ...idsIn(f).map((id) => displayName(getThing(doc, id)))].join(' ')).includes(w))), people: [] }
  // a word in front, so that the first noun does not count as the start of a sentence
  const r = readFact(`x ${text.trim()}`, knownNames(doc), { writer: user })
  const wanted = r.mentions.flatMap((m) => (m.id ? [withNarrower(doc, m.id)] : m.maybe ? [new Set(m.maybe)] : []))
  const unknown = r.mentions.flatMap((m) => (m.thing ? [stem(m.thing)] : []))
  const fits = (a: Stance) => !r.stance || r.stance === 'has' || r.stance === 'does' || a === r.stance || (r.stance === 'dislike' && a === 'avoid')
  if (!wanted.length && !unknown.length && !r.stance) return { facts: [], people: [] }
  const facts = all.filter((f) => {
    const ids = idsIn(f)
    if (!wanted.every((w) => ids.some((id) => w.has(id))) || !unknown.every((w) => fold(f.text).includes(w))) return false
    const named = f.mentions.filter((m) => !f.about.includes(m.id) && wanted.some((w) => w.has(m.id)))
    return named.length ? named.some((m) => fits(m.stance || f.stance)) : fits(f.stance) || f.mentions.some((m) => m.stance && fits(m.stance))
  })
  return { facts, people: /^\s*we[rmn](?![\p{L}])/iu.test(question) ? [...new Set(facts.flatMap((f) => f.about))] : [] }
}

// ---------------------------------------------------------------- suggestions

/** Something a fact says that has a field of its own in the address book. */
export type Suggestion = { key: string; fact: Fact; label: string; value: string; /** the two to connect, where the direction has to be chosen by hand */ pair?: [string, string]; accept: (user: string) => void }

export function suggestionsOf(doc: Y.Doc, f: Fact): Suggestion[] {
  const out: Suggestion[] = []
  const text = fold(f.text), who = f.about.length === 1 ? f.about[0] : ''
  const t = getThing(doc, who)
  if (!t || kindOf(t) !== KIND.person) return []
  const day = f.start || f.end
  if (/\bgeburtstag\b|\bgeboren\b/.test(text) && day && !dateWithLabel(t, 'Geburtstag')?.[1].get('value')) out.push({ key: `birthday:${day}`, fact: f, label: 'Geburtstag', value: day, accept: (user) => addProp(doc, user, t, 'date', { label: 'Geburtstag', value: day }) })
  for (const m of f.mentions) {
    const other = getThing(doc, m.id), kind = kindOf(other)
    if (m.id === who || (kind !== KIND.person && kind !== KIND.org) || linksBetween(doc, who, m.id).length) continue
    const words = kind === KIND.org ? /\barbeite|\bstudier|\bmitglied|\bjobb?t\b|\bangestellt/ : /\bbefreundet\b|\bfreund|\bbruder|\bschwester|\bmutter\b|\bvater\b|\bsohn\b|\btochter\b|\bpartner|\bverheiratet|\bzusammen mit|\bkolleg|\bkennt\b/
    if (!words.test(text)) continue
    const c = liveCategories(doc).find((x) => x.label && !x.directed && text.includes(stem(x.label)))
    out.push({ key: `link:${m.id}`, fact: f, label: c?.label ?? 'Verbindung', value: displayName(other), ...(c ? {} : { pair: [who, m.id] as [string, string] }), accept: (user) => c && addLink(doc, user, who, m.id, c.id) })
  }
  const no = new Set(propsOf(f.t, 'dismissed').map(([, p]) => propValue(p)))
  return out.filter((s) => !no.has(s.key))
}
export const dismissSuggestion = (doc: Y.Doc, user: string, s: Suggestion) => addProp(doc, user, s.fact.t, 'dismissed', { value: s.key })
