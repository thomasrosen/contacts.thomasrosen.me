/*
 * What is on screen comes first, whatever the app loads or works out one after the other: pictures,
 * previews that are missing, the sound of recordings, faces, labels, voices, texts for the search.
 *
 * The page itself says what it shows: every picture and file there carries its id (`data-media`,
 * `data-pick`), and whoever shows one big says it with `data-shows`. Long lists only hold what is near,
 * so what is on the page but out of sight is what could be seen in a moment.
 */

const SHOWN = '[data-shows],[data-media],[data-pick^="file:"]'
/** so long the page is not looked at again: short, as somebody scrolls meanwhile */
const KEEP = 50

/** How close each is: 3 open, 2 on screen, 1 on the page but scrolled out of sight or hidden, 0 not there. */
export type Near = (id: string) => number

let last: { at: number; near: Near } | undefined
export function nearness(): Near {
  if (typeof document === 'undefined') return () => 0
  if (last && performance.now() - last.at < KEEP) return last.near
  const found = new Map<string, number>()
  for (const el of document.querySelectorAll<HTMLElement>(SHOWN)) {
    const { shows, media, pick } = el.dataset, id = shows ?? media ?? pick!.slice('file:'.length)
    const was = found.get(id) ?? 0, at = shows ? 3 : 2
    if (was >= at) continue
    const r = el.getBoundingClientRect()
    const seen = r.width > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth && (el.checkVisibility?.({ visibilityProperty: true }) ?? true)
    found.set(id, Math.max(was, seen ? at : 1))
  }
  const near: Near = (id) => found.get(id) ?? 0
  last = { at: performance.now(), near }
  return near
}

/** The closest one; of several as close the first, or the one with the most of `worth`. */
export function nearest<T extends { id: string }>(list: readonly T[], near = nearness(), worth: (x: T) => number = () => 0): T | undefined {
  let best: T | undefined, most = -1, much = 0
  for (const x of list) {
    const n = near(x.id)
    if (n < most) continue
    const w = worth(x)
    if (n > most || w > much) (best = x), (most = n), (much = w)
  }
  return best
}

/** All of them, the closest first, else as they were. */
export const nearestFirst = <T extends { id: string }>(list: readonly T[], near = nearness()): T[] => [...list].sort((a, b) => near(b.id) - near(a.id))

/**
 * Does so many things at once; whenever one is done, the closest of those that wait is next, and not
 * the one that waits the longest. `patience`: one that takes longer no longer keeps the others waiting.
 */
export function lineOf(atOnce: number, patience = Infinity, near = nearness) {
  const waiting: { id: string; start: () => void }[] = []
  let running = 0
  const next = () => {
    while (running < atOnce && waiting.length) {
      const one = waiting.length > 1 ? nearest(waiting, near())! : waiting[0]
      waiting.splice(waiting.indexOf(one), 1)
      running++
      one.start()
    }
  }
  return {
    add: <T>(id: string, what: () => Promise<T>) =>
      new Promise<T>((done, fail) => {
        const start = () => {
          let over = false
          const end = () => {
            if (over) return
            over = true
            clearTimeout(timer)
            running--
            next()
          }
          const timer = patience === Infinity ? undefined : setTimeout(end, patience)
          void what().then(done, fail).finally(end)
        }
        waiting.push({ id, start })
        next()
      }),
    /** Whether anybody still waits for something. */
    busy: () => running > 0 || waiting.length > 0,
  }
}
