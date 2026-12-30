import type * as Y from 'yjs'
import { getThing, isDeleted, isShell, kindOf } from './ops'
import { KIND, type YProp, type YThing } from './schema'

/*
 * What is chosen, all of it in one list of texts (`picked` in state/ui.ts): the id of a person, organisation, place, event,
 * fact or thing; `file:` and the id of a photo or file; `entry:` and thing/entry for a single phone number or date.
 */

export const filePick = (id: string) => `file:${id}`
export const entryPick = (thing: string, prop: string) => `entry:${thing}/${prop}`
export const isFilePick = (pick: string) => pick.startsWith('file:')

export type Entry = { thing: string; prop: string }
export type Picks = { /** ids of what the address book has */ things: string[]; files: string[]; entries: Entry[] }

/** What is meant by each of them. */
export function sortPicks(picks: string[]): Picks {
  const out: Picks = { things: [], files: [], entries: [] }
  for (const p of picks) {
    if (isFilePick(p)) out.files.push(p.slice(5))
    else if (p.startsWith('entry:')) {
      const at = p.lastIndexOf('/')
      out.entries.push({ thing: p.slice(6, at), prop: p.slice(at + 1) })
    } else out.things.push(p)
  }
  return out
}

/** Those of the address book that can be opened together: people and organisations. */
export const contactsIn = (doc: Y.Doc, picks: string[]) => picks.filter((id) => ([KIND.person, KIND.org] as string[]).includes(kindOf(getThing(doc, id))))

/** The entry a pick stands for, while it is there. */
export const entryOf = (doc: Y.Doc, { thing, prop }: Entry): YProp | undefined => {
  const p = (getThing(doc, thing)?.get('props') as Y.Map<YProp> | undefined)?.get(prop)
  return p && !p.get('deletedAt') ? p : undefined
}

/** Whose entry it is, and its own id. */
export const thingOf = (prop: YProp) => (prop._item?.parent as YProp | undefined)?._item?.parent as YThing | undefined
export const idOf = (prop: YProp) => prop._item?.parentSub ?? ''

/** Without what was deleted or merged meanwhile. `gone`: photos and files in the trash. */
export function livePicks(doc: Y.Doc, picks: string[], gone: (file: string) => boolean) {
  return picks.filter((pick) => {
    const { things: [thing], files: [file], entries: [entry] } = sortPicks([pick])
    if (file) return !gone(file)
    const t = getThing(doc, thing ?? entry?.thing)
    return !!t && (!isDeleted(t) || isShell(t)) && (!entry || !!entryOf(doc, entry))
  })
}

const sets = new WeakMap<string[], Set<string>>()
/** The same list to ask quickly, also when everything there is was chosen. */
export function setOf(picks: string[]) {
  let set = sets.get(picks)
  if (!set) sets.set(picks, (set = new Set(picks)))
  return set
}
export const allPicked = (picked: string[], some: string[]) => some.length > 0 && some.every((p) => setOf(picked).has(p))

/** With these added or taken out; `on` missing: taken out when all of them are in it. */
export function toggled(picked: string[], some: string[], on = !allPicked(picked, some)) {
  if (on) return [...new Set([...picked, ...some])]
  const out = new Set(some)
  return picked.filter((p) => !out.has(p))
}

// ---------------------------------------------------------------- where on the screen

export type Box = { l: number; t: number; r: number; b: number }
export const touches = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t

/** What can be seen of an area with others lying over its sides: each takes away as little as it can. */
export function restOf(area: Box, over: Box[]): Box {
  return over.reduce((a, o) => {
    if (!touches(a, o)) return a
    const left = [{ ...a, l: Math.max(a.l, o.r) }, { ...a, r: Math.min(a.r, o.l) }, { ...a, t: Math.max(a.t, o.b) }, { ...a, b: Math.min(a.b, o.t) }]
    const size = (x: Box) => Math.max(0, x.r - x.l) * Math.max(0, x.b - x.t)
    return left.reduce((best, x) => (size(x) > size(best) ? x : best))
  }, area)
}
