import type * as Y from 'yjs'
import { spotOn } from './faceOf'
import { FACE_AIR, isPicture, type Circle, type Media, type MediaProps, type Shape } from './media'
import { addFile, fullSrc, mediaBlob, mediaOf, mediaSrc, mediaWith, patchMedia } from './mediaStore'
import { addPhoto, currentPhoto, getThing, isDeleted, kindOf, photosOf, recutPhoto, resolveWho, uid } from './ops'
import { resizePhoto, storePhoto } from './photos'
import { KIND, type YThing } from './schema'

/** The picture in the library that the profile picture is cut out of. */
export const profileMedia = (t: YThing | undefined) => {
  const id = currentPhoto(t)
  return id ? photosOf(t).find((p) => p.id === id)?.media || undefined : undefined
}

/** A picture has to be this many pixels wide around the face to be sharp. */
const SHARP = 300

const spotText = (s: Shape | undefined) => (s?.t === 'circle' ? [s.x, s.y, s.r].map((n) => n.toFixed(1)).join(',') : undefined)

/** The picture to cut from: the big preview, or the original when the face is small in it. */
async function sourceOf(m: Media, s: Shape | undefined) {
  const big = await mediaBlob(m, 1600), w = m.w ?? 0, shown = Math.min(1, 1600 / Math.max(w, m.h ?? 0, 1)) * w
  const small = s?.t === 'circle' && w > shown && (s.r / 100) * 2 * FACE_AIR * shown < SHARP
  const src = !big || small ? ((await fullSrc(m)) ?? (big ? null : await mediaSrc(m, 400))) : null
  return src ? (await fetch(src)).blob() : big
}

/** Cuts the profile picture out of a picture of the library, around where the person is in it. */
export async function setProfilePhoto(doc: Y.Doc, user: string, thing: string, mediaId: string, file?: Blob) {
  const t = getThing(doc, thing), m = mediaOf(mediaId)
  if (!t || !m) return
  const spot = spotOn(doc, m, thing), blob = file ?? (await sourceOf(m, spot))
  if (!blob) throw new Error('Das Bild ist gerade nicht erreichbar.')
  const small = await resizePhoto(blob, spot)
  const id = uid()
  await storePhoto(id, small)
  addPhoto(doc, user, t, id, { media: mediaId, spot: spotText(spot) })
  if (!m.links.some((l) => resolveWho(doc, l.thing) === thing)) patchMedia(mediaId, { by: user, links: [{ id: uid(), thing }] })
}

/** A face this many pixels wide is good enough: then the newer picture counts, not the bigger face. */
const CLEAR = 250

/** The best picture of somebody who has no profile picture: marked by hand first, then a clear face, then the newest. */
function firstFace(doc: Y.Doc, thing: string, t: YThing): { m: Media; at: Circle } | undefined {
  // had one, and it was taken away on purpose: only what was marked after that
  const since = (t.get('photoOff') as number | undefined) ?? (photosOf(t).length ? ((t.get('updatedAt') as number | undefined) ?? 0) : 0)
  let best: { m: Media; at: Circle; marked: boolean; px: number } | undefined
  for (const m of mediaWith(doc, thing)) {
    if (!m.ready || !isPicture(m) || (m.preview !== 'ok' && m.preview !== 'self') || m.updatedAt < since) continue
    const at = spotOn(doc, m, thing)
    if (at?.t !== 'circle') continue
    const marked = m.links.some((l) => l.shape && resolveWho(doc, l.thing) === thing), px = Math.min(CLEAR, (at.r / 50) * (m.w ?? 0))
    if (!best || marked > best.marked || (marked === best.marked && px > best.px)) best = { m, at, marked, px }
  }
  return best
}

/** The face a profile picture should be cut around but is not yet (found or moved since, or there is no profile picture). */
export function faceToCut(doc: Y.Doc, thing: string): { m: Media; at: Circle } | undefined {
  const t = getThing(doc, thing)
  if (!t || isDeleted(t) || kindOf(t) !== KIND.person) return
  if (!currentPhoto(t)) return firstFace(doc, thing, t)
  const info = photosOf(t).find((p) => p.current), m = info?.media ? mediaOf(info.media) : undefined
  const at = m && !m.deletedAt ? spotOn(doc, m, thing) : undefined
  if (!m || at?.t !== 'circle') return
  const [x, y, r] = (info!.spot ?? '').split(',').map(Number)
  // a little off is not worth another picture
  return r && Math.hypot(x - at.x, ((y - at.y) * (m.h ?? 1)) / (m.w ?? 1)) < at.r * 0.2 && Math.abs(r / at.r - 1) < 0.2 ? undefined : { m, at }
}
/** Cuts the profile picture out (again) around the face; false when the picture can't be loaded now. */
export async function cutToFace(doc: Y.Doc, thing: string): Promise<boolean> {
  const todo = faceToCut(doc, thing)
  if (!todo) return true
  const before = currentPhoto(getThing(doc, thing)), blob = await sourceOf(todo.m, todo.at)
  if (!blob) return false
  const small = await resizePhoto(blob, todo.at), t = getThing(doc, thing)
  // another picture was chosen, or another device was faster
  if (!t || currentPhoto(t) !== before) return true
  const id = uid()
  await storePhoto(id, small)
  const spot = spotText(todo.at)!
  if (before) recutPhoto(doc, t, id, spot)
  else addPhoto(doc, todo.m.updatedBy, t, id, { media: todo.m.id, spot, quiet: true })
  return true
}

/** A new picture of somebody: into the library, and as their profile picture. */
export async function addProfilePhoto(doc: Y.Doc, user: string, thing: string, file: File, opts: { select?: boolean; source?: MediaProps['source'] } = {}) {
  const id = await addFile(file, user, [{ id: uid(), thing }], opts.source ? { source: opts.source } : {})
  if (opts.select ?? true) await setProfilePhoto(doc, user, thing, id, file)
  return id
}
