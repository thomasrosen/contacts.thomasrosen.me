import { faceLooks, facePrints, findFaces } from './faces'
import { canMatch, likeness, printsAt } from './faceMatch'
import { circleOf, type Circle, type Face, type Media } from './media'
import { mediaOf, patchMedia } from './mediaStore'
import { keepFrame, videoSource } from './mediaPictures'
import { eachSecond } from './videoWork'

/*
 * Who is in a video: one picture every second is looked at, and everybody is kept once, where
 * they are seen best, with the second and the number of that picture. The pictures are gone
 * afterwards; whoever needs one of them takes it out of the video again (frameBlob).
 */

/** the same person in one video; strangers are rarely above 0.37 (faceMatch.ts) */
const SAME = 0.42
/** so many of the prints of one person are enough to compare with */
const PRINTS = 12

export type Sighting = { face: Circle; print: Float32Array; /** how good it looks, 0–100 */ q: number }
type Person = { best: Sighting; prints: Float32Array[]; /** the pictures they are on */ on: Set<number> }

const closest = (prints: Float32Array[], to: Float32Array) => Math.max(-1, ...prints.map((p) => likeness(p, to)))

/** Everybody once: `pictures` are the faces on each picture. Two faces on one picture are never the same person. */
export function onePerPerson(pictures: Sighting[][]): Sighting[] {
  let people: Person[] = []
  pictures.forEach((faces, n) => {
    const pairs = faces.flatMap((s) => people.map((p) => ({ s, p, much: closest(p.prints, s.print) }))).filter((x) => x.much >= SAME)
    const done = new Set<Sighting>()
    for (const { s, p } of pairs.sort((a, b) => b.much - a.much)) {
      if (done.has(s) || p.on.has(n)) continue
      done.add(s)
      p.on.add(n)
      if (p.prints.length < PRINTS) p.prints.push(s.print)
      if (s.q > p.best.q) p.best = s
    }
    for (const s of faces) if (!done.has(s)) people.push({ best: s, prints: [s.print], on: new Set([n]) })
  })
  // seen from the side first and from the front later: only now it shows that they are one
  const merged: Person[] = []
  for (const p of people) {
    const same = merged.find((o) => ![...p.on].some((n) => o.on.has(n)) && p.prints.some((x) => closest(o.prints, x) >= SAME))
    if (!same) merged.push(p)
    else {
      same.prints.push(...p.prints)
      for (const n of p.on) same.on.add(n)
      if (p.best.q > same.best.q) same.best = p.best
    }
  }
  people = merged
  return people.map((p) => p.best)
}

/** The faces of everybody in a video who is not marked in it yet; null when it can't be done now. */
export async function facesInVideo(m: Media, onProgress: (part: number) => void): Promise<Face[] | null> {
  if (!canMatch() || !m.ready || m.props.video?.stream === undefined) return null
  onProgress(0)
  const pictures: Sighting[][] = [], blobs = new Map<number, Blob>()
  const info = await eachSecond(
    await videoSource(m),
    async (at, picture) => {
      const faces = (await findFaces(picture)).map((f): Circle => ({ ...circleOf(f), at }))
      if (!faces.length) return
      // somebody seen only from behind has nothing to tell them by
      const prints = await facePrints(picture, faces), looks = await faceLooks(picture, faces)
      const seen = faces.flatMap((face, i) => (prints[i] ? [{ face, print: prints[i], q: looks[i]?.q ?? 0 }] : []))
      if (!seen.length) return
      pictures.push(seen)
      blobs.set(at, picture)
    },
    onProgress,
  )
  if (!info) return null
  /** which picture of the video is shown then */
  const number = (at: number) => Math.max(0, info.starts.findLastIndex((t) => t <= at))
  // marked in the meantime or before, or said to be nobody: not again, wherever in the video that was
  const now = mediaOf(m.id) ?? m
  const known = [...now.links.flatMap((l) => (l.shape?.t === 'circle' ? [l.shape] : [])), ...(now.props.faces ?? []).filter((f) => f.off)]
  const answered = known.length ? ((await printsAt(now, known)) ?? []).filter((p) => p !== null) : []
  const found = onePerPerson(pictures).filter((s) => closest(answered, s.print) < SAME).map(({ face }): Face => ({ ...face, frame: number(face.at!) }))
  for (const at of new Set(found.map((f) => f.at!))) await keepFrame(m.id, at, blobs.get(at)!)
  if (m.props.video.fps !== info.fps) patchMedia(m.id, { by: m.createdBy, props: { video: { ...(now.props.video ?? m.props.video), fps: info.fps } } }, true)
  return found.sort((a, b) => a.at! - b.at!)
}
