/*
 * Which files a server keeps when it has room for only some of them: those opened most. Each server
 * counts for itself, and for every kind of file alike. An opening counts half after three months, so
 * that what was looked at a lot years ago makes room for what is looked at now.
 */

const HALF = 90 * 24 * 60 * 60 * 1000

/** `n`: how often it was opened, worth as much as at the time `at`. */
export type Opened = { n: number; at: number }

export const worth = (o: Opened | undefined, now: number) => (o ? o.n * 2 ** ((o.at - now) / HALF) : 0)
export const openedAgain = (o: Opened | undefined, now: number): Opened => ({ n: worth(o, now) + 1, at: now })

export type Rank = {
  size: number
  /** it is nowhere else, or has to be here for another reason */
  stays: boolean
  /** it is being looked at right now */
  now: boolean
  /** see `worth` */
  worth: number
  /** when it was last shown, higher is later; decides between those opened as often */
  seen: number
}

/** What has to go so that all of it takes no more than `goal`, the least needed first. */
export function whatGoes<T>(all: T[], goal: number, rank: (x: T) => Rank): T[] {
  const ranked = all.map((x) => ({ x, r: rank(x) }))
  let total = ranked.reduce((n, { r }) => n + r.size, 0)
  if (total <= goal) return []
  const gone: T[] = []
  // sort keeps the order in which they came where nothing tells them apart
  for (const { x, r } of ranked.filter(({ r }) => !r.stays).sort(({ r: a }, { r: b }) => Number(a.now) - Number(b.now) || a.worth - b.worth || a.seen - b.seen)) {
    // a little more, so that not every new file starts this again
    if (total <= goal * 0.95) break
    total -= r.size
    gone.push(x)
  }
  return gone
}
