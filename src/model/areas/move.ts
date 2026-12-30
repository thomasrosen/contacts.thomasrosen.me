import * as Y from 'yjs'
import { API_KEYS } from '../apiKeys'
import { getRoots } from '../schema'
import { areaMap, viewAs } from './rights'
import { areaRoot, BOOK, inArea, MAIN, MEMBER, OBJECTS, ownRoot } from './scope'

/*
 * An address book from before there were areas (1.x) becomes one with areas, once: everything it holds moves
 * into the first area, `main`. The ids stay, and so does every value. What was deleted for good does not come
 * along (the old one is kept as it is, beside).
 *
 * It can't be done in place: an object and what was entered about it were written in one go, so nobody could
 * be given the one without the other. Everything is written anew: the objects as shells, and each entry in the
 * area, under the name of whoever made it (what somebody entered themselves they may take out again).
 *
 * A document in memory takes about twenty times what it holds, and a server has little: the old one is read
 * into plain values and thrown away before the new one is built.
 */

/** The roots of 1.x and where each goes. */
const OLD = { things: 'things', meta: 'meta', core: 'coreMembers', labels: 'labels', words: 'words', inbox: 'inbox', keys: API_KEYS } as const
const ROOTS = Object.values(OLD) as string[]
/** So many objects or entries are written at once. */
const PIECE = 200

class Kept {
  kind: 'map' | 'array' | 'text'
  value: Map<string, unknown> | unknown[]
  constructor(kind: 'map' | 'array' | 'text', value: Map<string, unknown> | unknown[]) {
    this.kind = kind
    this.value = value
  }
}

/** What a shared type holds, as plain values. */
function keep(v: unknown): unknown {
  if (v instanceof Y.Map) return new Kept('map', new Map([...v].map(([k, x]) => [k, keep(x)])))
  if (v instanceof Y.Text) return new Kept('text', v.toDelta() as unknown[])
  if (v instanceof Y.Array) return new Kept('array', v.toArray().map(keep))
  return v
}
/** A shared type again, not in a document yet. */
function again(v: unknown): unknown {
  if (!(v instanceof Kept)) return v
  if (v.kind === 'map') return new Y.Map([...(v.value as Map<string, unknown>)].map(([k, x]) => [k, again(x)] as [string, unknown]))
  if (v.kind === 'array') return Y.Array.from((v.value as unknown[]).map(again) as never[])
  const text = new Y.Text()
  text.applyDelta(v.value as unknown[])
  return text
}
const entries = (v: unknown): [string, unknown][] => (v instanceof Kept && v.kind === 'map' ? [...(v.value as Map<string, unknown>)] : [])
const field = (v: unknown, key: string) => (v instanceof Kept && v.kind === 'map' ? (v.value as Map<string, unknown>).get(key) : undefined)

/** Whether a document is one of 1.x: it has what was entered, and nothing of the areas. */
export function isBeforeAreas(doc: Y.Doc): boolean {
  if (doc.share.has(OBJECTS) || doc.share.has(BOOK) || [...doc.share.keys()].some((name) => name.startsWith('area/'))) return false
  return ROOTS.some((name) => doc.share.has(name) && doc.getMap(name).size > 0)
}

/**
 * The same address book with areas. `moderators`: the people who moderate the first area from the start (the
 * super admins). `take` gets it in pieces, as they are written. The old document is destroyed: it is of no use
 * any more.
 */
export function toAreas(old: Y.Doc, moderators: string[] = [], now = Date.now(), take?: (update: Uint8Array) => void): Y.Doc {
  const was = Object.fromEntries(ROOTS.map((name) => [name, keep(old.getMap(name))])) as Record<string, unknown>
  old.destroy()

  // who somebody was that is named as having entered something: an id, or a name from before there were ids
  const things = was[OLD.things], users = field(was[OLD.meta], 'users')
  const who = (by: unknown): string | undefined => {
    if (typeof by !== 'string' || !by) return undefined
    const first = field(things, by) ? by : field(users, by)
    if (typeof first !== 'string' || !field(things, first)) return undefined
    let id = first
    for (let i = 0; i < 10; i++) {
      const next = field(field(things, id), 'mergedInto')
      if (typeof next !== 'string' || !field(things, next)) break
      id = next
    }
    return id
  }

  const doc = new Y.Doc(), r = getRoots(doc)
  if (take) doc.on('update', take)
  const fill = (to: Y.Map<unknown>, from: unknown, but: string[] = []) => {
    for (const [k, v] of entries(from)) if (!but.includes(k)) to.set(k, again(v))
  }
  /** In pieces: a server can't store a change of any size in one. */
  const each = <T>(list: T[], f: (x: T) => void) => {
    for (let i = 0; i < list.length; i += PIECE) doc.transact(() => list.slice(i, i + PIECE).forEach(f))
  }
  viewAs(doc, undefined)
  doc.transact(() => {
    for (const [k, v] of entries(was[OLD.meta])) if (k === 'schemaVersion') r.book.set(k, v)
    // who is in the area comes first: every server has to know it before it takes what is in it
    const area = areaMap(doc, MAIN)
    for (const person of moderators) area.set(MEMBER + person, 'moderate')
    area.set('at', now)
  })

  // the shells
  const made = new Map<string, [Y.Map<unknown>, string, unknown][]>()
  each(entries(things), ([id, t]) => {
    const shell = new Y.Map<unknown>(), props = new Y.Map<unknown>()
    r.things.set(id, shell as never)
    fill(shell, t, ['props'])
    shell.set('props', props)
    for (const [key, entry] of entries(field(t, 'props'))) {
      const by = who(field(entry, 'createdBy')) ?? ''
      const list = made.get(by) ?? made.set(by, []).get(by)!
      list.push([props, key, entry])
    }
  })
  // what is in them, each under whoever made it
  for (const [by, list] of made) {
    viewAs(doc, by ? { user: by, admin: true } : undefined)
    each(list, ([props, key, entry]) => props.set(key, again(entry)))
  }
  viewAs(doc, undefined)

  doc.transact(() => {
    for (const [name, root] of [['meta', OLD.meta], ['core', OLD.core], ['labels', OLD.labels], ['words', OLD.words], ['inbox', OLD.inbox]] as const) fill(doc.getMap(inArea(MAIN, name)), was[root], name === 'meta' ? ['schemaVersion'] : [])
    // every key to the account it acts as: nobody else gets it any more
    for (const [id, key] of entries(was[OLD.keys])) {
      const person = who(field(key, 'actsAs')) ?? who(field(key, 'createdBy'))
      if (person) doc.getMap(ownRoot(person, API_KEYS)).set(id, again(key))
    }
  })
  if (take) doc.off('update', take)
  return doc
}

/** Whether there is a first area: an address book with areas always has one. */
export const hasFirstArea = (doc: Y.Doc) => doc.share.has(areaRoot(MAIN)) && doc.getMap(areaRoot(MAIN)).size > 0
