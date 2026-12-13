import { computeLayout, type LayoutRequest } from './graphLayout'

/**
 * Computes the graph layout in the background, so a big network never blocks typing or
 * scrolling. Gets the nodes and pairs, answers with the positions (same result as on the main
 * thread: the layout is deterministic). Requests that were overtaken by a newer one while
 * waiting are skipped.
 */
let latest: (LayoutRequest & { seq: number }) | null = null
self.onmessage = (e: MessageEvent<LayoutRequest & { seq: number }>) => {
  const idle = !latest
  latest = e.data
  if (idle) setTimeout(run)
}
function run() {
  const req = latest
  latest = null
  if (!req) return
  const { seq, ...rest } = req
  self.postMessage({ seq, nodes: computeLayout(rest, (nodes) => self.postMessage({ seq, nodes, early: true })) })
}
