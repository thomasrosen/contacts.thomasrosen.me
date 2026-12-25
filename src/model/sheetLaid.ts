import type { Media, Sheet } from './media'
import { fitOf, onSheet, toWorld, type Fit, type LngLat } from './sheetFit'

/* Entries of the library that are maps, and how they lie on the world. */

/** Width by height of a picture as it is shown. */
export const ratioOf = (m: Pick<Media, 'w' | 'h'>, sheet?: Sheet) => sheet?.ratio ?? (m.w && m.h ? m.w / m.h : 1.5)
export const fitOfMedia = (m: Media | undefined) => m && fitOf(m.props.sheet, ratioOf(m, m.props.sheet))

export type Laid = { m: Media; /** of a PDF */ page: number; ratio: number; fit: Fit; /** changes when it lies differently */ key: string }
export const laid = (m: Media, sheet: Sheet | undefined = m.props.sheet): Laid | undefined => {
  const ratio = ratioOf(m, sheet), fit = fitOf(sheet, ratio)
  return fit && { m, page: sheet?.page ?? 1, ratio, fit, key: `${m.id}:${hash(JSON.stringify([sheet, m.w, m.h, m.props.edits]))}` }
}
const hash = (s: string) => {
  let n = 5381
  for (let i = 0; i < s.length; i++) n = ((n * 33) ^ s.charCodeAt(i)) >>> 0
  return n.toString(36)
}

/** Those at a spot, the finest first: it lies on top. */
export const sheetsAt = (all: Laid[], at: LngLat) => {
  const w = toWorld(at)
  return all.filter(({ fit: { box, area, from } }) => w[0] >= box[0] && w[0] <= box[2] && w[1] >= box[1] && w[1] <= box[3] && onSheet(area, from(w))).sort((a, b) => sizeOf(a) - sizeOf(b))
}
/** How much of the world it covers. */
export const sizeOf = ({ fit: { box } }: Laid) => (box[2] - box[0]) * (box[3] - box[1])
