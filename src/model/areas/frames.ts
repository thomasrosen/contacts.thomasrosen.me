/*
 * Frames of the areas in the graph. A frame is a rectangle around everybody whose name lies in the area. So
 * that a rectangle never holds somebody who is not in its area, people are sorted into parts by the areas
 * they are in ("only family", "family and choir", "only choir"), and the parts get cells of a small grid,
 * chosen so that the cells of every area form a rectangle with nobody else in it. Where no grid can do that
 * for an area, it gets several rectangles. Never a wrong one.
 */

export type Part = {
  /** the areas everybody in it is in, sorted */
  areas: string[]
  ids: string[]
  /** its cell */
  col: number
  row: number
}
/** One rectangle of an area: around these parts (indexes). */
export type Frame = { area: string; parts: number[] }

type Cell = { col: number; row: number }
const box = (cells: Cell[]) => ({ c0: Math.min(...cells.map((c) => c.col)), c1: Math.max(...cells.map((c) => c.col)), r0: Math.min(...cells.map((c) => c.row)), r1: Math.max(...cells.map((c) => c.row)) })
const inside = (b: ReturnType<typeof box>, c: Cell) => c.col >= b.c0 && c.col <= b.c1 && c.row >= b.r0 && c.row <= b.r1

/** The rectangles of one area: its parts, merged as long as nobody else gets inside. */
function groupsOf(parts: Pick<Part, 'areas' | 'col' | 'row'>[], area: string): number[][] {
  let groups = parts.flatMap((p, i) => (p.areas.includes(area) ? [[i]] : []))
  const ok = (g: number[]) => {
    const b = box(g.map((i) => parts[i]))
    return parts.every((p, i) => g.includes(i) || p.areas.includes(area) || !inside(b, p))
  }
  for (let merged = true; merged; ) {
    merged = false
    outer: for (let a = 0; a < groups.length; a++)
      for (let b = a + 1; b < groups.length; b++)
        if (ok([...groups[a], ...groups[b]])) {
          groups = [...groups.filter((_, i) => i !== a && i !== b), [...groups[a], ...groups[b]]]
          merged = true
          break outer
        }
  }
  return groups
}

/** How many areas can not be one rectangle here. Fast: tried for every way to lay the parts out. */
function broken(parts: Pick<Part, 'areas'>[], at: Cell[], areas: string[]): number {
  let n = 0
  for (const a of areas) {
    let c0 = Infinity, c1 = -Infinity, r0 = Infinity, r1 = -Infinity
    for (let i = 0; i < parts.length; i++)
      if (parts[i].areas.includes(a)) {
        const { col, row } = at[i]
        if (col < c0) c0 = col
        if (col > c1) c1 = col
        if (row < r0) r0 = row
        if (row > r1) r1 = row
      }
    for (let i = 0; i < parts.length; i++)
      if (!parts[i].areas.includes(a) && at[i].col >= c0 && at[i].col <= c1 && at[i].row >= r0 && at[i].row <= r1) {
        n++
        break
      }
  }
  return n
}

/** Wide rather than high, close together, the big parts in the middle. */
function spread(parts: Pick<Part, 'ids'>[], at: Cell[]): number {
  const b = box(at), w = b.c1 - b.c0 + 1, h = b.r1 - b.r0 + 1, mc = (b.c0 + b.c1) / 2, mr = (b.r0 + b.r1) / 2
  const total = parts.reduce((s, p) => s + p.ids.length, 0) || 1
  return w * h * 10 + h * 3 + w + parts.reduce((s, p, i) => s + ((Math.abs(at[i].col - mc) + Math.abs(at[i].row - mr)) * p.ids.length) / total, 0)
}

/**
 * The parts with their cells. `of`: who is to be shown, with the areas their name lies in. `shown`: the areas
 * that get a frame, also the empty ones. Whoever is in none of them stands in a part without areas.
 */
export function partsOf(of: { id: string; areas: string[] }[], shown: string[]): Part[] {
  const by = new Map<string, { areas: string[]; ids: string[] }>()
  for (const n of of) {
    const areas = n.areas.filter((a) => shown.includes(a)).sort(), key = areas.join('|')
    if (!by.has(key)) by.set(key, { areas, ids: [] })
    by.get(key)!.ids.push(n.id)
  }
  // an area nobody is in is shown, too
  for (const a of shown) if (![...by.values()].some((p) => p.areas.includes(a))) by.set(`${a}|`, { areas: [a], ids: [] })
  // the same picture on every device: begin in a fixed order, the biggest first
  const parts = [...by.entries()].sort(([a, p], [b, q]) => q.ids.length - p.ids.length || (a < b ? -1 : a > b ? 1 : 0)).map(([, p]) => p)
  const n = parts.length
  if (n < 2) return parts.map((p) => ({ ...p, col: 0, row: 0 }))
  // room to leave cells empty: three areas that overlap in pairs need a hole in the middle
  const side = n <= 2 ? 2 : n <= 4 ? 3 : n <= 9 ? 4 : 5, mid = (side - 1) / 2
  // the cells from the middle outwards: what is found first is close together
  const cells: Cell[] = Array.from({ length: side * side }, (_, i) => ({ col: i % side, row: Math.floor(i / side) })).sort((a, b) => Math.hypot(a.col - mid, a.row - mid) - Math.hypot(b.col - mid, b.row - mid) || a.row - b.row || a.col - b.col)
  let best: Cell[] | null = null, least = Infinity
  /**
   * Every way to lay them out in which at most `allowed` areas fall apart, one part after the other. A part
   * more never mends an area, and never makes the picture smaller: what is already worse is not followed.
   */
  const search = (allowed: number) => {
    let budget = 150_000
    const at: Cell[] = [], used = new Array<boolean>(cells.length).fill(false)
    const go = (i: number) => {
      if (budget-- < 0) return
      const head = parts.slice(0, i), bad = i ? broken(head, at, shown) : 0
      if (bad > allowed) return
      if (i === n) {
        const c = bad * 1e6 + spread(parts, at)
        if (c < least) [best, least] = [at.slice(), c]
        return
      }
      if (i && best) {
        const b = box(at.slice(0, i))
        if (bad * 1e6 + (b.c1 - b.c0 + 1) * (b.r1 - b.r0 + 1) * 10 >= least) return
      }
      for (let k = 0; k < cells.length; k++) {
        if (used[k]) continue
        used[k] = true
        at[i] = cells[k]
        go(i + 1)
        used[k] = false
        at.length = i
        // the first part stands in the middle: every other place is the same picture, moved
        if (i === 0) break
      }
    }
    go(0)
  }
  for (let allowed = 0; allowed <= shown.length && !best; allowed++) search(allowed)
  // nothing found in time: side by side
  const placed: Cell[] = best ?? parts.map((_, i) => ({ col: i, row: 0 }))
  // rows and columns nobody is in take no room
  const cols = [...new Set(placed.map((c) => c.col))].sort((a, b) => a - b), rows = [...new Set(placed.map((c) => c.row))].sort((a, b) => a - b)
  return parts.map((p, i) => ({ ...p, col: cols.indexOf(placed[i].col), row: rows.indexOf(placed[i].row) }))
}

/** The rectangles of all areas. The biggest areas come first: they are drawn outermost. */
export function framesOf(parts: Part[], shown: string[]): Frame[] {
  const size = (a: string) => parts.reduce((s, p) => s + (p.areas.includes(a) ? p.ids.length : 0), 0)
  return [...shown]
    .sort((a, b) => size(b) - size(a) || (a < b ? -1 : 1))
    .flatMap((area) => groupsOf(parts, area).map((g) => ({ area, parts: g.sort((a, b) => a - b) })))
}
