import * as Y from 'yjs'
import { areasIn, type AreaInfo } from './list'
import { givenIn, viewerOf } from './rights'
import { CLIENTS, certOf } from './scope'

/*
 * Which areas are worth showing: those with something in them whoever looks can see. That the others are there is
 * no secret, but they only stand in the way: somebody's own area nobody ever used, one a person was taken out of.
 */

/** Whether a client wrote an entry that is still there, of something that is not deleted. Stops at the first. */
function wroteAny(doc: Y.Doc, client: number) {
  for (const s of doc.store.clients.get(client) ?? []) {
    if (!(s instanceof Y.Item) || s.deleted || s.parentSub === null || !(s.content instanceof Y.ContentType) || !(s.content.type instanceof Y.Map)) continue
    const up = (s.parent as Y.AbstractType<unknown>)._item
    if (up?.parentSub === 'props' && up.parent instanceof Y.Map && !s.content.type.get('deletedAt') && !up.parent.get('deletedAt')) return true
  }
  return false
}
const known = new WeakMap<Y.Doc, { full?: Set<string> }>()
/** The areas with entries in them. Kept until something changes. */
export function filledAreas(doc: Y.Doc): Set<string> {
  let kept = known.get(doc)
  if (!kept) {
    known.set(doc, (kept = {}))
    const mine = kept
    doc.on('afterTransaction', (t: Y.Transaction) => {
      if (t.changed.size) mine.full = undefined
    })
  }
  if (kept.full) return kept.full
  const full = new Set<string>()
  for (const [client, said] of doc.getMap<unknown>(CLIENTS)) {
    const scope = certOf(said)?.scope
    if (scope && !full.has(scope) && wroteAny(doc, Number(client))) full.add(scope)
  }
  // inside of a transaction the next line may write more
  if (!doc._transaction) kept.full = full
  return full
}

/** The areas somebody can see something in. `files`: those photos and files lie in. */
export const areasShown = (doc: Y.Doc, files?: ReadonlySet<string>): AreaInfo[] => {
  const full = filledAreas(doc)
  return areasIn(doc).filter((a) => full.has(a.id) || files?.has(a.id))
}
/** Those to choose from: also empty ones whoever looks was given a right in, or nobody could ever put something there. */
export const areasToPick = (doc: Y.Doc, files?: ReadonlySet<string>): AreaInfo[] => {
  const me = viewerOf(doc)?.user, full = filledAreas(doc)
  return areasIn(doc).filter((a) => !me || full.has(a.id) || files?.has(a.id) || !!givenIn(doc, a.id, me))
}
