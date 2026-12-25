import type * as Y from 'yjs'
import type { Media } from './media'
import { library, linkMedia, mediaWith } from './mediaStore'
import { resolveWho } from './ops'

/*
 * Some people are sometimes somebody else to look at: in drag, with a puppy mask or a fur suit.
 * Such an identity is a word at the connection between a photo and the person (`as`), so it is
 * there as long as a photo shows it. Nothing else about the person changes.
 */

/** What the photos without one are called when there are others. */
export const USUAL = 'Alltag'
const SUGGESTED = ['Drag', 'Puppy', 'Furry']

/** As whom somebody is on a photo; '' as usual. */
export const identityOn = (doc: Y.Doc, m: Media, thing: string) => m.links.find((l) => l.as && resolveWho(doc, l.thing) === thing)?.as ?? ''

/** The identities somebody has, most photos first; empty for most people. */
export function identitiesOf(doc: Y.Doc, thing: string): string[] {
  const count = new Map<string, number>()
  for (const m of mediaWith(doc, thing)) {
    const as = identityOn(doc, m, thing)
    if (as) count.set(as, (count.get(as) ?? 0) + 1)
  }
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name)
}

/** To choose from: their own, then what others have, then a few common ones. */
export function identityChoices(doc: Y.Doc, thing: string): string[] {
  const others = new Set<string>()
  for (const m of library().live) for (const l of m.links) if (l.as) others.add(l.as)
  return [...new Set([...identitiesOf(doc, thing), ...SUGGESTED, ...others])].slice(0, 8)
}

/** Says as whom somebody is on a photo; '' as usual. */
export function setIdentity(doc: Y.Doc, m: Media, by: string, thing: string, as: string) {
  for (const { as: was, ...l } of m.links) if (resolveWho(doc, l.thing) === thing && (was ?? '') !== as) linkMedia(m.id, by, as ? { ...l, as } : l)
}
