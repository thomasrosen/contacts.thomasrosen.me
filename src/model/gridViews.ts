import { PARTS, type Part } from './everything'
import { DEFAULT_SORT, type GridGroup, type GridSort } from './gridOrder'
import { DOC_KINDS, type DocKind } from './media'
import type { PilesBy } from './piles'

/*
 * The views that list what there is: address book, files, notes, recipes and facts. They are one and the same
 * (components/doc/Documents.tsx) and can all show everything; they only begin with something else. Here stands
 * with what. What somebody changes is kept for each of them on its own (`grids` in state/ui.ts).
 */

export type GridView = 'contacts' | 'files' | 'notes' | 'recipes' | 'facts'
export const GRID_VIEWS: GridView[] = ['contacts', 'files', 'notes', 'recipes', 'facts']
export const isGridView = (v: string): v is GridView => (GRID_VIEWS as string[]).includes(v)

/** What is no file; those are told apart by their kind (`DocKind`). */
export type ShownPart = Exclude<Part, 'file'>
export const SHOWN_PARTS = PARTS.filter((p): p is ShownPart => p !== 'file')

export type GridLook = {
  /** what is shown, and which kinds of files */
  parts: ShownPart[]
  kinds: DocKind[]
  /** one line for each, or tiles side by side */
  as: 'list' | 'tiles'
  /** so many tiles stand side by side on a phone; wider screens have more (`columnsIn`) */
  across: 1 | 2 | 3 | 4
  /** under which headings they stand, and in which order (gridOrder.ts) */
  by: GridGroup
  sort: GridSort
  /** they lie on stacks, and what those are made by */
  stacks: boolean
  piles: PilesBy
  /** the headings that are folded: a `Part`, or with what it is grouped by before it (`date:2026-12`, `label:…`) */
  folded: string[]
}

const USUAL: GridLook = { parts: [], kinds: [], as: 'tiles', across: 3, by: 'none', sort: DEFAULT_SORT, stacks: true, piles: 'date', folded: [] }
/** How each of them is at first. */
export const GRID_DEFAULTS: Record<GridView, GridLook> = {
  contacts: { ...USUAL, parts: ['person', 'org'], as: 'list' },
  // a recipe is a file too
  files: { ...USUAL, parts: ['recipe'], kinds: [...DOC_KINDS] },
  notes: { ...USUAL, parts: ['note'], as: 'list', stacks: false },
  recipes: { ...USUAL, parts: ['recipe'], stacks: false, across: 2, sort: { by: 'name', desc: false } },
  facts: { ...USUAL, parts: ['fact'], as: 'list', stacks: false },
}
/** What was changed in some of them. */
export type GridLooks = Partial<Record<GridView, Partial<GridLook>>>
export const lookOf = (view: GridView, changed?: Partial<GridLook>): GridLook => ({ ...GRID_DEFAULTS[view], ...changed })

const apart = <T>(a: T[], b: T[]) => a.filter((x) => !b.includes(x)).length + b.filter((x) => !a.includes(x)).length
/** So much more or less is shown than at first. */
export const partsChanged = (view: GridView, { parts }: GridLook) => apart(parts, GRID_DEFAULTS[view].parts)
export const kindsChanged = (view: GridView, { kinds }: GridLook) => apart(kinds, GRID_DEFAULTS[view].kinds)
export const sameSort = (a: GridSort, b: GridSort) => a.by === b.by && a.desc === b.desc

/** How a device kept this up to 2.31: one setting for the address book with all files in it, and one for the recipes. */
export type OldGrid = Partial<{ gridAs: GridLook['as']; gridAcross: GridLook['across']; gridBy: GridGroup; gridSort: GridSort; docStacks: boolean; docsBy: PilesBy; docsHidden: DocKind[]; partsHidden: string[]; partsFolded: string[]; recipeAcross: GridLook['across']; recipeSort: { by: 'name' | 'added' | 'relevant'; desc: boolean } }>
const OLD_KEYS: (keyof OldGrid)[] = ['gridAs', 'gridAcross', 'gridBy', 'gridSort', 'docStacks', 'docsBy', 'docsHidden', 'partsHidden', 'partsFolded', 'recipeAcross', 'recipeSort']
/**
 * Takes that out of `old` and says what of it somebody had chosen: everything was kept, also what was as at first.
 * Which parts the address book left out is not taken over: it began with all of them, now with people and organisations.
 */
export function takeOld(old: OldGrid): GridLooks {
  const { gridAs, gridAcross, gridBy, gridSort, docStacks, docsBy, docsHidden, recipeAcross, recipeSort } = old
  for (const key of OLD_KEYS) delete old[key]
  const stacks: Partial<GridLook> = { ...(docStacks === false ? { stacks: false } : {}), ...(docsBy && docsBy !== 'date' ? { piles: docsBy } : {}) }
  const sort: GridSort | undefined = recipeSort && { by: recipeSort.by === 'added' ? 'created' : recipeSort.by, desc: recipeSort.desc }
  const looks = {
    contacts: { ...stacks, ...(gridAs === 'tiles' ? { as: gridAs } : {}), ...(gridAcross && gridAcross !== 3 ? { across: gridAcross } : {}), ...(gridBy && gridBy !== 'none' ? { by: gridBy } : {}), ...(gridSort && !sameSort(gridSort, DEFAULT_SORT) ? { sort: gridSort } : {}) },
    files: { ...stacks, ...(docsHidden?.length ? { kinds: DOC_KINDS.filter((k) => !docsHidden.includes(k)) } : {}) },
    recipes: { ...(recipeAcross && recipeAcross !== 2 ? { across: recipeAcross } : {}), ...(sort && !sameSort(sort, GRID_DEFAULTS.recipes.sort) ? { sort } : {}) },
  }
  return Object.fromEntries(Object.entries(looks).filter(([, look]) => Object.keys(look).length))
}
