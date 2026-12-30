import type * as Y from 'yjs'
import { rightIn, viewerOf } from './rights'
import { areaOfEntry, personOfClient } from './route'

/*
 * Taking out: an entry leaves its area, or an object goes as a whole. Whoever writes in an area can add and
 * change; taking out is for who moderates the area, and for whoever entered it themselves. The server decides
 * (src/server/scopes.ts, rule 5), and what it refuses holds up everything that device sends afterwards. So the
 * app asks here before it writes.
 */

export type Refusal = 'entry' | 'thing' | 'merge' | 'read' | 'file'
const SAYS: Record<Refusal, string> = {
  entry: 'You can add and change here, but only take out what you entered yourself. A moderator of the area can take this out.',
  thing: 'You can only delete or restore this as a whole if you may take out everything that is entered about it: what you entered yourself, and everything in the areas you moderate.',
  merge: 'Merging two into one is for who manages the whole address book.',
  read: 'You can read this, not change it: for that you have to be able to write in one of its areas.',
  file: 'You can only take out or delete a photo or file that you added yourself. A moderator of its areas can do it.',
}
/** Something was to be taken out by somebody who may not. Nothing was changed. */
export class NotYours extends Error {
  readonly what: Refusal
  constructor(what: Refusal) {
    super(SAYS[what])
    this.what = what
  }
}

type Entry = Y.Map<unknown>
/** Whether whoever looks may take this entry out of its area. */
export function mayTakeOut(entry: Entry): boolean {
  const doc = entry.doc, viewer = doc && viewerOf(doc)
  if (!doc || !viewer || viewer.admin) return true
  const area = areaOfEntry(entry)
  if (area && rightIn(doc, area) === 'moderate') return true
  return !!entry._item && !!area && !!rightIn(doc, area) && rightIn(doc, area) !== 'read' && personOfClient(doc, entry._item.id.client) === viewer.user
}
/** Whether they may delete the object as a whole, or bring it back: everything that is entered about it. */
export function mayTakeOutThing(t: Y.Map<unknown>): boolean {
  const doc = t.doc, viewer = doc && viewerOf(doc)
  if (!doc || !viewer || viewer.admin) return true
  const props = t.get('props') as Y.Map<Entry> | undefined
  // an object they have nothing of: somebody else does
  if (![...(props?.values() ?? [])].some((p) => !p.get('deletedAt')) && t.get('createdBy') !== viewer.user) return false
  for (const p of props?.values() ?? []) if (!mayTakeOut(p)) return false
  return true
}
/** Whether whoever looks manages the whole address book (or nobody said who looks). */
export const managesAll = (doc: Y.Doc) => !viewerOf(doc) || !!viewerOf(doc)!.admin

export function checkTakeOut(entry: Entry) {
  if (!mayTakeOut(entry)) throw new NotYours('entry')
}
export function checkTakeOutThing(t: Y.Map<unknown>) {
  if (!mayTakeOutThing(t)) throw new NotYours('thing')
}
