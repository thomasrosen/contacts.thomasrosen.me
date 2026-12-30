import { tr } from '../i18n'
import type * as Y from 'yjs'
import { spotOn } from './faceOf'
import { lookOf, openFaces } from './faces'
import { identityOn } from './identities'
import { FACE_AIR, isPicture, sortTime, takenAt, turnOf, type Circle, type Media, type MediaProps, type Shape, type Turn } from './media'
import { addFile, mediaOf, mediaWith, patchMedia } from './mediaStore'
import { frameBlob, fullSrc, mediaBlob, mediaSrc } from './mediaPictures'
import { addPhoto, currentPhoto, dropPhoto, getThing, isDeleted, kindOf, liveThings, photosOf, recutPhoto, resolveWho, uid, unpinPhoto, type PhotoInfo } from './ops'
import { resizePhoto, storePhoto } from './photos'
import { KIND, type YThing } from './schema'

/** The picture in the library that the profile picture is cut out of. */
export const profileMedia = (t: YThing | undefined) => {
  const id = currentPhoto(t)
  return id ? photosOf(t).find((p) => p.id === id)?.media || undefined : undefined
}

/** A picture has to be this many pixels wide around the face to be sharp. */
const SHARP = 300

/** Where it was cut out, and how the picture was turned then: "x,y,r,turn". */
const spotText = (s: Shape | undefined, turn: Turn) => (s?.t === 'circle' ? [s.x, s.y, s.r].map((n) => n.toFixed(1)).join(',') : turn ? ',,' : '') + (turn ? `,${turn}` : '')
const cutTurned = (p: PhotoInfo) => Number((p.spot ?? '').split(',')[3] ?? 0)

/** The picture to cut from: the big preview, or the original when the face is small in it. */
async function sourceOf(m: Media, s: Shape | undefined) {
  if (s?.at !== undefined) return frameBlob(m, s.at)
  const big = await mediaBlob(m, 1600), w = m.w ?? 0, shown = Math.min(1, 1600 / Math.max(w, m.h ?? 0, 1)) * w
  const small = s?.t === 'circle' && w > shown && (s.r / 100) * 2 * FACE_AIR * shown < SHARP
  const src = !big || small ? ((await fullSrc(m)) ?? (big ? null : await mediaSrc(m, 400))) : null
  return src ? (await fetch(src)).blob() : big
}

/** Cuts the profile picture out of a picture of the library, around where the person is in it. It stays, unless `auto`. */
export async function setProfilePhoto(doc: Y.Doc, user: string, thing: string, mediaId: string, { file, auto }: { file?: Blob; auto?: boolean } = {}) {
  const t = getThing(doc, thing), m = mediaOf(mediaId)
  if (!t || !m) return
  const spot = spotOn(doc, m, thing), blob = file ?? (await sourceOf(m, spot))
  if (!blob) throw new Error(tr('socialPhoto.unreachable-now'))
  const small = await resizePhoto(blob, spot)
  const id = uid()
  await storePhoto(id, small)
  if (!m.links.some((l) => resolveWho(doc, l.thing) === thing)) patchMedia(mediaId, { by: user, links: [{ id: uid(), thing }] })
  addPhoto(doc, user, t, id, { media: mediaId, spot: spotText(spot, turnOf(m)), auto })
}

// ---------------------------------------------------------------- the best one, by itself

/** Before `auto` was written down, pictures that came by themselves can be told by not counting as a change. */
const AUTO_SINCE = Date.UTC(2026, 11, 25, 2, 29)
const isAuto = (p: PhotoInfo, t: YThing) => !!p.auto || (p.addedAt > AUTO_SINCE && !!p.spot && p.addedAt > ((t.get('updatedAt') as number | undefined) ?? 0) + 60_000)
/** Somebody chose this profile picture: it stays until they choose another or let go of it. */
export const isPinned = (t: YThing | undefined) => {
  const info = photosOf(t).find((p) => p.current)
  return !!info && !isAuto(info, t!)
}

const YEAR = 365.25 * 86_400_000
/** This much better it has to be, or it would change with every photo. */
const BETTER = 4
type Choice = { m: Media; at?: Circle; score: number; rated: boolean }

/** How well a picture shows who somebody is (null: it can't be used): a good look at the face, rather new, marked by hand. */
function choiceOf(doc: Y.Doc, m: Media, thing: string): Choice | null {
  if (!m.ready || !isPicture(m) || (m.preview !== 'ok' && m.preview !== 'self')) return null
  const spot = spotOn(doc, m, thing), at = spot?.t === 'circle' ? spot : undefined
  const fresh = takenAt(m) ? 22 * Math.exp(-Math.max(0, Date.now() - sortTime(m)) / YEAR / 4) : 6
  if (at) {
    const q = lookOf(m, at)
    return { m, at, score: (q ?? 35) + fresh + (m.links.some((l) => l.shape && resolveWho(doc, l.thing) === thing) ? 4 : 0), rated: q !== undefined }
  }
  // a drawing, say: only theirs, and no face to be found in it
  const alone = !spot && m.props.faces && !openFaces(m).length && m.links.every((l) => l.thing && resolveWho(doc, l.thing) === thing)
  return alone ? { m, score: fresh / 10, rated: true } : null
}

/** The pictures somebody could be shown with, the best first; those in another identity only when there are no others. */
export function choicesFor(doc: Y.Doc, thing: string, as?: string, quiet = false): Choice[] {
  const all = mediaWith(doc, thing, quiet), like = (name: string) => all.filter((m) => identityOn(doc, m, thing) === name)
  const usual = like(as ?? '')
  return (usual.length || as !== undefined ? usual : all).flatMap((m) => choiceOf(doc, m, thing) ?? []).sort((a, b) => b.score - a.score)
}

/** What has to happen with a profile picture; `by` and `since`: whose doing it is. */
export type PhotoTodo = { m?: Media; at?: Shape; by: string; since: number }

/**
 * The profile picture somebody should have but has not yet: a better one (unless it was chosen), or
 * the same cut around the face (found or moved since). Others than people keep the one they were
 * given, only cut again when that was turned. Without `m` the one there is should go.
 */
export function photoTodo(doc: Y.Doc, thing: string): PhotoTodo | undefined {
  const t = getThing(doc, thing)
  if (!t || isDeleted(t)) return
  const info = photosOf(t).find((p) => p.current), now = info?.media ? mediaOf(info.media) : undefined
  if (kindOf(t) !== KIND.person) return now && !now.deletedAt && cutTurned(info!) !== turnOf(now) ? { m: now, at: spotOn(doc, now, thing), by: now.updatedBy, since: now.updatedAt } : undefined
  // the picture was deleted, or it is somebody else (the connection may take a moment to arrive)
  const gone = !!now && (!!now.deletedAt || (Date.now() - info!.addedAt > 5 * 60_000 && Date.now() - now.updatedAt > 5000 && !now.links.some((l) => resolveWho(doc, l.thing) === thing)))
  if (!info || gone || (now && isAuto(info, t))) {
    // everybody is looked at one after the other: only with what is in memory
    const all = choicesFor(doc, thing, undefined, true), best = all[0], own = gone || !now ? undefined : (all.find((c) => c.m.id === now.id) ?? choiceOf(doc, now, thing) ?? undefined)
    const last = [best?.m, now].flatMap((m) => m ?? []).sort((a, b) => b.updatedAt - a.updatedAt)[0]
    const whose = { by: last?.updatedBy ?? '', since: last?.updatedAt ?? 0 }
    if (best && best.m.id !== now?.id && (!info || gone || (all.every((c) => c.rated) && best.score > (own?.score ?? 0) + BETTER))) return { m: best.m, at: best.at, ...whose }
    if (gone && !best) return whose
  }
  const at = now && !gone ? spotOn(doc, now, thing) : undefined
  if (!now || gone) return
  const [x, y, r] = (info!.spot ?? '').split(',').map(Number)
  const again = { m: now, at, by: now.updatedBy, since: now.updatedAt }
  if (cutTurned(info!) !== turnOf(now)) return again
  if (at?.t !== 'circle') return
  // a little off is not worth another picture
  if (r && Math.hypot(x - at.x, ((y - at.y) * (now.h ?? 1)) / (now.w ?? 1)) < at.r * 0.2 && Math.abs(r / at.r - 1) < 0.2) return
  return again
}

/** Does what photoTodo says; false when the picture can't be loaded now. */
export async function updatePhoto(doc: Y.Doc, thing: string): Promise<boolean> {
  const todo = photoTodo(doc, thing), was = getThing(doc, thing)
  if (!todo || !was) return true
  const before = currentPhoto(was)
  if (!todo.m) {
    dropPhoto(doc, was)
    return true
  }
  const same = profileMedia(was) === todo.m.id, blob = await sourceOf(todo.m, todo.at)
  if (!blob) return false
  const small = await resizePhoto(blob, todo.at), t = getThing(doc, thing)
  // another picture was chosen, or another device was faster
  if (!t || currentPhoto(t) !== before) return true
  const id = uid(), spot = spotText(todo.at, turnOf(todo.m))
  await storePhoto(id, small)
  if (before && same) recutPhoto(doc, t, id, spot)
  else addPhoto(doc, todo.m.updatedBy, t, id, { media: todo.m.id, spot, auto: true, quiet: true })
  return true
}

/** Everybody whose profile picture was chosen by somebody. */
export const pinnedPeople = (doc: Y.Doc) => liveThings(doc, KIND.person).flatMap(([id, t]) => (isPinned(t) && profileMedia(t) ? [id] : []))
/** Lets go of all of them; the better pictures come little by little (faceScan.ts). */
export const unpinAll = (doc: Y.Doc) => doc.transact(() => pinnedPeople(doc).forEach((id) => unpinPhoto(doc, getThing(doc, id)!)))

/** Lets go of a chosen profile picture: the best one is taken, now and later. */
export async function choosePhotoAlone(doc: Y.Doc, thing: string) {
  const t = getThing(doc, thing)
  if (!t) return
  unpinPhoto(doc, t)
  await updatePhoto(doc, thing)
}

/**
 * A new picture of somebody: into the library, and as their profile picture. For a person it only
 * becomes that when asked for (`select`) or when there is none; otherwise the best one is found.
 */
export async function addProfilePhoto(doc: Y.Doc, user: string, thing: string, file: File, opts: { select?: boolean; source?: MediaProps['source']; /** who made it is not known (it came with a contact) */ found?: boolean; /** where it goes; not said: where they are */ areas?: string[] } = {}) {
  const id = await addFile(file, user, [{ id: uid(), thing }], { ...(opts.source && { source: opts.source }), ...(opts.found && { madeBy: undefined }), ...(opts.areas?.length && { areas: opts.areas }) })
  const t = getThing(doc, thing), person = kindOf(t) === KIND.person
  if (opts.select ?? (!person || !currentPhoto(t))) await setProfilePhoto(doc, user, thing, id, { file, auto: person && !opts.select })
  return id
}
