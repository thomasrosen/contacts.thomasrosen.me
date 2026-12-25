import type * as Y from 'yjs'
import { catchUp, readFacts } from './ai'
import { MAX_FACTS, type FactReading, type FactToRead } from './aiTasks'
import { applyReading, liveFacts, readByRules, topics, type Fact } from './facts'
import type { Reading, ReadMention } from './factRead'
import { displayName, getThing, kindOf, setVal } from './ops'
import { KIND } from './schema'

/*
 * Facts the rules are not sure about (`unsure`, factRead.ts) are read again by an AI, all others
 * never leave the device. Each person's own device does it for what they wrote, so nothing is asked
 * twice. Offline, or when the free amount is used up, it is caught up later (catchUp in ai.ts).
 *
 * Of the address book only the names go along that stand in the sentence, and the most named things.
 */

const MAX_TOPICS = 60

type Open = { fact: Fact; rules: Reading }
/** What this person wrote and the rules may have got wrong. */
export function openFacts(doc: Y.Doc, user: string): Open[] {
  return liveFacts(doc)
    .filter((f) => f.by === user && f.read === 'rules')
    .map((fact) => ({ fact, rules: readByRules(doc, fact) }))
    .filter((o) => o.rules.unsure)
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

/** Both answers in one: names are what the rules know better, the meaning is what the AI does. */
export function joinReadings(text: string, rules: Reading, ai: FactReading, isThing: (id: string) => boolean = () => false): Reading {
  const at = (words: string) => text.indexOf(words)
  const meet = (a: string, b: string) => !!a && !!b && at(a) < at(b) + b.length && at(b) < at(a) + a.length
  const mentions: ReadMention[] = []
  // people, and names that several go by, stay as they were found; so do the pages it was written on
  for (const m of rules.mentions) {
    if (m.words && (m.thing || (m.id && isThing(m.id)))) continue
    const same = ai.mentions.find((x) => meet(x.words, m.words))
    const { stance: _, ...rest } = m
    mentions.push(same?.stance ? { ...rest, stance: same.stance } : rest)
  }
  for (const m of ai.mentions) if ((m.id || m.thing) && !mentions.some((x) => meet(x.words, m.words))) mentions.push(m)
  mentions.sort((a, b) => (a.words ? at(a.words) : text.length) - (b.words ? at(b.words) : text.length))
  const about = [...new Set(ai.about.flatMap((w) => mentions.find((m) => m.id && meet(m.words, w))?.id ?? []))]
  return { stance: ai.stance, mentions, about: about.length ? about : rules.about, start: ai.start ?? rules.start, end: ai.end ?? rules.end }
}

/** One request at a time, until nothing is open. */
async function readOpen(doc: Y.Doc, user: string, signal: AbortSignal) {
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
        if (answer) applyReading(doc, user, f.id, joinReadings(f.text, rules, answer, (id) => kindOf(getThing(doc, id)) === KIND.topic), 'ai')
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
      const facts = liveFacts(doc)
      if (facts !== last && openFacts(doc, user).length) work.wake()
      last = facts
    }, 1000)
  }
  doc.on('update', onUpdate)
  return () => {
    clearTimeout(timer)
    doc.off('update', onUpdate)
    work.stop()
  }
}
