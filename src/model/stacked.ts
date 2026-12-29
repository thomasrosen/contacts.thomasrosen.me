import { useEffect } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { jsonBody, request } from '@/browser/page'
import type { Stacks } from './mediaFar'
import { useLibraryChanges } from './mediaStore'
import { frontLabels } from './places'

/*
 * The stacks of the whole library (stacks.ts) as this browser's server has worked them out: asked for
 * while somebody shows them, again after changes and until every photo was compared.
 */

type Known = { /** the stack of each photo that is in one, the one on top first */ by: Map<string, string[]>; of: string; left: number }
const useKnown = create<Known>(() => ({ by: new Map(), of: '', left: -1 }))

/** Least time between two questions, and until the server has a change made here. */
const REST = 3000, SOON = 400
let users = 0, last = 0, front: string[] = [], timer: ReturnType<typeof setTimeout> | undefined, running = false

function soon(ms: number) {
  clearTimeout(timer)
  timer = setTimeout(() => void ask(), ms)
}
async function ask() {
  if (!users || running) return
  running = true
  try {
    const { of, left, stacks } = (await (await request('/media/find/stacks', jsonBody({ front, known: useKnown.getState().of }))).json()) as Stacks
    if (stacks) useKnown.setState({ by: new Map(stacks.flatMap((s) => s.map((id): [string, string[]] => [id, s]))), of, left })
    else if (left !== useKnown.getState().left) useKnown.setState({ left })
    if (left) soon(REST / 2)
  } catch (err) {
    console.error('stacks', err)
    soon(REST * 3)
  } finally {
    running = false
    last = Date.now()
  }
}

const NONE = new Map<string, string[]>()
/** The stack of each photo that is in one, the one on top first. */
export function useStacks(doc: Y.Doc, on = true): Map<string, string[]> {
  const changes = useLibraryChanges(), labels = frontLabels(doc).join(' ')
  useEffect(() => {
    if (!on) return
    users++
    return () => void users--
  }, [on])
  useEffect(() => {
    if (!on) return
    front = labels ? labels.split(' ') : []
    soon(Math.max(SOON, last + REST - Date.now()))
    // a change made here may need longer to get there
    const once = setTimeout(() => soon(0), REST + SOON)
    return () => clearTimeout(once)
  }, [on, changes, labels])
  return useKnown((k) => (on ? k.by : NONE))
}

/** Of several of one stack only the best one, where the first of them stood. `stacks`: which others it stands for, itself first. */
export function fold<T extends { id: string }>(list: T[], by: Map<string, string[]>): { list: T[]; stacks: Map<string, string[]> } {
  const stacks = new Map<string, string[]>()
  if (!by.size) return { list, stacks }
  const here = new Map<string, T>()
  for (const m of list) if (by.has(m.id)) here.set(m.id, m)
  const seen = new Set<string[]>(), out: T[] = []
  for (const m of list) {
    const stack = by.get(m.id)
    if (!stack) {
      out.push(m)
      continue
    }
    if (seen.has(stack)) continue
    seen.add(stack)
    const some = stack.filter((id) => here.has(id))
    if (some.length > 1) stacks.set(some[0], some)
    out.push(here.get(some[0])!)
  }
  return { list: out, stacks }
}
