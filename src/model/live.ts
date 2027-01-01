import type * as Y from 'yjs'
import { hasParts, partsOf, type AddressParts } from './address'
import { ownArea } from './areas/files'
import { viewerOf } from './areas/rights'
import { intoArea } from './areas/route'
import { distance, type LngLat } from './geoData'
import { addPropRaw, getThing, isLive, propsOf, val } from './ops'
import { formatGeo, LIVE_LABEL, parseGeo, partsText } from './places'
import { localDay } from './period'
import type { YProp, YThing } from './schema'

/*
 * Live locations: where somebody's device was, written down by the app itself (useLiveLocation.ts) as an address
 * of theirs with the label "Live Location". It has the address OpenStreetMap knows there and the exact spot (`geo`);
 * without an address only the spot, which then is what it is called, too.
 *
 * It says nothing about where somebody lives, and it makes no place: whoever goes through addresses for anything
 * but the person's own page asks `fixedAddresses`.
 *
 * Together they say where somebody was and when. So each goes only into their own area, whatever areas the person
 * is in, and stays there when the person is added to another one (addThingToArea).
 */

/** Nothing new within this many metres: about as long as a street in a town. */
export const LIVE_STEP = 200

const madeAt = (p: YProp) => Number(p.get('createdAt')) || 0
/** The one written down last, by whatever device. */
export const latestLive = (t: YThing | undefined): YProp | undefined =>
  propsOf(t, 'adr').filter(([, p]) => isLive(p)).reduce<YProp | undefined>((a, [, p]) => (a && madeAt(a) >= madeAt(p) ? a : p), undefined)

/** Whether a device that is there now, and was at `last` when it last said so, has moved far enough. */
export const movedOn = (last: LngLat | undefined, at: LngLat) => !last || distance(last, at) >= LIVE_STEP

/**
 * Writes down that somebody is there. Undefined where that is known already, or where there is no area that is
 * only theirs. It is no change somebody made to the person: that stays as it was, for who sees when it was changed.
 */
export function saveLive(doc: Y.Doc, user: string, at: LngLat, parts: AddressParts = {}): string | undefined {
  const t = getThing(doc, user), last = latestLive(t)
  if (!t || t.get('deletedAt')) return undefined
  const there = last && parseGeo(String(last.get('geo') ?? '')), known = hasParts(parts)
  if (!movedOn(there, at) || (known && last && partsText(partsOf(last)) === partsText(parts))) return undefined
  let id: string | undefined
  doc.transact(() => {
    const area = ownArea(doc, user)
    if (!area && viewerOf(doc)) return
    const geo = formatGeo(at), label = val(getThing(doc, LIVE_LABEL), 'label').trim() || 'Live Location'
    const add = () => addPropRaw(t, user, 'adr', { value: known ? '' : geo.replace(',', ', '), label, extra: { ...(parts as Record<string, string>), geo, start: localDay(Date.now()) } })
    id = area ? intoArea(doc, area, add) : add()
  })
  return id
}
