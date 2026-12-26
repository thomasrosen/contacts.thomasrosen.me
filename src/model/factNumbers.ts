import type { Fact, FactLink, Suggestion, SuggestionPart } from './facts'
import { fold } from './text'

/*
 * The small numbers that say which words of a fact a suggestion below it is about. Whoever is named
 * twice has the same number twice, and a number stands at every suggestion it has to do with.
 */

const keyOf = (l: FactLink) => (l.ids.length ? l.ids.join('|') : `new:${fold(l.name || l.words)}`)
/** The words a part of a suggestion stands for: the ones that mean only that, before "die Familie". */
function linkOf(f: Fact, p: SuggestionPart) {
  const at = p.at === undefined ? undefined : f.links.find((l) => l.words && l.at === p.at)
  return at ?? (p.id ? f.links.filter((l) => l.words && l.ids.includes(p.id!)).sort((a, b) => a.ids.length - b.ids.length || a.at - b.at)[0] : undefined)
}

export type Numbers = { ofLink: (l: FactLink) => number | undefined; ofPart: (p: SuggestionPart) => number | undefined; /** the words for it in the sentence */ words: (p: SuggestionPart) => string }
export function numbersOf(f: Fact, suggestions: Suggestion[]): Numbers {
  const used = new Set(suggestions.flatMap((s) => s.parts.flatMap((p) => linkOf(f, p) ?? [])).map(keyOf))
  const order = [...new Set(f.links.filter((l) => l.words).sort((a, b) => a.at - b.at).map(keyOf))].filter((k) => used.has(k))
  const no = (l?: FactLink) => (l && order.includes(keyOf(l)) ? order.indexOf(keyOf(l)) + 1 : undefined)
  return { ofLink: no, ofPart: (p) => no(linkOf(f, p)), words: (p) => linkOf(f, p)?.words ?? '' }
}
