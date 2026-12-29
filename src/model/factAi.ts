import type * as Y from 'yjs'
import { create } from 'zustand'
import { isEnglish } from '../i18n/detect'
import { catchUp, factsAtHome, readFacts } from './ai'
import { factModel } from './aiLocal'
import { isSimple, MAX_FACTS, type FactReading, type FactToRead } from './aiTasks'
import { joinLocal } from './factLocal'
import { isDateId } from './factDates'
import { isPlaceId } from './factPlaces'
import { knownNames } from './factNames'
import { applyReading, askAboutOld, liveFacts, readByRules, topics, type Fact } from './facts'
import { POSSESSIVE, type Reading, type ReadMention } from './factRead'
import { isRelation, matchRelations, type NameKind } from './factRelations'
import { displayName, getThing, kindOf, setVal } from './ops'
import { KIND } from './schema'

/*
 * The rules read a fact at once (factRead.ts); then an AI says what each of its words is and who has
 * to do with whom (tags and relations, aiTasks.ts). What follows from that is worked out here and in
 * suggestionsOf (facts.ts). Each person's own device does it for what they wrote, so nothing is asked
 * twice. The best one that is there reads a fact, and the next one what it had no answer for:
 *   1. Apple's model on a Mac at home, only simple facts in English (factsAtHome in ai.ts)
 *   2. the model on this device, if somebody loaded it (factModel in aiLocal.ts): then nothing goes to the cloud
 *   3. the cloud. Offline, or when the free amount is used up, it is caught up later (catchUp in ai.ts).
 *
 * Of the address book only the names go along that stand in the sentence, and the most named things.
 */

const MAX_TOPICS = 60

const kindIn = (doc: Y.Doc, id: string) => {
  if (isPlaceId(id)) return KIND.place
  const kind = kindOf(getThing(doc, id))
  return kind === KIND.topic ? 'thing' : kind === KIND.person || kind === KIND.org || kind === KIND.place ? kind : ''
}
const isTopic = (doc: Y.Doc, id: string) => kindOf(getThing(doc, id)) === KIND.topic

type Open = { fact: Fact; rules: Reading }
/** What this person wrote and no AI has read yet. */
export function openFacts(doc: Y.Doc, user: string): Open[] {
  return liveFacts(doc)
    .filter((f) => f.by === user && f.read === 'rules')
    .map((fact) => ({ fact, rules: readByRules(doc, fact) }))
}

export function toRead(doc: Y.Doc, { fact, rules }: Open): FactToRead {
  const known = new Map(rules.mentions.flatMap((m) => (m.id && m.words && !isDateId(m.id) && !isPlaceId(m.id) ? [[m.id, displayName(getThing(doc, m.id))] as const] : [])))
  for (const t of topics(doc).slice(0, MAX_TOPICS)) known.set(t.id, t.name)
  const at = new Date(fact.at)
  return {
    id: fact.id,
    text: fact.text,
    writer: displayName(getThing(doc, fact.by)),
    known: [...known].map(([id, name]) => ({ id, name })),
    at: `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`,
  }
}

type Place = { words: string; at?: number }
const placeIn = (text: string, m: Place) => m.at ?? text.indexOf(m.words)
/** Whether both stand on the same letters. */
const meet = (text: string, a: Place, b: Place) => !!a.words && !!b.words && placeIn(text, a) < placeIn(text, b) + b.words.length && placeIn(text, b) < placeIn(text, a) + a.words.length

/** Both answers in one: names are what the rules know better, the meaning is what the AI does. `checked`: somebody already said who and what is meant. */
export function joinReadings(text: string, rules: Reading, ai: FactReading, kindIs: (id: string) => NameKind | 'thing' | '' = () => 'person', checked = false): Reading {
  // nothing in it was labelled: what the rules found is better than nothing
  if (!ai.mentions.length && !ai.tags.length) return rules
  const mentions: ReadMention[] = []
  // people, and names that several go by, stay as they were found; so do the pages it was written on
  for (const m of rules.mentions) {
    if (!checked && m.words && (m.thing || (m.id && kindIs(m.id) === 'thing'))) continue
    const same = ai.mentions.find((x) => meet(text, x, m))
    const { stance: _, ...rest } = m
    mentions.push({ ...rest, ...(same?.stance ? { stance: same.stance } : {}), ...(!m.id && !m.name && m.words && same?.name ? { words: same.words, at: placeIn(text, same), kind: same.kind, name: same.name } : {}) })
  }
  if (!checked)
    for (const { person, ...m } of ai.mentions) if ((m.id || m.thing || m.name || person) && !mentions.some((x) => meet(text, x, m))) mentions.push({ ...m, at: placeIn(text, m), ...(person ? { ask: true } : {}) })
  const marked = mentions.flatMap((m) => {
    if (!m.words) return []
    const from = placeIn(text, m), kind = m.kind ?? (m.id ? kindIs(m.id) : m.ask ? 'person' : '')
    return [{ from, to: from + m.words.length, kind, many: m.many }]
  })
  const labels = ai.tags.map((t) => ({ from: t.at, to: t.at + t.words.length, kind: t.kind }))
  const relations = matchRelations(text, marked, labels, (at) => (/^(?:mein|unser)/i.test(POSSESSIVE.exec(text.slice(0, at))?.[1] ?? '') ? 'me' : undefined))
  // the rules know some that the AI missed, but do not contradict it
  for (const r of rules.relations ?? []) if (!relations.some((x) => [x.a, x.b].includes(r.a) && [x.a, x.b].includes(r.b))) relations.push(r)
  // "Annas Bruder heißt Jonas": who the brother is is said, nobody has to be asked
  for (const l of labels) {
    const i = mentions.findIndex((m) => m.ask && !m.id && !m.name && placeIn(text, m) < l.to && placeIn(text, m) + m.words.length > l.from)
    if (i >= 0 && isRelation(l.kind) && relations.some((r) => r.kind === l.kind && r.a !== mentions[i].at)) mentions.splice(i, 1)
  }
  const last = (m: ReadMention) => (m.words ? placeIn(text, m) : text.length)
  mentions.sort((a, b) => last(a) - last(b))
  return { stance: ai.stance, mentions, relations, tags: ai.tags, about: rules.about, start: ai.start ?? rules.start, end: ai.end ?? rules.end }
}

const notReading = () => useFactsBeingRead.setState({ ids: [] })

/** The model on this device reads a fact: that costs nothing, and nothing leaves the device. False: it does not work here. */
async function readHere(doc: Y.Doc, user: string, { fact }: Open, signal: AbortSignal): Promise<boolean> {
  useFactsBeingRead.setState({ ids: [fact.id] })
  const [found] = (await factModel.ask([fact.text], signal).finally(notReading)) ?? []
  signal.throwIfAborted()
  if (!found) return false
  const f = liveFacts(doc).find((x) => x.id === fact.id)
  if (!f || f.text !== fact.text || f.read !== 'rules') return true
  const rules = readByRules(doc, f)
  // a thing the rules made of a word is only their guess: the model may say that it is somebody
  const mentions = rules.mentions.map((m) => (m.id && m.words && !f.checked && isTopic(doc, m.id) ? { ...m, id: undefined, thing: displayName(getThing(doc, m.id)) } : m))
  applyReading(doc, user, f.id, joinLocal(f.text, { ...rules, mentions }, found, knownNames(doc), f.checked), 'local')
  return true
}

/** The facts an AI is reading right now. */
export const useFactsBeingRead = create<{ ids: string[] }>(() => ({ ids: [] }))

/** Several facts at once, by `ask`. Gives the ids it had no answer for; undefined: nobody was there to answer. */
async function readTogether(doc: Y.Doc, user: string, open: Open[], ask: (items: FactToRead[], signal: AbortSignal) => Promise<FactReading[] | undefined>, signal: AbortSignal): Promise<string[] | undefined> {
  useFactsBeingRead.setState({ ids: open.map((o) => o.fact.id) })
  const found = await ask(open.map((o) => toRead(doc, o)), signal).finally(notReading)
  signal.throwIfAborted()
  if (!found) return undefined
  const answers = new Map(found.map((a) => [a.id, a])), now = new Map(liveFacts(doc).map((f) => [f.id, f]))
  doc.transact(() => {
    for (const { fact, rules } of open) {
      const f = now.get(fact.id), answer = answers.get(fact.id)
      // changed or corrected in the meantime
      if (f && answer && f.text === fact.text && f.read === 'rules') applyReading(doc, user, f.id, joinReadings(f.text, rules, answer, (id) => kindIn(doc, id), f.checked), 'ai')
    }
  })
  return open.flatMap(({ fact }) => (answers.has(fact.id) ? [] : [fact.id]))
}

/** so few at once at home that the first ones are soon there */
const AT_HOME = 5

/** One request at a time, until nothing is open. */
export async function readOpen(doc: Y.Doc, user: string, signal: AbortSignal) {
  /** nothing for the model at home, or it had no answer: for the next one */
  const passed = new Set<string>()
  let home = true
  for (;;) {
    const open = openFacts(doc, user)
    if (!open.length) return
    const simple: Open[] = []
    for (const o of home ? open : []) {
      if (simple.length === AT_HOME) break
      if (passed.has(o.fact.id)) continue
      if (isSimple(o.fact.text) && isEnglish(o.fact.text)) simple.push(o)
      else passed.add(o.fact.id)
    }
    if (simple.length) {
      const left = await readTogether(doc, user, simple, factsAtHome, signal)
      if (left) left.forEach((id) => passed.add(id))
      else home = false
    } else if (factModel.use.getState().state === 'ready') {
      // one by one, so that what is written now does not wait for all the old ones. Where this model was chosen, no sentence goes to the cloud, also when it fails
      if (!(await readHere(doc, user, open[0], signal))) return
    } else {
      const some = open.slice(0, MAX_FACTS), left = (await readTogether(doc, user, some, readFacts, signal)) ?? []
      const now = new Map(liveFacts(doc).map((f) => [f.id, f]))
      // nobody can read it: not asked again
      doc.transact(() => {
        for (const { fact } of some) {
          const f = now.get(fact.id)
          if (left.includes(fact.id) && f?.text === fact.text && f.read === 'rules') setVal(doc, user, f.t, 'read', 'asked')
        }
      })
    }
  }
}

/** Runs as long as the app is open; gives the function that ends it. */
export function readFactsWithAi(doc: Y.Doc, user: string): () => void {
  const work = catchUp((signal) => readOpen(doc, user, signal))
  let last = liveFacts(doc), timer: ReturnType<typeof setTimeout> | undefined
  const onUpdate = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      askAboutOld(doc, user)
      const facts = liveFacts(doc)
      if (facts !== last && openFacts(doc, user).length) work.wake()
      last = facts
    }, 1000)
  }
  doc.on('update', onUpdate)
  onUpdate()
  // just downloaded: it reads what is there already
  const off = factModel.use.subscribe((now, before) => now.state === 'ready' && before.state !== 'ready' && work.wake())
  return () => {
    clearTimeout(timer)
    doc.off('update', onUpdate)
    off()
    work.stop()
  }
}
