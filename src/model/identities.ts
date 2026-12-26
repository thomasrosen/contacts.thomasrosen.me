import { tr } from '../i18n'
import type * as Y from 'yjs'
import type { Media } from './media'
import { linkMedia, mediaWith } from './mediaStore'
import { getThing, nickOf, resolveWho, val } from './ops'

/*
 * Some people are sometimes somebody else to look at: in drag, with a puppy mask or a fur suit.
 * Then they go by one of their nicknames there. Its entry is written at the connection between the
 * photo and the person (`as`); nothing chosen means as usual.
 */

/** What the photos without one are called when there are others. */
export const usualName = (doc: Y.Doc, thing: string) => val(getThing(doc, thing), 'givenName').trim() || tr('identity.everyday')

/** By which nickname somebody is on a photo; '' as usual. */
export function identityOn(doc: Y.Doc, m: Media, thing: string): string {
  for (const l of m.links) if (l.as && resolveWho(doc, l.thing) === thing) return nickOf(doc, l.thing, l.as)?.id ?? ''
  return ''
}

/** The nicknames somebody is on photos by, most photos first; empty for most people. */
export function identitiesOf(doc: Y.Doc, thing: string): string[] {
  const count = new Map<string, number>()
  for (const m of mediaWith(doc, thing)) {
    const as = identityOn(doc, m, thing)
    if (as) count.set(as, (count.get(as) ?? 0) + 1)
  }
  return [...count].sort((a, b) => b[1] - a[1]).map(([as]) => as)
}

/** Says by which nickname somebody is on a photo; '' as usual. */
export function setIdentity(doc: Y.Doc, m: Media, by: string, thing: string, as: string) {
  for (const { as: was, ...l } of m.links) if (resolveWho(doc, l.thing) === thing && (was ?? '') !== as) linkMedia(m.id, by, as ? { ...l, as } : l)
}
