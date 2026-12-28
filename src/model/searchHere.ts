import { type AddressParts } from './address'
import { targetOf, decode, inRing, type GeoEntry, type LngLat } from './geoData'
import { geoEntry } from './geoCache'
import { placeOf } from './geoPeople'
import { isPicture } from './media'
import { hasAll, library, mediaOf } from './mediaStore'
import { searchTexts, textNow, textsVersion } from './mediaText'
import { hasColor, parseColor } from './photoColors'
import { says } from './photoLook'
import { isLike } from './photoMeaning'
import type { FactPlace } from './factPlaces'
import type { Files, Inside } from './searchIndex'
import { giveDevice } from './searchMatch'
import { fold } from './text'

/* What only the device knows, for the search: the library with everything written and seen in it, the map, and where one is. */

let files: Files & { library?: unknown; texts?: number } = { list: [], stamp: '' }
/** The library with its notes and its trash; those who show something leave out what does not belong there. */
export function filesHere(): Files {
  const all = library(), texts = textsVersion()
  if (files.library !== all || files.texts !== texts) files = { list: [...all.live, ...all.comments, ...all.trash], stamp: {}, library: all, texts }
  return files
}

const inside: Inside = (word, exact, files) => {
  const out = new Map<string, number>(), see = (id: string, s: number) => void ((out.get(id) ?? 0) < s && out.set(id, s))
  const notes = new Map(library().comments.map((n) => [n.id, n.props.comment!.on]))
  let brought = 0
  for (const id of searchTexts(word).keys()) {
    if (exact && !textNow(id)?.parts.some((p) => fold(p.text).includes(word))) continue
    see(id, 0.6)
    // an older photo comes a moment later
    if (!hasAll() && brought++ < 200) mediaOf(id)
    // a photo is found by what is noted on it
    const on = notes.get(id)
    if (on) see(on, 0.5)
  }
  if (exact) return out
  const color = parseColor(word)
  for (const m of files) {
    if (says(m, word)) see(m.id, 0.5)
    else if (color && hasColor(m.props.colors, color)) see(m.id, 0.6)
    else if (isPicture(m) && isLike(m, word)) see(m.id, 0.45)
  }
  return out
}

const outlines = new WeakMap<GeoEntry, LngLat[][][]>()
/** Whether a spot lies in a town or a country; undefined where the map does not know its outline. */
function within(place: FactPlace, at: LngLat): boolean | undefined {
  const target = targetOf(place.facet, place.parts), e = target && geoEntry(target.key)
  if (!e || e.missing) return undefined
  let shapes = outlines.get(e)
  if (!shapes) outlines.set(e, (shapes = e.f.filter((f) => f.main && f.poly).map((f) => f.g.map((g) => decode(g, e.p)))))
  if (!shapes.length) return undefined
  const [w, s, east, n] = e.bbox
  if (at[0] < w || at[0] > east || at[1] < s || at[1] > n) return false
  // the first is the outside, the others are holes
  return shapes.some((rings) => rings.reduce((is, ring) => (inRing(at, ring) ? !is : is), false))
}
const spot = (parts: AddressParts) => placeOf(parts)?.entry.center

let me: LngLat | undefined
/** Where this device is, once somebody searches around themselves. */
export const setMe = (at: LngLat | undefined) => void (me = at)

giveDevice({ files: filesHere, inside, world: { spot, within, get me() { return me } } })
