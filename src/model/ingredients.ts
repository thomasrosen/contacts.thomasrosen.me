import type * as Y from 'yjs'
import { guideIn, needsIn } from './guide'
import type { Media } from './media'
import { guideLabel } from './mediaLabels'
import { guideLabels } from './places'
import { foundIn, textOf, type FileName } from './textFind'
import { stem, topicFor } from './topics'

/*
 * What a recipe needs as things of the address book: a tap on "Hefe" leads to what is known about it, with
 * a picture. Those that are there are linked like every other name (textFind.ts); here are those that are not.
 */

/** Names of ingredients or material that nothing in the address book has. */
export function newNeeds(doc: Y.Doc, m: Media, parts: { text: string }[], files?: FileName[]): string[] {
  const kind = guideLabel(m, guideLabels(doc)), needs = kind ? needsIn(guideIn(textOf(parts), kind)) : []
  if (!needs.some((n) => n.names.length && !n.ids.length)) return []
  const known = foundIn(doc, m, parts, files).filter((f) => f.kind === 'thing').map((f) => stem(f.words)), out = new Map<string, string>()
  for (const n of needs) if (!n.ids.length) for (const name of n.names) if (!known.includes(stem(name)) && !out.has(stem(name))) out.set(stem(name), name)
  return [...out.values()]
}
/** Makes things of them. After that they are found in the text like all others. */
export const makeNeeds = (doc: Y.Doc, user: string, names: string[]) => doc.transact(() => names.map((name) => topicFor(doc, user, name)))
