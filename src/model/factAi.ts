import type * as Y from 'yjs'
import { catchUp, readFacts } from './ai'
import { factModel } from './aiLocal'
import { MAX_FACTS, type FactReading, type FactToRead } from './aiTasks'
import { joinLocal } from './factLocal'
import { knownNames } from './factNames'
import { applyReading, askAboutOld, liveFacts, readByRules, topics, type Fact } from './facts'
import type { Reading, ReadMention } from './factRead'
import { displayName, getThing, kindOf, setVal } from './ops'
import { KIND } from './schema'

/*
 * Facts the rules are not sure about (`unsure`, factRead.ts) are read again by an AI, all others
 * never leave the device. Each person's own device does it for what they wrote, so nothing is asked
 * twice. With the model on this device (factModel in aiLocal.ts) that one reads them instead, and
 * nothing goes to the cloud. Otherwise: offline, or when the free amount is used up, it is caught up later (catchUp in ai.ts).
 *
 * Of the address book only the names go along that stand in the sentence, and the most named things.
 */

const MAX_TOPICS = 60

const isTopic = (doc: Y.Doc, id: string) => kindOf(getThing(doc, id)) === KIND.topic

type Open = { fact: Fact; rules: Reading }
/** What this person wrote and the rules may have got wrong; `all`: also where they are sure. */
export function openFacts(doc: Y.Doc, user: string, all = false): Open[] {
  return liveFacts(doc)
    .filter((f) => f.by === user && f.read === 'rules')
    .map((fact) => ({ fact, rules: readByRules(doc, fact) }))
    .filter((o) => all || o.rules.unsure)
}

export function toRead(doc: Y.Doc, { fact, rules }: Open): FactToRead {
  const known = new Map(rules.mentions.flatMap((m) => (m.id && m.words ? [[m.id, displayName(getThing(doc, m.id))] as const] : [])))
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
export function joinReadings(text: string, rules: Reading, ai: FactReading, isThing: (id: string) => boolean = () => false, checked = false): Reading {
  const mentions: ReadMention[] = []
  // people, and names that several go by, stay as they were found; so do the pages it was written on
  for (const m of rules.mentions) {
    if (!checked && m.words && (m.thing || (m.id && isThing(m.id)))) continue
    const same = ai.mentions.find((x) => meet(text, x, m))
    const { stance: _, ...rest } = m
    mentions.push(same?.stance ? { ...rest, stance: same.stance } : rest)
  }
  if (!checked)
    for (const { person, broader: _, ...m } of ai.mentions) if ((m.id || m.thing || person) && !mentions.some((x) => meet(text, x, m))) mentions.push({ ...m, at: placeIn(text, m), ...(person ? { ask: true } : {}) })
  const last = (m: ReadMention) => (m.words ? placeIn(text, m) : text.length)
  mentions.sort((a, b) => last(a) - last(b))
  const about = checked ? [] : [...new Set(ai.about.flatMap((words) => mentions.flatMap((m) => (m.id && meet(text, m, { words }) ? [m.id] : []))))]
  return { stance: ai.stance, mentions, about: about.length ? about : rules.about, start: ai.start ?? rules.start, end: ai.end ?? rules.end }
}

/** The model on this device reads every new fact: that costs nothing, and nothing leaves the device. False: it does not work here. */
async function readHere(doc: Y.Doc, user: string, signal: AbortSignal): Promise<boolean> {
  for (;;) {
    // one by one, so that what is written now does not wait for all the old ones
    const [open] = openFacts(doc, user, true)
    if (!open) return true
    const [found] = (await factModel.ask([open.fact.text], signal)) ?? []
    signal.throwIfAborted()
    if (!found) return false
    const f = liveFacts(doc).find((x) => x.id === open.fact.id)
    if (!f || f.text !== open.fact.text || f.read !== 'rules') continue
    const rules = readByRules(doc, f)
    // a thing the rules made of a word is only their guess: the model may say that it is somebody
    const mentions = rules.mentions.map((m) => (m.id && m.words && !f.checked && isTopic(doc, m.id) ? { ...m, id: undefined, thing: displayName(getThing(doc, m.id)) } : m))
    applyReading(doc, user, f.id, joinLocal(f.text, { ...rules, mentions }, found, knownNames(doc), f.checked), 'local')
  }
}

/** One request at a time, until nothing is open. */
async function readOpen(doc: Y.Doc, user: string, signal: AbortSignal) {
  if (factModel.use.getState().state === 'ready') {
    // where it was chosen, no sentence goes to the cloud, also when it fails
    await readHere(doc, user, signal)
    return
  }
  for (;;) {
    const open = openFacts(doc, user).slice(0, MAX_FACTS)
    if (!open.length) return
    const answers = new Map((await readFacts(open.map((o) => toRead(doc, o)), signal)).map((a) => [a.id, a]))
    signal.throwIfAborted()
    const now = new Map(liveFacts(doc).map((f) => [f.id, f]))
    doc.transact(() => {
      for (const { fact, rules } of open) {
        const f = now.get(fact.id), answer = answers.get(fact.id)
        // changed or corrected in the meantime
        if (!f || f.text !== fact.text || f.read !== 'rules') continue
        if (answer) applyReading(doc, user, f.id, joinReadings(f.text, rules, answer, (id) => isTopic(doc, id), f.checked), 'ai')
        else setVal(doc, user, f.t, 'read', 'asked')
      }
    })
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
      if (facts !== last && openFacts(doc, user, factModel.usable()).length) work.wake()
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
