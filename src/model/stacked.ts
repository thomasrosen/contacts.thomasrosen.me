import { useEffect, useMemo } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { jsonBody, request } from '@/browser/page'
import { useDocVersion } from '@/hooks/useY'
import { partsOf } from './address'
import { eventArea } from './eventArea'
import { pilesAsk } from './eventTime'
import { pileThings } from './pileThings'
import { placeOf } from './geoPeople'
import type { Piles, PilesOf, Stacks } from './mediaFar'
import { mediaOf, useLibraryChanges } from './mediaStore'
import { fixedAddresses, liveThings, memoDoc } from './ops'
import { setPiles, setTowns } from './pileNames'
import { findPile, flat, scopeKey, scopeOf, type Pile, type Scope } from './piles'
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
  let last = 0, took = 0, due = Infinity, timer: ReturnType<typeof setTimeout> | undefined, running = false, missed = false
  const me = {
    users: 0,
    soon(ms: number) {
      clearTimeout(timer)
      due = Date.now() + ms
      timer = setTimeout(() => {
        due = Infinity
        void ask()
      }, ms)
    },
    /** after a change: soon, but not all the time. Further changes never put it off: while another device uploads many files it would never be asked */
    changed() {
      const at = Math.max(Date.now() + SOON, last + Math.max(REST, took * 10))
      if (at < due) me.soon(at - Date.now())
    },
  }
  async function ask() {
    if (!me.users) return
    // what changed while the server was still working on the last answer is asked for after it
    if (running) return void (missed = true)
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
      if (missed) me.changed()
      missed = false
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

/** Of several of one stack only the best one, where the first of them stood. `stacks`: which others it stands for, itself first. `apart`: those that stand for something else already. */
export function fold<T extends { id: string }>(list: T[], by: Map<string, string[]>, apart?: Map<string, unknown>): { list: T[]; stacks: Map<string, string[]> } {
  const stacks = new Map<string, string[]>()
  if (!by.size) return { list, stacks }
  const here = new Map<string, T>()
  for (const m of list) if (by.has(m.id) && !apart?.has(m.id)) here.set(m.id, m)
  const seen = new Set<string[]>(), out: T[] = []
  for (const m of list) {
    const stack = apart?.has(m.id) ? undefined : by.get(m.id)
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

/** What is known of each kind of stacks (`scopeKey`); without `items`: nothing yet. */
type Piled = { items?: (string | Pile)[]; of: string }
const usePiled = create<Record<string, Piled | undefined>>(() => ({}))
let told: (ReturnType<typeof pilesAsk> & Pick<PilesOf, 'things'>) | undefined, of: { doc: Y.Doc; version: number; at: number } | undefined
const askers = new Map<string, ReturnType<typeof asking>>()
/** One question for each kind of stacks. */
function piles(scope: Scope) {
  const key = scopeKey(scope)
  let q = askers.get(key)
  if (!q) askers.set(key, (q = asking<Piles>('/media/find/piles', () => ({ ...scope, events: [], ...told, ...(scope.all ? {} : { things: undefined }), front, known: usePiled.getState()[key]?.of }) satisfies PilesOf, ({ of, items }) => items && usePiled.setState({ [key]: { of, items } }))))
  return q
}
setPiles((id) => findPile(usePiled.getState()[scopeKey(scopeOf(id))]?.items ?? [], id), mediaOf)

setTowns((doc) =>
  memoDoc(doc, 'pileTowns', { keys: ['adr'] }, () => {
    const out = new Map<string, [number, number]>()
    for (const [, t] of liveThings(doc)) for (const [, p] of fixedAddresses(t)) {
      const { locality, region, country } = partsOf(p), at = locality && !out.has(locality) ? placeOf({ locality, region, country }) : null
      if (at && at.entry.kind !== 'country' && at.entry.kind !== 'region') out.set(locality!, at.entry.center)
    }
    return [...out]
  }),
)

const EMPTY: (string | Pile)[] = []
/** What lies in one of the stacks, or in all of them (`id` ''; `scope` says which); undefined: not known yet. */
export function usePile(doc: Y.Doc, id: string, on = true, scope: Scope = scopeOf(id)): (string | Pile)[] | undefined {
  const changes = useLibraryChanges(), version = useDocVersion(doc, { throttleMs: 2000 }), labels = frontLabels(doc).join(' ')
  // the stacks of nearly equal ones are a part of it: when they are other ones, so is this
  const same = useKnown((k) => k.of), key = scopeKey(id ? scopeOf(id) : scope)
  const prepare = () => {
    front = labels ? labels.split(' ') : []
    // thousands of events take a moment; where a town is can also become known without a change of the address book
    if (of?.doc === doc && of.version === version && Date.now() - of.at < 30_000) return
    of = { doc, version, at: Date.now() }
    const ask = pilesAsk(doc, (d, e) => eventArea(d, e).area), { things, linked } = pileThings(doc)
    told = { ...ask, events: ask.events.map((e) => ({ ...e, ids: linked.get(e.id) })), things }
  }
  useAsking(piles(id ? scopeOf(id) : scope), on, prepare, [changes, version, labels, same])
  const items = usePiled((p) => (on ? p[key]?.items : undefined))
  return useMemo(() => items && (id ? (findPile(items, id)?.items ?? EMPTY) : items), [items, id])
}
/** The photos in one stack, and what else lies there; undefined: not known yet. */
export function useInPile(doc: Y.Doc, id: string): Set<string> | undefined {
  const items = usePile(doc, id, !!id)
  return useMemo(() => (id && items ? new Set(flat(items)) : undefined), [id, items])
}
