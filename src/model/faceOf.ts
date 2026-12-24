import type * as Y from 'yjs'
import { openFaces } from './faces'
import type { Media, Shape } from './media'
import { getThing, isDeleted, kindOf, resolveWho } from './ops'
import { KIND } from './schema'

/** One face is the subject of a picture when the next one is much smaller. */
const BIGGER = 1.8

/**
 * Where somebody or something is in a picture: the spot marked for them, else the face it can only
 * be: they are the only person without a spot, and one face is free or by far the biggest.
 */
export function spotOn(doc: Y.Doc, m: Media, thing: string): Shape | undefined {
  const own = m.links.filter((l) => l.thing && resolveWho(doc, l.thing) === thing)
  const marked = own.find((l) => l.shape)?.shape
  if (marked || !own.length) return marked
  const loose = new Set<string>()
  for (const l of m.links) {
    if (!l.thing || l.shape) continue
    const who = resolveWho(doc, l.thing), t = getThing(doc, who)
    if (!isDeleted(t) && kindOf(t) === KIND.person) loose.add(who)
  }
  if (loose.size !== 1 || !loose.has(thing)) return
  const [first, second] = openFaces(m).map((f) => f.face).sort((a, b) => b.r - a.r)
  if (first && (!second || first.r > second.r * BIGGER)) return { t: 'circle', x: first.x, y: first.y, r: first.r }
}
