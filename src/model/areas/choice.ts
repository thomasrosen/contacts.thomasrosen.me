/*
 * Choosing the areas of one or several things with a tick for each area. What is clicked is only a draft at first:
 * it is done when nobody has clicked for a moment, or when the menu closes (AreaPicker.tsx). So the menu has to
 * know what will be there before anything is written, and that is worked out here. Nothing is ever without an area.
 */

/** One of the chosen things. */
export type Item = {
  /** the areas it is in */
  areas: string[]
  /** those with only something of it, without its name: a phone number that is nowhere else */
  part?: string[]
  /** false: whoever looks can only read it, and so can not add it anywhere */
  mayAdd?: boolean
  /** whether whoever looks may take it out of an area, were it not its last one */
  mayTakeOut: (area: string) => boolean
}
export type Draft = { area: string; way: 'in' | 'out' }
export type Ticked = 'all' | 'some' | 'none'

/** The areas each of them is in, and those with something of it, after the drafts: first all that is added, then what is taken out, in the order it was clicked. */
function after(items: Item[], drafts: Draft[]) {
  const into = drafts.filter((d) => d.way === 'in'), out = drafts.filter((d) => d.way === 'out')
  return items.map((x) => {
    const areas = new Set(x.areas), part = new Set(x.part)
    if (x.mayAdd !== false) for (const { area } of into) (areas.add(area), part.delete(area))
    for (const { area } of out) if (areas.size > 1 && areas.has(area) && (!x.areas.includes(area) || x.mayTakeOut(area))) areas.delete(area)
    return { areas, part }
  })
}
/** How an area stands then. `all` false: there are more of them than are known. */
export function tickOf(items: Item[], drafts: Draft[], area: string, all = true): Ticked {
  const now = after(items, drafts)
  if (all && now.length > 0 && now.every((x) => x.areas.has(area))) return 'all'
  return now.some((x) => x.areas.has(area) || x.part.has(area)) ? 'some' : 'none'
}

/**
 * The drafts after a click on an area; undefined if a click can not change anything there. Where all are in it they
 * are taken out, else they are all added. Where only some are in it, a third click leaves it as it was. No click
 * changes how another area stands.
 */
export function clicked(items: Item[], drafts: Draft[], area: string, areas: string[], all = true): Draft[] | undefined {
  const others = drafts.filter((d) => d.area !== area), draft = drafts.find((d) => d.area === area)?.way
  const was = tickOf(items, others, area, all), now = tickOf(items, drafts, area, all)
  const ways: (Draft['way'] | undefined)[] = was === 'all' ? [undefined, 'out'] : was === 'none' ? [undefined, 'in'] : [undefined, 'in', 'out']
  const at = ways.indexOf(draft)
  for (const way of [...ways.slice(at + 1), ...ways.slice(0, Math.max(at, 0))]) {
    const next: Draft[] = way ? [...others, { area, way }] : others
    if (tickOf(items, next, area, all) !== now && areas.every((a) => a === area || tickOf(items, next, a, all) === tickOf(items, drafts, a, all))) return next
  }
  return undefined
}
