import { openFaces } from './faces'
import type { Circle, Media, MediaLink, Shape } from './media'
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
    ...openFaces(m).map(({ face, i }) => ({ key: `${m.id}:${i}`, m, shape: { t: 'circle', x: face.x, y: face.y, r: face.r } as Circle, face: i })),
  ]
}

/** Says who or what is there. Gives the connection that holds the spot now. */
export function nameSpot(doc: Y.Doc, m: Media, by: string, { shape, link }: Pick<Unnamed, 'shape' | 'link'>, thing: string): string {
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
  else patchMedia(m.id, { by, props: { faces: (m.props.faces ?? []).map((f) => (shape.t === 'circle' && f.x === shape.x && f.y === shape.y ? { ...f, off: true } : f)) } })
}
