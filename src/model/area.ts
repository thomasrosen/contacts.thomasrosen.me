import { locale, number, tr } from '../i18n'
import { distance } from './geoData'
import type { LngLat } from './places'

/*
 * A circle on the map, to ask for whatever is in it: a filter of the search (Token `area`) and a
 * page of the panel. Written as "lng,lat,metres", so that it can stand wherever an id does.
 */
export type Area = { at: LngLat; m: number }

export const areaId = ({ at: [x, y], m }: Area) => `${x.toFixed(5)},${y.toFixed(5)},${m}`
export function parseArea(id: string): Area {
  const [x, y, m] = id.split(',').map(Number)
  return { at: [x, y], m }
}

/** Smaller ones say more than most photos and addresses know. */
const LEAST = 30

/** The circle around spots that are together on the map, a little larger than it has to be. */
export function areaAround(spots: LngLat[]): Area {
  const xs = spots.map((p) => p[0]), ys = spots.map((p) => p[1])
  const middle = (n: number[]) => (n.reduce((a, b) => Math.min(a, b)) + n.reduce((a, b) => Math.max(a, b))) / 2
  // as it is written down: the metres are counted from there
  const { at } = parseArea(areaId({ at: [middle(xs), middle(ys)], m: 0 }))
  const need = Math.max(LEAST, spots.reduce((far, p) => Math.max(far, distance(at, p)), 0) + 2)
  // two digits are enough: 137 m are 140 m
  const step = 10 ** Math.max(0, Math.floor(Math.log10(need)) - 1)
  return { at, m: Math.ceil(need / step) * step }
}

export const inArea = (a: Area, at: LngLat) => distance(a.at, at) <= a.m

export const metresText = (m: number) => (m < 1000 ? `${m} m` : `${number(m / 1000)} km`)

/** Half around the earth: farther away is nothing. */
const MOST = 20_000_000
const RADII = [100, 250, 500, 1000, 2500, 5000, 10_000]
const [GROUP, POINT] = ['group', 'decimal'].map((type) => new Intl.NumberFormat(locale, { useGrouping: true }).formatToParts(12_345.6).find((p) => p.type === type)?.value ?? '')
const GROUPED = new RegExp(`^[1-9]\\d{0,2}(\\${GROUP}\\d{3})+(\\${POINT}\\d+)?$`)

/** "2,5" as well as "2.5"; thousands only as this language writes them. */
function numberOf(text: string): number {
  const plain = (GROUPED.test(text) ? text.replaceAll(GROUP, '') : text).replace(',', '.')
  return /^(\d+\.?\d*|\.\d+)$/.test(plain) ? Number(plain) : NaN
}

/** What somebody typed as a radius: a number with m or km, and without either both, the likelier one first. */
function radiiOf(text: string, now: number): number[] {
  const [, n, k, m] = /^\s*([\d.,]+)\s*(?:(km|kilomet(?:ern?|res?|ers))|(m|met(?:ern?|res?|ers)))?\s*$/i.exec(text) ?? []
  if (!n) return []
  const far = numberOf(n), kmFirst = far < LEAST || now >= 1000
  return (k ? [1000] : m ? [1] : kmFirst ? [1000, 1] : [1, 1000]).map((unit) => Math.min(MOST, Math.round(far * unit))).filter((x) => x >= 1)
}
/** The metres in "750 m", "2,5 km" or only "3"; `now` is the radius so far. */
export const parseRadius = (text: string, now: number): number | undefined => radiiOf(text, now)[0]
/** To choose from: what was typed with its unit, then the usual ones. */
export const radiusIdeas = (text: string, now: number) => [...new Set([...radiiOf(text, now), ...RADII])].map(metresText)

/** The line around it. Its longitudes run on over 180, so that it never jumps across the map. */
export function areaLine({ at: [lng, lat], m }: Area, corners = 180): LngLat[] {
  const r = Math.PI / 180, d = m / 6_371_000, y = lat * r
  let last = lng
  return Array.from({ length: corners + 1 }, (_, i) => {
    const turn = (i / corners) * 2 * Math.PI
    const up = Math.asin(Math.max(-1, Math.min(1, Math.sin(y) * Math.cos(d) + Math.cos(y) * Math.sin(d) * Math.cos(turn))))
    const x = lng + Math.atan2(Math.sin(turn) * Math.sin(d) * Math.cos(y), Math.cos(d) - Math.sin(y) * Math.sin(up)) / r
    last = x + 360 * Math.round((last - x) / 360)
    return [last, up / r]
  })
}

export const areaText = (id: string) => tr('area.radius', { m: metresText(parseArea(id).m) })
