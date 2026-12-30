import * as Y from 'yjs'
import { uid } from '../ids'
import { areasOfFile, type Media, type MediaPatch } from '../media'
import { getRoots, type YThing } from '../schema'
import { addEntryToArea, moveEntry } from './copies'
import { mayChangeFile, mayTakeFileOut } from './files'
import { areaInfo } from './list'
import { areaIds, areaMap, deletedAreas, mayWrite, rightIn, standsFor } from './rights'
import { areaOfEntry } from './route'
import { atLeast, inArea, INTO, MAIN, ownerOf } from './scope'

/*
 * Everything of an area at once: letting another area have it, too, moving it there, and deleting an area,
 * which moves it there first. Everything is every entry of whatever object, connections and labels included,
 * what lies in the trash when it moves, and the photos and files (for those only who changes them is told
 * here: they are in the library, `filesToGo`).
 *
 * A deleted area keeps its people and says where everything went (`INTO`). Nobody sees it any more, and nothing
 * new goes into it (rights.ts). But what somebody wrote into it without a connection is taken by the server when it
 * arrives, and `bringLate` moves it after the rest. Were its people taken out instead, the server would refuse it.
 */

/** What somebody can do with all of an area: `share` gives another area access to it. */
export const ALL_WAYS = ['share', 'move', 'delete'] as const
export type AllWay = (typeof ALL_WAYS)[number]

/** Why not: only who edits an area shares all of it, only who moderates it empties it, and some areas have to stay. */
export function refusesAll(doc: Y.Doc, way: AllWay, area: string): 'right' | 'stays' | undefined {
  if (way === 'delete' && (area === MAIN || ownerOf(area))) return 'stays'
  return atLeast(rightIn(doc, area), way === 'share' ? 'write' : 'moderate') ? undefined : 'right'
}
/** The areas all of it can go to. */
export const targetsOf = (doc: Y.Doc, area: string) => areaIds(doc).filter((a) => a !== area && mayWrite(doc, a))

type Entries = [string, YThing, string[]]
/** Every object with something in an area, and the ids of its entries there. `trash`: also what is deleted as a whole. */
export function entriesIn(doc: Y.Doc, area: string, trash = false): Entries[] {
  const out: Entries[] = []
  for (const [id, t] of getRoots(doc).things) {
    if (!trash && t.get('deletedAt')) continue
    const ids = [...((t.get('props') as Y.Map<Y.Map<unknown>> | undefined) ?? [])].filter(([, p]) => !p.get('deletedAt') && areaOfEntry(p) === area).map(([x]) => x)
    if (ids.length) out.push([id, t, ids])
  }
  return out
}
function check(doc: Y.Doc, way: AllWay, from: string, to: string) {
  if (refusesAll(doc, way, from) || !targetsOf(doc, from).includes(to)) throw new Error(`Not allowed: ${way} all of ${from} to ${to}`)
}

/** Everything of an area into another one as well. What is there already stays as it is. */
export function shareAll(doc: Y.Doc, user: string, from: string, to: string) {
  check(doc, 'share', from, to)
  // read first, then written: inside of a transaction nothing that was worked out is kept (`memoDoc`)
  const all = entriesIn(doc, from)
  doc.transact(() => all.forEach(([, t, ids]) => ids.forEach((id) => addEntryToArea(doc, user, t, id, to, uid))))
}
/** Everything of an area into another one, and out of this one: it is empty then. */
export function moveAll(doc: Y.Doc, user: string, from: string, to: string) {
  check(doc, 'move', from, to)
  carry(doc, user, from, to)
}
function carry(doc: Y.Doc, user: string, from: string, to: string) {
  const all = entriesIn(doc, from, true)
  if (all.length) doc.transact(() => all.forEach(([, t, ids]) => ids.forEach((id) => moveEntry(doc, user, t, id, to, uid))))
}
/** Moves everything and deletes the area. */
export function deleteArea(doc: Y.Doc, user: string, area: string, into: string) {
  check(doc, 'delete', area, into)
  doc.transact(() => {
    carry(doc, user, area, into)
    keepLists(doc, area, into)
    areaMap(doc, area).set(INTO, into)
  })
}

/** What an area has beside its entries: label suggestions, names in other languages, core members, what was answered (`getRoots`). */
const LISTS = ['meta', 'core', 'labels', 'words', 'inbox']
function keepLists(doc: Y.Doc, from: string, to: string) {
  const over = (a: Y.Map<unknown>, b: Y.Map<unknown>) => {
    for (const [k, v] of a) {
      const there = b.get(k)
      if (v instanceof Y.Map && there instanceof Y.Map) over(v, there)
      else if (v instanceof Y.Map) {
        const m = new Y.Map<unknown>()
        b.set(k, m)
        over(v, m)
      } else if (!b.has(k)) b.set(k, v)
    }
  }
  for (const name of LISTS) over(doc.getMap(inArea(from, name)), doc.getMap(inArea(to, name)))
}

/** What was written into deleted areas by a device that did not know yet: goes where the rest went, once somebody who may do that is here. */
export function bringLate(doc: Y.Doc, user: string) {
  for (const [from, to] of lateWays(doc)) carry(doc, user, from, to)
}
export const lateWays = (doc: Y.Doc): [string, string][] => deletedAreas(doc).flatMap((a): [string, string][] => ((to) => (rightIn(doc, a) === 'moderate' && mayWrite(doc, to) ? [[a, to]] : []))(standsFor(doc, a)))

type File = Pick<Media, 'id' | 'props' | 'createdBy' | 'deletedAt' | 'purged'>
/** The photos and files that go along, and the change to each. */
export function filesToGo<M extends File>(doc: Y.Doc, files: M[], way: AllWay, from: string, to: string): [M, NonNullable<MediaPatch['areas']>][] {
  return files.flatMap((m): [M, NonNullable<MediaPatch['areas']>][] => {
    const areas = areasOfFile(m)
    if (m.purged || !areas.includes(from) || !mayChangeFile(doc, m)) return []
    if (way === 'share') return m.deletedAt || areas.includes(to) ? [] : [[m, { add: [to] }]]
    return mayTakeFileOut(doc, m, from) ? [[m, { add: [to], out: [from] }]] : []
  })
}

/** Who sees everything then who did not before, and who no longer does unless it is in another area of theirs. */
export function whoSees(doc: Y.Doc, way: AllWay, from: string, to: string): { more: string[]; less: string[] } {
  const people = (a: string) => areaInfo(doc, a).members.map((m) => m.person), here = people(from), there = people(to)
  return { more: there.filter((p) => !here.includes(p)), less: way === 'share' ? [] : here.filter((p) => !there.includes(p)) }
}

/**
 * All of it, photos and files first: what the views and the API call. If it stops on the way, the rest is still
 * where it was and can be asked for again. `change` changes a file in the library.
 */
export async function everything(doc: Y.Doc, user: string, way: AllWay, from: string, to: string, files: Media[], change: (id: string, patch: MediaPatch) => unknown) {
  check(doc, way, from, to)
  for (const [m, areas] of filesToGo(doc, files, way, from, to)) {
    const done = change(m.id, { by: user, areas })
    if (done instanceof Promise) await done
  }
  ;({ share: shareAll, move: moveAll, delete: deleteArea })[way](doc, user, from, to)
}
