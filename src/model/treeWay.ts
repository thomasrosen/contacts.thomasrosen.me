import { TREE, type Point, type TreeLayout, type TreePath } from './familyTree'

/*
 * What the family tree puts forward for the chosen people: the closest relatives of one, or the
 * way between several (over parents, children and partners, as the lines are drawn).
 */

export type Emphasis = {
  /** everyone who stays as they are; the others step back a little */
  people: Set<string>
  /** the lines from one chosen person to the next */
  ways: TreePath[]
}

/** Parents, brothers and sisters, children and partners. */
function closest(l: TreeLayout, id: string): Set<string> {
  const out = new Set([id])
  const parents = l.links.parents.filter(([, c]) => c === id).map(([p]) => p)
  for (const p of parents) out.add(p)
  for (const [p, c] of l.links.parents) if (p === id || parents.includes(p)) out.add(c)
  for (const [a, b] of l.links.couples) if (a === id || b === id) out.add(a === id ? b : a)
  // step-parents
  for (const p of l.paths) if (p.id.startsWith('step:') && (p.from[0] === id || p.to[0] === id)) out.add(p.from[0]).add(p.to[0])
  return out
}

/** From `from` to the nearest of `to`, one connection after the other. */
function shortest(l: TreeLayout, from: string, to: Set<string>): string[] | null {
  const next = new Map<string, string[]>()
  const add = (a: string, b: string) => {
    next.set(a, [...(next.get(a) ?? []), b])
    next.set(b, [...(next.get(b) ?? []), a])
  }
  for (const [p, c] of l.links.parents) add(p, c)
  for (const [a, b] of [...l.links.couples, ...l.links.others]) add(a, b)
  const prev = new Map([[from, '']])
  const queue = [from]
  for (const x of queue) {
    if (to.has(x)) {
      const way = []
      for (let c = x; c; c = prev.get(c)!) way.unshift(c)
      return way
    }
    for (const y of next.get(x) ?? [])
      if (!prev.has(y)) {
        prev.set(y, x)
        queue.push(y)
      }
  }
  return null
}

/** The line from one person to the next: from a parent all the way down to the child, or between two side by side. */
function lineBetween(l: TreeLayout, a: string, b: string): TreePath | null {
  const id = `way:${[a, b].sort().join('|')}`
  for (const [p, c] of [[a, b], [b, a]]) {
    const down = l.paths.find((x) => x.kind === 'child' && x.from.includes(p) && x.to.length === 1 && x.to[0] === c && !x.id.startsWith('port:'))
    if (!down?.pts) continue
    const port = down.from.length > 1 ? l.paths.find((x) => x.id.startsWith('port:') && x.from[0] === p && x.to.includes(c)) : undefined
    const at = l.nodes.get(p)!
    const [x, y] = down.pts[0]
    // from the middle between two partners: first along the line between them
    // in a ring: along the own line to the middle
    const own = down.from.length > 2 ? l.paths.find((x) => x.id.startsWith('ring:') && x.from[0] === p && x.pts![1][0] === down.pts![0][0] && x.pts![1][1] === down.pts![0][1]) : undefined
    const start: Point[] = port?.pts ?? own?.pts?.map(([x, y]): Point => [x, y]) ?? (down.from.length > 1 && Math.abs(y - at.y) < 1 ? [[at.x + Math.sign(x - at.x) * (TREE.R + 6), y]] : [])
    return { ...down, id, pts: [...start, ...down.pts], hops: [...(port?.hops ?? []), ...(down.hops ?? [])], pairs: [] }
  }
  const [one, two] = [[a, b], [b, a]].map(([p, o]) => l.paths.find((x) => x.id.startsWith('ring:') && x.from[0] === p && x.to.includes(o)))
  if (one?.pts && two?.pts) return { ...one, id, pts: [...one.pts, two.pts[0]], pairs: [] }
  const beside = l.paths.find((x) => x.kind !== 'child' && ((x.from[0] === a && x.to[0] === b) || (x.from[0] === b && x.to[0] === a)))
  return beside ? { ...beside, id, pairs: [] } : null
}

export function emphasisOf(l: TreeLayout, chosen: string[]): Emphasis | null {
  const ids = chosen.filter((id) => l.nodes.has(id))
  if (!ids.length) return null
  if (ids.length === 1) return { people: closest(l, ids[0]), ways: [] }
  const people = new Set([ids[0]])
  const ways = new Map<string, TreePath>()
  for (const id of ids.slice(1)) {
    const way = shortest(l, id, people) ?? [id]
    for (const [i, x] of way.entries()) {
      people.add(x)
      const line = i ? lineBetween(l, way[i - 1], x) : null
      if (line) ways.set(line.id, line)
    }
  }
  return { people, ways: [...ways.values()] }
}

/** Does a line belong to what is put forward? The shape between three or more only with all of them. */
export const isNear = (p: TreePath, people: Set<string>) => (p.blob ? p.from.every((x) => people.has(x)) : p.from.some((x) => people.has(x)) && p.to.some((x) => people.has(x)))
