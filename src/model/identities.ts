import { tr } from '../i18n'
import type * as Y from 'yjs'
import type { Media } from './media'
import type { Counts } from './mediaFar'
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

/** Whom and which of their nicknames a tag of the database means (`as:`, server/mediaFind.ts). */
export function identityOfTag(doc: Y.Doc, tag: string, thing: string): string {
  const [who, as] = tag.split('/')
  return resolveWho(doc, who) === thing ? (nickOf(doc, who, as)?.id ?? '') : ''
}

/** The nicknames somebody is on photos by, most photos first; empty for most people. `far`: as the database counted them (useNicksOn, mediaMany.ts). */
export function identitiesOf(doc: Y.Doc, thing: string, far?: Counts): string[] {
  const count = new Map<string, number>()
  const add = (as: string, n: number) => as && count.set(as, (count.get(as) ?? 0) + n)
  if (far) for (const [tag, n] of far) add(identityOfTag(doc, tag, thing), n)
  else for (const m of mediaWith(doc, thing)) add(identityOn(doc, m, thing), 1)
  return [...count].sort((a, b) => b[1] - a[1]).map(([as]) => as)
}

/** Says by which nickname somebody is on a photo; '' as usual. */
export function setIdentity(doc: Y.Doc, m: Media, by: string, thing: string, as: string) {
  for (const { as: was, ...l } of m.links) if (resolveWho(doc, l.thing) === thing && (was ?? '') !== as) linkMedia(m.id, by, as ? { ...l, as } : l)
}
