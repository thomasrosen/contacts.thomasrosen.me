import type * as Y from 'yjs'
import type { Media, MediaProps } from './media'
import { addFile, fullSrc, mediaOf, mediaSrc, patchMedia } from './mediaStore'
import { addPhoto, currentPhoto, getThing, photosOf, resolveWho, uid } from './ops'
import { resizePhoto, storePhoto } from './photos'
import type { YThing } from './schema'

/** The picture in the library that the profile picture is cut out of. */
export const profileMedia = (t: YThing | undefined) => {
  const id = currentPhoto(t)
  return id ? photosOf(t).find((p) => p.id === id)?.media || undefined : undefined
}

const spotOf = (doc: Y.Doc, m: Media, thing: string) => m.links.find((l) => resolveWho(doc, l.thing) === thing && l.shape)?.shape

/** Cuts the profile picture out of a picture of the library, around where the person is in it. */
export async function setProfilePhoto(doc: Y.Doc, user: string, thing: string, mediaId: string, file?: Blob) {
  const t = getThing(doc, thing), m = mediaOf(mediaId)
  if (!t || !m) return
  let blob = file
  if (!blob) {
    const src = (await mediaSrc(m, 1600)) ?? (await fullSrc(m)) ?? (await mediaSrc(m, 400))
    if (!src) throw new Error('Das Bild ist gerade nicht erreichbar.')
    blob = await (await fetch(src)).blob()
  }
  const small = await resizePhoto(blob, spotOf(doc, m, thing))
  const id = uid()
  await storePhoto(id, small)
  addPhoto(doc, user, t, id, { media: mediaId })
  if (!m.links.some((l) => resolveWho(doc, l.thing) === thing)) patchMedia(mediaId, { by: user, links: [{ id: uid(), thing }] })
}

/** A new picture of somebody: into the library, and as their profile picture. */
export async function addProfilePhoto(doc: Y.Doc, user: string, thing: string, file: File, opts: { select?: boolean; source?: MediaProps['source'] } = {}) {
  const id = await addFile(file, user, [{ id: uid(), thing }], opts.source ? { source: opts.source } : {})
  if (opts.select ?? true) await setProfilePhoto(doc, user, thing, id, file)
  return id
}
