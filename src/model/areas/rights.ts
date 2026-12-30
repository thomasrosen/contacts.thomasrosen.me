import type * as Y from 'yjs'
import { areaRoot, atLeast, INTO, isAreaId, isRight, MAIN, MEMBER, type Right } from './scope'

/*
 * Who looks at a document, and what they may do in which area. The page says who is signed in (`viewAs`), the
 * server says it for every request with an API key. Nobody said: whoever it is may everything, which is how the
 * server itself, the tests and the tools work.
 *
 * What stands here is what the app offers. What really arrives is decided by the server (src/server/scopes.ts).
 */

export type Viewer = { user: string; /** the super admin counts as moderating every area */ admin?: boolean }
const viewers = new WeakMap<Y.Doc, Viewer>()

export function viewAs(doc: Y.Doc, viewer: Viewer | undefined) {
  if (viewer) viewers.set(doc, viewer)
  else viewers.delete(doc)
}
export const viewerOf = (doc: Y.Doc) => viewers.get(doc)

/** The ids of all areas this document knows somebody in, without the deleted ones. */
export const areaIds = (doc: Y.Doc): string[] => knownAreas(doc).filter((a) => standsFor(doc, a) === a)
/** Those that were deleted: nobody is offered them any more, only what arrives late can still be in them. */
export const deletedAreas = (doc: Y.Doc): string[] => knownAreas(doc).filter((a) => standsFor(doc, a) !== a)
function knownAreas(doc: Y.Doc): string[] {
  const out: string[] = []
  for (const [name, root] of doc.share) {
    if (!name.startsWith('area/') || !isAreaId(name.slice(5))) continue
    // a root that was only asked for has nothing in it
    if ((root as Y.AbstractType<unknown>)._map.size) out.push(name.slice(5))
  }
  return out.sort()
}

/**
 * The area that took over everything from a deleted one, also over several deleted ones; any other area is
 * itself. Two people can delete two areas into each other at the same time: then one of them stays.
 */
export function standsFor(doc: Y.Doc, area: string): string {
  const way = [area]
  for (;;) {
    const next = areaMap(doc, way[way.length - 1]).get(INTO)
    if (!isAreaId(next)) return way[way.length - 1]
    if (way.includes(next)) return way.slice(way.indexOf(next)).sort()[0]
    way.push(next)
  }
}

export const areaMap = (doc: Y.Doc, area: string) => doc.getMap<unknown>(areaRoot(area))

/** What somebody has been given in an area, whatever else they are. */
export function givenIn(doc: Y.Doc, area: string, person: string): Right | undefined {
  const r = areaMap(doc, area).get(MEMBER + person)
  return isRight(r) ? r : undefined
}
/** What whoever looks may do in an area. */
export function rightIn(doc: Y.Doc, area: string, viewer = viewerOf(doc)): Right | undefined {
  if (!viewer || viewer.admin) return 'moderate'
  return givenIn(doc, area, viewer.user)
}
/** Whether they may put something into it: into a deleted one nobody may. */
export const mayWrite = (doc: Y.Doc, area: string) => atLeast(rightIn(doc, area), 'write') && standsFor(doc, area) === area

/**
 * The area whose labels, names in other languages, core members and notifications somebody has: `MAIN` for
 * whoever may write there, else the first one they moderate (their own).
 */
export function homeArea(doc: Y.Doc): string {
  const viewer = viewers.get(doc)
  if (!viewer || viewer.admin || atLeast(givenIn(doc, MAIN, viewer.user), 'write')) return MAIN
  return areaIds(doc).find((a) => givenIn(doc, a, viewer.user) === 'moderate') ?? MAIN
}
