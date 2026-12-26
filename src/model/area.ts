import { locale, tr } from '../i18n'
import { distance } from './placeFind'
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

export const metresText = (m: number) => (m < 1000 ? `${m} m` : `${(m / 1000).toLocaleString(locale)} km`)
export const areaText = (id: string) => tr('area.radius', { m: metresText(parseArea(id).m) })
