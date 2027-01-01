import { useEffect, useRef, type RefObject } from 'react'
import type * as Y from 'yjs'
import { mediaIn } from '@/model/facts'
import { getThing, thingIdOf } from '@/model/ops'
import { entryPick, filePick, idOf, restOf, thingOf, type Box } from '@/model/picks'
import type { YProp } from '@/model/schema'

/*
 * What can be chosen says so on its element: `data-pick` with what it stands for (src/model/picks.ts), or `pickAll` for a stack.
 * Whoever carries `data-person-menu`, and a photo that is a button of its own, count by themselves. The parts of the window are
 * marked with `data-picks` (list, view, page, panel; file: what is open big), a drawing that is chosen in on its own with
 * `data-picks-own`, and where a drag already does something else with `data-no-pick`. Picking.tsx does the choosing.
 */

const PICK = '[data-pick],[data-person-menu],button[data-media]'
/** Places with a menu of their own, or where one chooses from a list. */
export const LONE_MENU = '[data-slot=context-menu-trigger],[data-slot=popover-content],[data-slot=dialog-content],[data-slot=menu-content],[data-slot=menu-sub-content]'
/** Text to be read or written, which is marked letter by letter; everything else in the app is not. */
export const TEXT = 'input,textarea,[contenteditable=true],[contenteditable=plaintext-only],.select-text,[data-doc-text],.textLayer,pre:not(button *),code:not(button *)'
/** A whole text: all of it is marked at once. */
export const WHOLE_TEXT = '[data-doc-text],article.select-text'

const held = new WeakMap<Element, string[]>()
/** For the element of a stack, which stands for everything that lies in it. */
export const pickAll = (picks: string[]) => ({
  'data-pick': '',
  ref: (el: HTMLElement | null) => {
    if (el) held.set(el, picks)
  },
})
/** For somebody or something mentioned in a text: chosen by itself, and copied as who is meant. `own`: with words of its own. */
export function refOf(doc: Y.Doc, ids: string[], own: boolean) {
  const picks = ids.flatMap((id) => (mediaIn(id) ? [filePick(mediaIn(id))] : getThing(doc, id) ? [id] : []))
  return { 'data-ref': ids.join(' '), 'data-ref-words': own ? '' : undefined, 'data-pick': picks.join(' ') || undefined }
}
/** What an entry is, to choose it. */
export function pickOf(prop: YProp) {
  const thing = thingOf(prop), id = thing && thingIdOf(thing)
  return id ? entryPick(id, idOf(prop)) : undefined
}
/** The same for an element that is made by hand (on the map), which chooses and shows it itself. */
export const holdPicks = (el: HTMLElement, picks: string[]) => void held.set(el, picks)
export const heldBy = (el: HTMLElement) => held.get(el) ?? []
/** What an element stands for. */
export function picksOf(el: HTMLElement): string[] {
  const { pick, personMenu, media } = el.dataset
  if (pick === '') return held.get(el) ?? []
  return pick ? pick.split(' ') : personMenu ? [personMenu] : media ? [filePick(media)] : []
}

/** The part of the window something lies in. */
export const areaOf = (el: Element | null | undefined) => el?.closest<HTMLElement>('[data-picks]') ?? undefined
/** What can be chosen where the pointer is: the innermost. */
export const pickAt = (el: Element | null | undefined) => el?.closest<HTMLElement>(PICK) ?? undefined

const sources = new Set<{ ref: RefObject<HTMLElement | null>; all: () => string[] }>()
/** For a view that does not have everything it shows on the page (a long list, a drawing): all of it, in and out of sight. */
export function useAllPicks(ref: RefObject<HTMLElement | null>, all: () => string[]) {
  const latest = useRef(all)
  useEffect(() => void (latest.current = all))
  useEffect(() => {
    const source = { ref, all: () => latest.current() }
    sources.add(source)
    return () => void sources.delete(source)
  }, [ref])
}

/** What can be chosen in an area and is on the page: of what lies in something else only that. */
export const picksShown = (area: HTMLElement) =>
  [...area.querySelectorAll<HTMLElement>(PICK)].filter((el) => !el.parentElement?.closest(PICK) && !el.closest('[data-picks-own],[data-slot=choosing]') && el.getClientRects().length > 0)
/** All that an area shows, with what is scrolled out of sight. */
export function picksIn(area: HTMLElement) {
  const here = [...sources].filter((s) => s.ref.current && area.contains(s.ref.current))
  const others = picksShown(area).filter((el) => !here.some((s) => s.ref.current!.contains(el)))
  return [...new Set([...here.flatMap((s) => s.all()), ...others.flatMap(picksOf)])]
}

const boxOf = (el: Element): Box => {
  const r = el.getBoundingClientRect()
  return { l: Math.max(0, r.left), t: Math.max(0, r.top), r: Math.min(innerWidth, r.right), b: Math.min(innerHeight, r.bottom) }
}
/** What can be seen of an area: list and panel lie over the sides of the view. */
export function seenOf(area: HTMLElement): Box {
  const over = ['list', 'panel'].includes(area.dataset.picks!) ? [] : [...document.querySelectorAll<HTMLElement>('[data-picks=list],[data-picks=panel]')]
  return restOf(boxOf(area), over.filter((o) => !area.contains(o)).map(boxOf))
}
/** Where something is hit: somebody's picture in a row stands for the row. */
export const hitBox = (el: HTMLElement): Box => {
  const r = (el.dataset.pick === undefined && el.closest('button') ? el.closest('button')! : el).getBoundingClientRect()
  return { l: r.left, t: r.top, r: r.right, b: r.bottom }
}
