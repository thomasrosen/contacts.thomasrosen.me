/** What there has to be known of a photo. */
type Sized = { w?: number; h?: number }
export type PhotoRow<T extends Sized> = { top: number; h: number; tiles: { m: T; left: number; w: number }[] }

/** Very long ones would make a row of their own: they get bars instead. */
const NARROW = 0.45, WIDE = 2.6
const ratio = (m: Sized) => (m.w && m.h ? m.w / m.h : 1)
const shape = (m: Sized) => Math.min(WIDE, Math.max(NARROW, ratio(m)))
/** Its tile has exactly its shape. */
export const fits = (m: Sized) => !!m.w && !!m.h && shape(m) === ratio(m)

/**
 * Where each photo stands. Squares: a grid from edge to edge. Whole: every photo of a row is equally
 * high and as wide as its shape asks for, and the row is as high as it takes to fill the width.
 */
export function photoRows<T extends Sized>(photos: T[], width: number, squares: boolean, compact: boolean, /** how high the last row may get */ last?: number): { rows: PhotoRow<T>[]; height: number } {
  const rows: PhotoRow<T>[] = []
  if (width <= 0) return { rows, height: 0 }
  const gap = squares ? 2 : compact ? 8 : 14
  let top = 0
  const add = (list: T[], h: number, wide: (m: T) => number) => {
    let left = 0
    rows.push({ top, h, tiles: list.map((m) => ({ m, left: (left += wide(m) + gap) - wide(m) - gap, w: wide(m) })) })
    top += h + gap
  }
  if (squares) {
    const cols = Math.max(3, Math.round(width / (compact ? 170 : 200))), side = (width - gap * (cols - 1)) / cols
    for (let i = 0; i < photos.length; i += cols) add(photos.slice(i, i + cols), side, () => side)
  } else {
    const want = compact ? 150 : 230
    /** how high these are when they fill the width */
    const high = (list: T[], sum: number) => (width - gap * (list.length - 1)) / sum
    let row: T[] = [], sum = 0
    for (const m of photos) {
      const s = shape(m)
      if (row.length) {
        const now = high(row, sum), next = high([...row, m], sum + s)
        // one more would make it further off than it is
        if (next < want && now / want < want / next) {
          add(row, now, (x) => shape(x) * now)
          row = []
          sum = 0
        }
      }
      row.push(m)
      sum += s
    }
    // the last one isn't stretched to fill the width
    if (row.length) {
      const h = Math.min(last ?? want, high(row, sum))
      add(row, h, (x) => shape(x) * h)
    }
  }
  return { rows, height: Math.max(0, top - gap) }
}
