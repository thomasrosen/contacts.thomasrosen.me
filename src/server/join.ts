import * as Y from 'yjs'
import { inArea, MAIN, OBJECTS } from '../model/areas/scope'
import { getRoots, type Word, type YThing } from '../model/schema'

/*
 * Two address books that began apart become one. Yjs brings together everything that has an ID of its
 * own. But what both have under the same key without knowing of each other, it keeps from only one of
 * them, whichever that is: the categories every address book begins with, lists of labels, names in
 * other languages. So that a category somebody changed is not replaced by a fresh one, these are
 * compared before, and what was lost is put back as a change of its own.
 */

type Item = { id: { client: number; clock: number }; deleted: boolean }
/** Keys both have, each of its own. */
function apart(name: string, mine: Y.Doc, theirs: Y.Doc): string[] {
  const a = mine.getMap(name)._map as unknown as Map<string, Item>, b = theirs.getMap(name)._map as unknown as Map<string, Item>
  const knows = (doc: Y.Doc, { id }: Item) => Y.getState(doc.store, id.client) > id.clock
  return [...a].flatMap(([key, x]) => {
    const y = b.get(key)
    return y && !x.deleted && !y.deleted && !knows(theirs, x) && !knows(mine, y) ? [key] : []
  })
}

const partsOf = (t: YThing) => [t, ...((t.get('props') as Y.Map<Y.Map<unknown>> | undefined)?.values() ?? [])]
/** As it came with the address book. */
const untouched = (t: YThing) => partsOf(t).every((p) => ['system', undefined].includes((p.get('updatedBy') ?? p.get('createdBy')) as string | undefined))
const changedAt = (t: YThing) => Math.max(...partsOf(t).map((p) => Number(p.get('updatedAt') ?? p.get('createdAt')) || 0))
/** Whether mine is the one to keep. In doubt it is theirs; what was deleted here takes nothing away there. */
function mineCounts(mine: YThing, theirs: YThing) {
  if (mine.get('deletedAt') || untouched(mine)) return false
  return !!theirs.get('deletedAt') || untouched(theirs) || changedAt(mine) > changedAt(theirs)
}

const load = (updates: Iterable<Uint8Array>) => {
  const doc = new Y.Doc()
  for (const u of updates) Y.applyUpdate(doc, u)
  return doc
}
/** What has to be added after both have flowed together; undefined: nothing. */
export function joining(own: Iterable<Uint8Array>, other: Uint8Array[]): Uint8Array | undefined {
  const mine = load(own), theirs = load(other), all = load([Y.encodeStateAsUpdate(mine), ...other])
  try {
    const a = getRoots(mine), b = getRoots(theirs), c = getRoots(all), before = Y.encodeStateVector(all), same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y)
    let changed = false
    const set = <T>(map: Y.Map<T>, key: string, value: T) => {
      map.set(key, value)
      changed = true
    }
    all.transact(() => {
      for (const id of apart(OBJECTS, mine, theirs)) {
        const x = a.things.get(id)!, y = b.things.get(id)!, keep = mineCounts(x, y) ? x : y
        if (!same(c.things.get(id)!.toJSON(), keep.toJSON())) set(c.things, id, keep.clone())
      }
      for (const key of apart(inArea(MAIN, 'labels'), mine, theirs)) {
        const now = c.labels.get(key)!
        for (const [label, at] of [...a.labels.get(key)!, ...b.labels.get(key)!]) if (!now.has(label)) set(now, label, at)
      }
      for (const key of apart(inArea(MAIN, 'words'), mine, theirs)) {
        const x = a.words.get(key)!, y = b.words.get(key)!, word: Word = { ...y, more: { ...x.more, ...y.more } }
        if (!same(c.words.get(key), word)) set(c.words, key, word)
      }
      for (const key of apart(inArea(MAIN, 'meta'), mine, theirs)) if (!same(c.meta.get(key), b.meta.get(key))) set(c.meta, key, b.meta.get(key))
    })
    return changed ? Y.encodeStateAsUpdate(all, before) : undefined
  } finally {
    for (const d of [mine, theirs, all]) d.destroy()
  }
}

// ---------------------------------------------------------------- a file that has another ID now

export type NewIds = Map<string, string>
/** In a text: only in its signs, like `@{ID|words}`. */
const inText = (s: string, ids: NewIds) => s.replace(/@\{[^{}|]*/g, (sign) => sign.replace(/[\w-]+/g, (id) => ids.get(id) ?? id))
/** The same with other IDs, or exactly the same. */
export function withIds<T>(value: T, ids: NewIds): T {
  if (typeof value === 'string') return (ids.get(value) ?? (value.includes('@{') ? inText(value, ids) : value)) as T
  if (!value || typeof value !== 'object' || value instanceof Uint8Array) return value
  let other = false
  const go = (x: unknown) => {
    const y = withIds(x, ids)
    if (y !== x) other = true
    return y
  }
  const next = Array.isArray(value) ? value.map(go) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, go(v)]))
  return other ? (next as T) : value
}
export function renameIn(doc: Y.Doc, ids: NewIds) {
  const walk = (type: unknown) => {
    if (type instanceof Y.Text) {
      const text = type.toString()
      for (const m of [...text.matchAll(/@\{[^{}|]*/g)].reverse()) {
        const now = inText(m[0], ids)
        if (now === m[0]) continue
        type.insert(m.index + m[0].length, now.slice(2))
        type.delete(m.index + 2, m[0].length - 2)
      }
    } else if (type instanceof Y.Map) {
      for (const [k, v] of [...type.entries()]) {
        if (v instanceof Y.AbstractType) walk(v)
        // the small profile picture: a picture of its own, not the file it is from
        else if (k !== 'photo') {
          const now = withIds(v, ids)
          if (now !== v) type.set(k, now)
        }
      }
    } else if (type instanceof Y.Array) {
      type.toArray().forEach((v: unknown, i) => {
        if (v instanceof Y.AbstractType) return walk(v)
        const now = withIds(v, ids)
        if (now === v) return
        type.delete(i)
        type.insert(i, [now])
      })
    }
  }
  doc.transact(() => walk(getRoots(doc).things))
}
