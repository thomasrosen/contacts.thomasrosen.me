/*
 * Which label floats at the top of a long list, and how large it is (FloatingLabel.tsx). All in px from the
 * beginning of the list; `at` is the height the labels float at.
 */

/** How high a label is. */
export const LABEL_H = 28

/** A label that floats from `from` on until the next one or a heading is there. `swaps`: nothing of it stands in the list, so the next one just takes its place. */
export type Stop = { key: string; text: string; from: number; until: number; swaps?: boolean }

/** The last of those that begin at or above `at`; half a pixel is forgiven, browsers round where they scroll to. */
export function rowAt(starts: number[], at: number): number {
  let lo = 0, hi = starts.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (starts[mid] <= at + 0.5) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

/** The label to be seen, if any. It shrinks as what comes next reaches it, so that the two never overlap. */
export function stopAt(stops: Stop[], at: number): { stop: Stop; size: number } | undefined {
  const stop = stops[rowAt(stops.map((s) => s.from), at)]
  if (!stop || at + 0.5 >= stop.until) return undefined
  return { stop, size: stop.swaps ? 1 : Math.min(1, (stop.until - at) / LABEL_H) }
}

/** What is in the list, from top to bottom. */
export type Row = { start: number; /** a heading */ head?: string; /** a smaller label of its own line */ mark?: string; /** what the first thing in a row of several is under */ under?: string }

/** The labels for what is below a heading (`heads`) and for the smaller parts (`marks`). Each floats from where it stands in the list itself. */
export function stopsOf(rows: Row[]): { heads: Stop[]; marks: Stop[] } {
  const heads: Stop[] = [], marks: Stop[] = []
  const end = (stops: Stop[], until: number) => {
    const last = stops.at(-1)
    if (last && last.until === Infinity) last.until = until
  }
  for (const { start, head, mark, under } of rows) {
    if (head !== undefined) {
      const last = marks.at(-1)
      // the last one of a part leaves as the heading comes, it has nothing to swap with
      if (last?.until === Infinity) last.swaps = false
      end(heads, start)
      end(marks, start)
      heads.push({ key: `${head}:${start}`, text: head, from: start, until: Infinity })
    }
    const text = mark ?? under, last = marks.at(-1)
    if (!text || (last?.until === Infinity && last.text === text)) continue
    end(marks, start)
    marks.push({ key: `${text}:${start}`, text, from: start, until: Infinity, swaps: mark === undefined })
  }
  return { heads, marks }
}
