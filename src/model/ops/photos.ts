import * as Y from 'yjs'
import type { YThing } from '../schema'
import { isShell, stamp } from './things'

// ---------------------------------------------------------------- photos

/** Where a photo came from when it was loaded from a social media profile (now in the library: MediaProps.source). */
export type PhotoSource = { service: string; user: string; propId: string }
/** `media`: the picture in the library it was cut out of (see profilePhoto.ts); missing until the server moved it there. */
export type PhotoInfo = { id: string; addedAt: number; addedBy: string; current: boolean; source?: PhotoSource; media?: string; /** the face it was cut around: "x,y,r" */ spot?: string; /** nobody chose it: a better one may take its place */ auto?: boolean }

export const photosMap = (t: YThing) => {
  let m = t.get('photos') as Y.Map<Y.Map<unknown>> | undefined
  if (!m) {
    m = new Y.Map()
    t.set('photos', m)
  }
  return m
}

export function photosOf(t: YThing | undefined): PhotoInfo[] {
  const m = t?.get('photos') as Y.Map<Y.Map<unknown>> | undefined
  const current = currentPhoto(t)
  return [...(m?.entries() ?? [])]
    .filter(([, p]) => !p.get('deletedAt'))
    .map(([id, p]) => ({ id, addedAt: p.get('addedAt') as number, addedBy: p.get('addedBy') as string, current: id === current, source: p.get('source') as PhotoSource | undefined, media: p.get('media') as string | undefined, spot: p.get('spot') as string | undefined, auto: p.get('auto') === true }))
    .sort((a, b) => b.addedAt - a.addedAt)
}
export const currentPhoto = (t: YThing | undefined) => {
  // the picture stands at the object itself, which everybody has
  if (isShell(t)) return undefined
  const id = t?.get('photo') as string | undefined
  const m = (t?.get('photos') as Y.Map<Y.Map<unknown>> | undefined)?.get(id ?? '')
  return id && m && !m.get('deletedAt') ? id : undefined
}

/**
 * Adds a profile picture and makes it the current one. With `media` it was cut out of a picture of
 * the library: the ones before it are not needed any more then, they can be cut out again.
 * `auto`: it was not chosen by somebody. `quiet`: it does not count as a change to the person.
 */
export function addPhoto(doc: Y.Doc, user: string, t: YThing, photoId: string, opts: { media?: string; spot?: string; auto?: boolean; quiet?: boolean } = {}) {
  doc.transact(() => {
    const info = new Y.Map<unknown>()
    photosMap(t).set(photoId, info)
    info.set('addedAt', Date.now())
    info.set('addedBy', user)
    if (opts.media) {
      for (const [id, old] of photosMap(t)) {
        if (id === photoId || old.get('deletedAt') || !old.get('media')) continue
        old.set('deletedAt', Date.now())
        old.set('deletedBy', user)
      }
      info.set('media', opts.media)
      if (opts.spot) info.set('spot', opts.spot)
      if (opts.auto) info.set('auto', true)
    }
    t.set('photo', photoId)
    if (!opts.quiet) stamp(t, user)
  })
}

/** The profile picture cut out of the same picture once more, closer to the face: nobody changed anything. */
export function recutPhoto(doc: Y.Doc, t: YThing, photoId: string, spot: string) {
  const oldId = currentPhoto(t), old = photosMap(t).get(oldId ?? '')
  if (!old) return
  doc.transact(() => {
    const info = new Y.Map<unknown>()
    photosMap(t).set(photoId, info)
    for (const key of ['addedAt', 'addedBy', 'source', 'media', 'auto']) if (old.get(key) !== undefined) info.set(key, old.get(key))
    info.set('spot', spot)
    old.set('deletedAt', Date.now())
    old.set('deletedBy', old.get('addedBy') ?? '')
    t.set('photo', photoId)
  })
}

/** The profile picture is no longer a chosen one: from now on the best one is found by itself (profilePhoto.ts). */
export function unpinPhoto(doc: Y.Doc, t: YThing) {
  doc.transact(() => photosMap(t).get(currentPhoto(t) ?? '')?.set('auto', true))
}
/** The picture it was cut out of is gone, and there is no other. */
export function dropPhoto(doc: Y.Doc, t: YThing) {
  doc.transact(() => t.delete('photo'))
}
export function selectPhoto(doc: Y.Doc, user: string, t: YThing, photoId: string | null) {
  doc.transact(() => {
    if (photoId) t.set('photo', photoId)
    else t.delete('photo')
    stamp(t, user)
  })
}
