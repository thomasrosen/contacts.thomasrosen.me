import { openFaces } from './faces'
import { circleOf, isVideo, sameMoment, type Media, type MediaLink, type Shape } from './media'
import { linkMedia, patchMedia, unlinkMedia } from './mediaStore'
import { resolveWho, uid } from './ops'
import type * as Y from 'yjs'

/*
 * Spots in photos that somebody or something is at, but nobody said yet who or what: marked by
 * hand (a connection with an empty `thing`), or a face the device found. Whoever finds such spots
 * later (an app on the computer) only has to add connections like these.
 */

export type Unnamed = { key: string; m: Media; shape: Shape; /** marked by hand */ link?: MediaLink; /** found: its number among the faces */ face?: number }

export const isUnnamed = (l: MediaLink) => !l.thing

export function unnamedIn(m: Media): Unnamed[] {
  return [
    ...m.links.filter((l) => isUnnamed(l) && l.shape).map((l) => ({ key: l.id, m, shape: l.shape!, link: l })),
    ...openFaces(m).map(({ face, i }) => ({ key: `${m.id}:${i}`, m, shape: circleOf(face), face: i })),
  ]
}

/** Who has a spot already, and is not asked for again. In a video the same person can be found a second time. */
export const placedOn = (doc: Y.Doc, m: Media) => (isVideo(m) ? [] : m.links.filter((l) => l.shape && l.thing).map((l) => resolveWho(doc, l.thing)))

/** Says who or what is there. Gives the connection that holds the spot now. */
export function nameSpot(doc: Y.Doc, m: Media, by: string, { shape, link }: Pick<Unnamed, 'shape' | 'link'>, thing: string): string {
  // everybody only once in a video: this one is done with
  const there = isVideo(m) && m.links.find((l) => l.thing && l.id !== link?.id && l.shape && resolveWho(doc, l.thing) === thing)
  if (there) {
    dropSpot(m, by, { link, shape })
    return there.id
  }
  // connected already, only without a spot: gets this one
  const known = m.links.find((l) => l.thing && resolveWho(doc, l.thing) === thing && !l.shape)
  const next = known ? { ...known, shape } : { id: link?.id ?? uid(), thing, shape }
  if (known && link) unlinkMedia(m.id, by, link.id)
  linkMedia(m.id, by, next)
  return next.id
}

/** No face, or nobody one wants to name: the mark goes for good. */
export function dropSpot(m: Media, by: string, { link, shape }: Pick<Unnamed, 'link' | 'shape'>) {
  if (link) unlinkMedia(m.id, by, link.id)
  else patchMedia(m.id, { by, props: { faces: (m.props.faces ?? []).map((f) => (shape.t === 'circle' && f.x === shape.x && f.y === shape.y && sameMoment(f, shape) ? { ...f, off: true } : f)) } })
}
