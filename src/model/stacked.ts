import { useEffect, useMemo } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { jsonBody, request } from '@/browser/page'
import { useDocVersion } from '@/hooks/useY'
import { partsOf } from './address'
import { eventArea } from './eventArea'
import { eventSpans } from './eventTime'
import { placeOf } from './geoPeople'
import type { Piles, Stacks } from './mediaFar'
import { useLibraryChanges } from './mediaStore'
import { liveThings, memoDoc, propsOf } from './ops'
import { setPiles, setTowns } from './pileNames'
import { findPile, flat, type Pile, type Span } from './piles'
import { frontLabels } from './places'

/*
 * The stacks of the whole library as this browser's server has worked them out: those of photos that are
 * nearly the same (stacks.ts), and stacks in stacks (piles.ts). Asked for while somebody shows them, again
 * after changes and until every photo was compared.
 */

/** Least time between two questions, and until the server has a change made here. */
const REST = 3000, SOON = 400

/** Asks one question again and again as long as there are `users`. */
function asking<A extends { of: string; left?: number }>(path: string, body: () => object, take: (answer: A) => void) {
  let last = 0, took = 0, timer: ReturnType<typeof setTimeout> | undefined, running = false
  const me = {
    users: 0,
    soon(ms: number) {
      clearTimeout(timer)
      timer = setTimeout(() => void ask(), ms)
    },
    /** after a change: soon, but not all the time */
    changed: () => me.soon(Math.max(SOON, last + Math.max(REST, took * 10) - Date.now())),
  }
  async function ask() {
    if (!me.users || running) return
    running = true
    const start = Date.now()
    try {
      const answer = (await (await request(path, jsonBody(body()))).json()) as A
      take(answer)
      if (answer.left) me.soon(REST / 2)
    } catch (err) {
      console.error('stacks', err)
      me.soon(REST * 3)
    } finally {
      running = false
      last = Date.now()
      took = last - start
    }
  }
  return me
}
/** Asks while `on`, and anew whenever `changes` is something else. */
function useAsking(q: { users: number; soon: (ms: number) => void; changed: () => void }, on: boolean, prepare: () => void, changes: unknown[]) {
  useEffect(() => {
    if (!on) return
    q.users++
    return () => void q.users--
  }, [q, on])
  useEffect(() => {
    if (!on) return
    prepare()
    q.changed()
    // a change made here may need longer to get there
    const once = setTimeout(() => q.soon(0), REST + SOON)
    return () => clearTimeout(once)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, on, ...changes])
}

// ---------------------------------------------------------------- nearly the same

type Known = { /** the stack of each photo that is in one, the one on top first */ by: Map<string, string[]>; of: string; left: number }
const useKnown = create<Known>(() => ({ by: new Map(), of: '', left: -1 }))
let front: string[] = []
const stacks = asking<Stacks>('/media/find/stacks', () => ({ front, known: useKnown.getState().of }), ({ of, left, stacks }) => {
  if (stacks) useKnown.setState({ by: new Map(stacks.flatMap((s) => s.map((id): [string, string[]] => [id, s]))), of, left })
  else if (left !== useKnown.getState().left) useKnown.setState({ left })
})

const NONE = new Map<string, string[]>()
/** The stack of each photo that is in one, the one on top first. */
export function useStacks(doc: Y.Doc, on = true): Map<string, string[]> {
  const changes = useLibraryChanges(), labels = frontLabels(doc).join(' ')
  useAsking(stacks, on, () => (front = labels ? labels.split(' ') : []), [changes, labels])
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

// ---------------------------------------------------------------- stacks in stacks

const usePiled = create<{ /** undefined: not known yet */ items?: (string | Pile)[]; of: string }>(() => ({ of: '' }))
let events: Span[] = [], of: { doc: Y.Doc; version: number; at: number } | undefined
const piles = asking<Piles>('/media/find/piles', () => ({ events, front, known: usePiled.getState().of }), ({ of, items }) => items && usePiled.setState({ of, items }))
setPiles((id) => findPile(usePiled.getState().items ?? [], id))

setTowns((doc) =>
  memoDoc(doc, 'pileTowns', { keys: ['adr'] }, () => {
    const out = new Map<string, [number, number]>()
    for (const [, t] of liveThings(doc)) for (const [, p] of propsOf(t, 'adr')) {
      const { locality, region, country } = partsOf(p), at = locality && !out.has(locality) ? placeOf({ locality, region, country }) : null
      if (at && at.entry.kind !== 'country' && at.entry.kind !== 'region') out.set(locality!, at.entry.center)
    }
    return [...out]
  }),
)

const EMPTY: (string | Pile)[] = []
/** What lies in the whole gallery (`id` ''), or in one of its stacks; undefined: not known yet. */
export function usePile(doc: Y.Doc, id: string, on = true): (string | Pile)[] | undefined {
  const changes = useLibraryChanges(), version = useDocVersion(doc, { throttleMs: 2000 }), labels = frontLabels(doc).join(' ')
  // the stacks of nearly equal ones are a part of it: when they are other ones, so is this
  const same = useKnown((k) => k.of)
  const prepare = () => {
    front = labels ? labels.split(' ') : []
    // thousands of events take a moment; where a town is can also become known without a change of the address book
    if (of?.doc === doc && of.version === version && Date.now() - of.at < 30_000) return
    of = { doc, version, at: Date.now() }
    events = eventSpans(doc, (d, e) => eventArea(d, e).area)
  }
  useAsking(piles, on, prepare, [changes, version, labels, same])
  const items = usePiled((p) => (on ? p.items : undefined))
  return useMemo(() => items && (id ? (findPile(items, id)?.items ?? EMPTY) : items), [items, id])
}
/** The photos in one stack; undefined: not known yet. */
export function useInPile(doc: Y.Doc, id: string): Set<string> | undefined {
  const items = usePile(doc, id, !!id)
  return useMemo(() => (id && items ? new Set(flat(items)) : undefined), [id, items])
}
