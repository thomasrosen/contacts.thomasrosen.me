import type { MainView, Selection } from '@/context'

/*
 * Desktop: at most two things are seen at a time, one big and one small on a card over it. Which of the two
 * stands at the left follows from the way there: what is new comes in from the right, and what was there moves on
 * to the left until it has no room left. Help: docs/basics/side-by-side. Only rules in here, no state (that is ui.ts).
 */

export type Side = 'left' | 'right'
/** A view (map, grid …), or what is open: a person, an event … */
export type Pane = { view: MainView } | { page: Selection }
/** `side`: where the small one stands. */
export type Panes = { big: Pane; small: Pane | null; side: Side }
/** Where something was clicked; null: in neither of them (search, menu of the views). */
export type From = 'big' | 'small' | null

const other = (s: Side): Side => (s === 'left' ? 'right' : 'left')
export const pageOf = (p: Pane | null) => (p && 'page' in p ? p.page : null)
export const viewOf = (p: Pane | null) => (p && 'view' in p ? p.view : null)

/** Views drawn on a big plane that is moved and zoomed: they need the room, there is no small one of them. */
const DRAWINGS: MainView[] = ['graph', 'map', 'tree', 'orgs']
export const isDrawing = (v: MainView) => DRAWINGS.includes(v)
/** What moves from being big to the small card; what there is only big drops out. */
const asSmall = (p: Pane | null) => (p && 'view' in p && isDrawing(p.view) ? null : p)
const arrange = (big: Pane, small: Pane | null, side: Side): Panes => ({ big, small: asSmall(small), side: asSmall(small) ? side : 'right' })

/** The small one becomes the big one and the other way round: each goes on in its direction. */
export const swapped = (p: Panes): Panes => (p.small ? arrange(p.small, p.big, other(p.side)) : p)

export type Rules = {
  /** the same thing (selectionKey) */
  same: (a: Selection, b: Selection) => boolean
  /** there is a page of it, and not only a card */
  canBeBig: (s: Selection) => boolean
}

/** A person, an event … is opened: where one of its kind is already (an event only if that is the small one), else small, at the right. `big`: asked for as the big one. */
export function openPage(p: Panes, page: Selection, from: From, rules: Rules, big = false): Panes {
  const at = (k: 'big' | 'small') => pageOf(p[k])
  const put = (k: 'big' | 'small'): Panes => ({ ...p, [k]: { page } })
  const here = (['small', 'big'] as const).find((k) => at(k) && rules.same(at(k)!, page))
  if (big && rules.canBeBig(page)) {
    if (here === 'big') return put('big')
    if (here === 'small') return swapped(put('small'))
    return arrange({ page }, p[from ?? 'big'] ?? p.big, 'left')
  }
  if (here) return put(here)
  const order = from === 'big' ? (['big', 'small'] as const) : (['small', 'big'] as const)
  const fits = order.find((k) => at(k)?.kind === page.kind && (k === 'small' || (page.kind !== 'event' && rules.canBeBig(page))))
  if (fits) return put(fits)
  // from a list into what stands next to it
  if (from === 'small' && viewOf(p.small) && at('big') && rules.canBeBig(page)) return put('big')
  if (at('small')) return put('small')
  return { big: p.big, small: { page }, side: 'right' }
}

/**
 * A view is opened from something (the photos of a person): it stays where it is if it can be seen, else it comes in
 * small at the right, and where it was asked for is big next to it. A drawing (the map from an address) comes in big.
 */
export function openView(p: Panes, view: MainView, from: From, rules: Pick<Rules, 'canBeBig'>): Panes {
  if (viewOf(p.big) === view || viewOf(p.small) === view) return p
  const asked = p[from ?? (pageOf(p.small) ? 'small' : 'big')] ?? p.big, page = pageOf(asked)
  if (isDrawing(view)) return arrange({ view }, asked, 'left')
  return { big: page && !rules.canBeBig(page) ? p.big : asked, small: { view }, side: 'right' }
}

/** A view is chosen in the menu of them: it is the big one. `keeps`: what is open stays next to it. */
export function chooseView(p: Panes, view: MainView, keeps: boolean): Panes {
  if (viewOf(p.big) === view) return p
  if (viewOf(p.small) === view) return swapped(p)
  const small = keeps ? (pageOf(p.small) ? p.small : pageOf(p.big) ? p.big : null) : null
  return { big: { view }, small, side: small === p.small ? p.side : 'left' }
}
