/**
 * The files that stand together at the top of the photos while they are sent: all of one go, also those that have
 * arrived already, until the last one is there. Else every file that arrives would push the others around.
 * `waiting`: those the cloud does not have yet, and whether that failed so far; only failed ones left keep nobody else there.
 * `more`: others are still being read. The same list as before if nothing changed.
 */
export function sentTogether(was: string[], waiting: Map<string, boolean>, more: boolean): string[] {
  const going = more || [...waiting.values()].some((failed) => !failed), known = new Set(was)
  const next = going ? [...was, ...[...waiting.keys()].filter((id) => !known.has(id))] : [...waiting.keys()]
  return next.length === was.length && next.every((id) => known.has(id)) ? was : next
}
