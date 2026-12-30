import type * as Y from 'yjs'
import { areasOfFile, type Media, type MediaPatch, type MediaProps } from '../media'
import { areasOf, areasOfEntry, getThing, liveEntry } from '../ops'
import { areaInfo, createArea } from './list'
import { areaIds, mayWrite, rightIn, standsFor, viewerOf } from './rights'
import { routed, saidAreas, workingAreas } from './route'
import { atLeast, MAIN, ownAreaFor, ownAreaId } from './scope'
import { NotYours } from './takeOut'

/*
 * Photos and files lie in areas like everything else (`props.areas`, src/model/media.ts), and the server
 * gives everybody only those in theirs (src/server/media.ts). This says where a new one goes, and what
 * somebody may do with one that is there.
 */

type Of = { /** the id it gets: of a note or a fact it is that of the entry or the fact */ id?: string; things?: string[]; props?: MediaProps }

/**
 * The areas of a new photo or file, where nobody chose them:
 * - what belongs to another file (a comment, a transcript) lies where that one lies,
 * - the document of a note or fact where the note or the fact is, a comment on an entry where the entry is,
 * - what is added to somebody or something in all the areas they are in,
 * - everything else where whoever adds it said new things go, and if they never said: only in their own area.
 *   Own photos are for oneself first; sharing them is a decision. Whoever has no area of their own yet gets one.
 */
export function areasForFile(doc: Y.Doc, user: string, { id, things = [], props = {} }: Of, file: (id: string) => Pick<Media, 'props'> | undefined = () => undefined, /** false: only asked, nothing is made */ make = true): string[] {
  const mine = (areas: string[]) => [...new Set(areas)].filter((a) => mayWrite(doc, a))
  const said = mine(saidAreas(doc) ?? [])
  if (said.length) return said
  const on = props.comment?.on ?? props.transcriptOf, other = on ? file(on) : undefined
  if (other && mine(areasOfFile(other)).length) return mine(areasOfFile(other))
  // a note is one entry of somebody, a comment can be on one; a fact is something of its own
  const t = getThing(doc, props.noteOf ?? (props.fact ? id : props.comment?.on) ?? ''), first = props.noteOf ? id : props.comment?.prop
  const entry = first && (liveEntry(t, first) ?? first)
  const there = t ? mine(entry && areasOfEntry(t, entry).length ? areasOfEntry(t, entry) : areasOf(t)) : []
  if (there.length) return there
  const linked = mine(things.flatMap((x) => ((thing) => (thing ? areasOf(thing) : []))(getThing(doc, x))))
  if (linked.length) return linked
  const chosen = mine((routed(doc).working ?? []).map((a) => standsFor(doc, a)))
  if (chosen.length) return chosen
  const own = ownArea(doc, user, make)
  return own ? [own] : workingAreas(doc)
}

/**
 * One's own area, made if there is none yet (the first area, where it was made theirs and nobody else is in it:
 * `ownAreaFor`). undefined: there are no accounts, or the id does not fit.
 */
export function ownArea(doc: Y.Doc, user: string, make = true): string | undefined {
  if (!viewerOf(doc) || !user) return undefined
  const made = ownAreaId(user), first = areaInfo(doc, MAIN)
  const own = ownAreaFor(user, !!made && areaIds(doc).includes(made), { of: first.owner, people: first.members.map((m) => m.person) })
  if (!own) return undefined
  // does nothing where it is there already
  if (make && own !== MAIN) createArea(doc, user, {}, own)
  return !areaIds(doc).includes(own) || mayWrite(doc, own) ? own : undefined
}

/** Whether whoever looks may change a photo or file: with the right to write in one of its areas. */
export const mayChangeFile = (doc: Y.Doc, m: Pick<Media, 'props'>) => areasOfFile(m).some((a) => atLeast(rightIn(doc, a), 'write'))
/** Out of an area takes only who moderates it, and everybody what they added themselves. */
export function mayTakeFileOut(doc: Y.Doc, m: Pick<Media, 'props' | 'createdBy'>, area: string): boolean {
  const viewer = viewerOf(doc)
  return !viewer || !!viewer.admin || m.createdBy === viewer.user || rightIn(doc, area) === 'moderate'
}
/**
 * Why whoever looks may not make this change to a photo or file; undefined: they may. The server decides the
 * same (`refusesPatch` in src/server/media.ts), so the app asks here before it writes.
 */
export function refusesFileChange(doc: Y.Doc, m: Pick<Media, 'props' | 'createdBy'>, p: MediaPatch): NotYours | undefined {
  const viewer = viewerOf(doc)
  if (!viewer || viewer.admin) return undefined
  if (!mayChangeFile(doc, m)) return new NotYours('read')
  // into the trash it goes out of all its areas
  const out = p.deleted === true ? areasOfFile(m) : (p.areas?.out ?? [])
  return out.every((a) => mayTakeFileOut(doc, m, a)) ? undefined : new NotYours('file')
}
