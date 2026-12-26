import type { LocalReading } from './aiLocal'
import type { Known } from './factNames'
import { SOMEBODY_WORD, type Reading, type ReadMention, type Stance } from './factRead'

/** Nobody in particular. */
const NOBODY = /^(?:jemand\p{L}*|niemand\p{L}*|man|alle[nrs]?|keine?r?|viele|leute|menschen|ich|mich|mir|du|dich|dir)$/iu
/** What may stand before the word itself: "der", "meine beste". */
const BEFORE = /^(?:(?:de[rmns]|die|das|ein\p{Ll}*|mein\p{Ll}*|sein\p{Ll}*|ihr\p{Ll}*|unser\p{Ll}*|\p{Ll}+) )+(?=\p{Lu})/u

/**
 * What the model on this device found (factModel in aiLocal.ts) together with what the rules did.
 * The rules stay as they are; the model adds people nobody recognised and things that were missed. Whose name it is only the address book knows.
 */
export function joinLocal(text: string, rules: Reading, found: LocalReading, known: Known[], checked = false): Reading {
  let mentions: ReadMention[] = [...rules.mentions]
  const meets = (m: ReadMention, from: number, to: number) => m.at !== undefined && !!m.words && m.at < to && m.at + m.words.length > from
  if (!checked) {
    for (const s of found.spans.filter((x) => x.kind === 'person')) {
      let from = s.from + (BEFORE.exec(text.slice(s.from, s.to))?.[0].length ?? 0)
      const { to } = s
      // "Annas beste Freundin": Anna is known already, the friend is not
      for (const m of mentions) if (meets(m, from, to) && !m.thing && m.at! + m.words.length < to) from = Math.max(from, m.at! + m.words.length + 1)
      from += BEFORE.exec(text.slice(from, to))?.[0].length ?? 0
      const words = text.slice(from, to)
      if (words.length < 2 || !/^\p{Lu}/u.test(words) || NOBODY.test(words) || mentions.some((m) => meets(m, from, to) && !m.thing)) continue
      // a name has no article and stands for itself: "Peter", not "der Nachbar" or "Annas Trainer"
      const named = from === s.from && !SOMEBODY_WORD.test(words)
      mentions = [...mentions.filter((m) => !meets(m, from, to)), { words, at: from, ask: true, ...(named ? { kind: 'person', name: words } : {}) }]
    }
    for (const s of found.spans.filter((x) => x.kind === 'thing')) {
      const from = s.from + (BEFORE.exec(text.slice(s.from, s.to))?.[0].length ?? 0), words = text.slice(from, s.to)
      if (words.length < 3 || !/^\p{Lu}/u.test(words) || NOBODY.test(words) || mentions.some((m) => meets(m, from, s.to))) continue
      const id = known.find((k) => k.loose && k.name.toLowerCase() === words.toLowerCase())?.ids[0]
      mentions.push({ words, at: from, ...(id ? { id } : { thing: words }) })
    }
    for (const s of found.spans.filter((x) => x.kind === 'org' || x.kind === 'place')) {
      const from = s.from + (BEFORE.exec(text.slice(s.from, s.to))?.[0].length ?? 0), words = text.slice(from, s.to)
      if (words.length < 2 || !/^\p{Lu}/u.test(words) || mentions.some((m) => meets(m, from, s.to) && !m.thing)) continue
      mentions = [...mentions.filter((m) => !meets(m, from, s.to)), { words, at: from, kind: s.kind as 'org' | 'place', name: words }]
    }
    mentions.sort((a, b) => (a.at ?? text.length) - (b.at ?? text.length))
  }
  return { ...rules, mentions, ...(!rules.stance && found.sure >= 0.9 ? { stance: found.stance as Stance } : {}) }
}
