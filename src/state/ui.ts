import { useLayoutEffect, type RefObject } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { MainView, Selection, View } from '@/context'
import type { FactSort } from '@/model/factOrder'
import { EMPTY_FILTER, filterActive, withoutFiles, type Filter, type Token } from '@/model/filter'
import { DEFAULT_ORG_CHART_OPTIONS, type OrgChartOptions } from '@/model/orgChart'
import { DEFAULT_HOLIDAYS, type HolidayChoice } from '@/model/holidays'
import { DEFAULT_SORT, type GridGroup, type GridSort } from '@/model/gridOrder'
import type { DocKind } from '@/model/media'
import type { CommentSpot } from '@/model/media'
import type { PilesBy } from '@/model/piles'
import { isFilePick } from '@/model/picks'
import type { SourceSpot } from '@/model/sources'
import type { ListKind } from '@/model/specialDays'
import { isType, KIND } from '@/model/schema'
import { DEFAULT_TREE_OPTIONS, type TreeOptions } from '@/model/familyTree'
import { chooseView, openPage, openView, swapped, type From, type Pane, type Panes, type Side } from './panes'

/*
 * Where the app is (not what is in it): which view is open and the page in it, the way there and
 * back, the panel next to it with a way of its own, what is chosen, where everything was scrolled to.
 *
 * The big area has two sorts of views. In a drawing (map, graph, trees) what is opened stands in the
 * panel, so both are seen. In all others it is opened big, as a page over the view; the panel only
 * comes for a moment there, to edit something. `open` decides, `go`/`goBack`/`goForward` are the
 * steps of the big area, `navigate`/`back`/`forward` those of the panel.
 *
 * One photo or file, big, is a step of its own too (`show`): it lies over the view it was opened
 * from, whichever that is, and back leads there. Paging to the next one is no step.
 *
 * Kept on this device only (localStorage `ui`), apart from the address book (Yjs) and never
 * synced, so a reload or an update brings back exactly the same screen.
 */

export type MapCam = { center: [number, number]; zoom: number; bearing: number; pitch?: number }
export type GraphCam = { x: number; y: number; k: number }
/** where the family tree was looked at, and in which family */
export type TreeCam = { x: number; y: number; k: number; family: string }
/** where the organisation chart was looked at, and which one */
export type OrgCam = { x: number; y: number; k: number; chart: string }
/** Phone: how far the sheet is pulled up. It never leaves by dragging, only by its X. */
export type SheetSnap = 'peek' | 'half' | 'full'

/** One step of the big area, with everything needed to be there again. */
export type Step = {
  view: MainView
  page: Selection | null
  /** the panel next to it */
  panel: Selection[]
  /** desktop: a view stands on the small card instead of a panel, and on which side that card is (see panes.ts) */
  mini?: MainView | null
  side?: Side
  photoPage: PhotoPage
  photoScroll: number
  calendar: CalendarPlace
  filter: Filter
  /** what was thrown away is shown; goes with the filter (steps from before 1.20 do not say it) */
  trash?: boolean
  /** getting here set the filter (an album is one): only then going back or on changes it, else it stays as it is */
  narrowed: boolean
  /** the photo or file that is open over it, and what to page through (not kept after a reload: it can be long) */
  photo?: string
  photoList?: string[] | null
}
export type PhotoPage = 'all' | 'albums' | 'unnamed'
export type CalendarMode = 'month' | 'week' | 'day' | 'list' | 'past'
/** How long a time one looks back at. */
export type CalendarSpan = 'year' | 'month' | 'week' | 'day'
/** What the calendar shows. `day`: a date in it ("2026-12-24"), '' for today, whichever day that is; `span`: of the look back. */
export type CalendarPlace = { mode: CalendarMode; day: string; span: CalendarSpan }

/** Views where something is drawn: what is opened there stands next to it. */
const DRAWINGS: MainView[] = ['graph', 'map', 'tree', 'orgs']
export const isDrawing = (v: MainView) => DRAWINGS.includes(v)
/** Views that stay as they are while something is open: it stands in the panel next to them. The drawings, the grid of everything, and the tasks. */
export const opensBeside = (v: MainView) => isDrawing(v) || v === 'contacts' || v === 'documents' || v === 'tasks'
/** What can be a page of its own; everything else is only edited in the panel. */
export const isPage = (s: Selection) => (s.kind === 'things' ? s.ids.length === 1 : ['event', 'place', 'places', 'topic', 'task', 'orgCategory', 'adr', 'lang', 'help'].includes(s.kind))

/** What stands on the map as a needle while it is open. */
const NEEDLED: Selection['kind'][] = ['things', 'place', 'adr']

/** Where something opens, by its kind. */
export const selectionOf = (kind: string, id: string): Selection =>
  kind === KIND.topic ? { kind: 'topic', id } : kind === KIND.task ? { kind: 'task', id } : kind === KIND.event ? { kind: 'event', id } : kind === KIND.place ? { kind: 'place', id } : kind === KIND.orgCategory ? { kind: 'orgCategory', id } : { kind: 'things', ids: [id] }

/** The one person, organisation, place, event or thing that is open in it. */
export const shownIn = (s: Selection): string => (s.kind === 'things' ? (s.ids.length === 1 ? s.ids[0] : '') : s.kind === 'topic' || s.kind === 'task' || s.kind === 'event' || s.kind === 'place' ? s.id : '')
/** With the page of what it is now: it can have become another type meanwhile, here or on another device (changeKind.ts). */
export const settled = (s: Selection, kindOf: (id: string) => string): Selection => {
  const id = shownIn(s), kind = id && kindOf(id)
  return isType(kind) && selectionOf(kind, id).kind !== s.kind ? selectionOf(kind, id) : s
}

type Persisted = {
  mainView: MainView
  /** what is open big over the view */
  page: Selection | null
  /** desktop: the view on the small card while there is no panel, and the side that card stands on */
  mini: MainView | null
  side: Side
  /** the steps of the big area before this one, oldest first, and those one came back from, nearest first */
  past: Step[]
  future: Step[]
  narrowed: boolean
  /** desktop: the list of the address book is put away (from before 2.2 there can be other views in it, which have no list any more) */
  lists: Partial<Record<MainView, boolean>>
  view: View
  filter: Filter
  /** desktop: the list next to the view has a search and filter of its own */
  /** the panel's way here, oldest first; the last entry is what it shows. Empty: closed. */
  history: Selection[]
  /** where the panel came back from, nearest first */
  ahead: Selection[]
  sheetSnap: SheetSnap
  picked: string[]
  mapCamera: MapCam | null
  graphCamera: GraphCam | null
  statsScroll: number
  listScroll: number
  /** family tree: someone of the family that is shown (a person id, stays valid as the family grows) */
  treeAnchor: string
  /** family tree: also past couples, also dates */
  treeOptions: TreeOptions
  treeCamera: TreeCam | null
  /** organisation chart: an organisation of the chart that is shown */
  orgAnchor: string
  /** organisation chart: people, former ones */
  orgOptions: OrgChartOptions
  orgCamera: OrgCam | null
  /** list of events: what is switched off */
  eventsHidden: ListKind[]
  holidays: HolidayChoice
  calendar: CalendarPlace
  /** map: what is shown; organisations only of these categories (empty: all) */
  mapShow: MapShow
  /** pictures of maps that are unfolded on the big map (by id): over everything on it, or under its ways and names */
  openSheets: Record<string, SheetLies>
  /** photos: cut to squares instead of whole */
  photoSquares: boolean
  /** photos lie on stacks, and those in others */
  photoStacks: boolean
  /** what those stacks are made by, and the same for all files */
  photosBy: PilesBy
  docsBy: PilesBy
  /** files lie on stacks */
  docStacks: boolean
  /** the grid: so many tiles stand side by side on a phone; wider screens have more (`columnsIn`) */
  gridAcross: 1 | 2 | 3 | 4
  /** one line for each, or tiles side by side (`gridLayout` before: whoever had that starts with the list, too) */
  gridAs: 'list' | 'tiles'
  /** under which headings its tiles stand, and in which order (model/gridOrder.ts) */
  gridBy: GridGroup
  gridSort: GridSort
  /** stacks (by id, piles.ts) in which all photos lie side by side, the last ones that were asked for */
  pilesFlat: string[]
  /** photos: all of them, the albums, or the spots without a name */
  photoPage: PhotoPage
  /** albums: by name, or what one has most to do with first */
  albumSort: 'name' | 'relevant'
  /** all recipes: by name, when they were added, or what one has most to do with first */
  recipeSort: RecipeSort
  /** how large their tiles are, as `gridAcross` */
  recipeAcross: 1 | 2 | 3 | 4
  /** a person's connections, and the relevant people below them */
  connectionSort: PeopleSort
  relevantSort: PeopleSort
  photoScroll: number
  /** documents: kinds that are left out */
  docsHidden: DocKind[]
  /** list and grid of everything: what is left out besides (`Part`, model/everything.ts), and the grid's sections that are folded: a `Part`, or with what they are grouped by before it (`date:2026-12`, `label:…`) */
  partsHidden: string[]
  partsFolded: string[]
  /** tasks: one list by when they are due, or a column for each label; with those that are done */
  taskLayout: 'list' | 'board'
  tasksDone: boolean
  /** only those one is responsible for oneself */
  tasksMine: boolean
  taskScroll: number
  /** the notifications stand under what they are about, not by date */
  inboxGrouped: boolean
  docScroll: number
  recipeScroll: number
  noteScroll: number
  /** the photo that is open (over whatever view it was opened from) */
  openPhoto: string
  /** what is known about it stands next to it */
  photoInfo: boolean
  /** the same on every page and in the list of all */
  factOrder: FactSort
  /** facts: those that are connected, or where somebody has to say with whom */
  factShow: FactShow
  /** what was searched for last, newest first */
  recent: Recent[]
}
export type FactShow = 'all' | 'linked' | 'open'
/** `desc`: the most relevant first, or Z before A */
export type RecipeSort = { by: 'name' | 'added' | 'relevant'; desc: boolean }
export type PeopleSort = { by: 'relevant' | 'name'; desc: boolean }
export type SheetLies = 'over' | 'under'
export type MapShow = { people: boolean; orgs: boolean; categories: string[]; photos: boolean; places: boolean; /** pictures of maps, where they belong */ sheets: boolean; satellite: boolean }
/** Something found with the search and opened, a filter that was set, or what was typed. */
export type Recent = { open: string } | { token: Token } | { text: string }

/** Where in a document or recording, and the words there. */
export type DocSpot = { media: string; words?: string; /** a video goes on from there */ play?: true; /** a recipe or instructions: which step (`data-place`) */ place?: string } & SourceSpot & Partial<Omit<CommentSpot, 'on' | 'prop'>>

/** only until the app is closed */
type Session = {
  /** the photos to page through while one is open; null: those of the photos view */
  photoList: string[] | null
  /** the spot a document opens at */
  docSpot: DocSpot | null
  /** a document that is only to be in the side pane */
  aside: string
  /** a source that waits for its spot: the words marked next */
  docPick: { done: (spot: { words: string; at: SourceSpot }) => void } | null
  /** phone: the search covers the screen */
  searching: boolean
  /** the person or organisation whose page is open for editing */
  editThing: string
}

export type UiState = Persisted & Session & {
  /** the last move in the panel, and in the big area: 1 forward, -1 back (only for the animation) */
  dir: 1 | -1
  pageDir: 1 | -1
  set: (p: Partial<Persisted & Session> & { dir?: 1 | -1 }) => void
  /** a step in the big area: another view (what is open comes along where it fits) or a page in it */
  go: (to: { view?: MainView; page?: Selection | null; panel?: Selection[]; photoPage?: PhotoPage; calendar?: CalendarPlace; filter?: Filter }) => void
  /** back to `past[index]` (default: one step) */
  goBack: (index?: number) => void
  /** on to `future[index]` (default: one step) */
  goForward: (index?: number) => void
  /** a photo or file big over what is open, a step forward; `list` see `photoList` */
  show: (id: string, list: string[] | null) => void
  /** away from a page that is gone, without a way on to it */
  leave: () => void
  /** the map with only these places, and the list of them next to it (phone: below it, pulled down) */
  showLife: (id: string, of: string) => void
  /** opens `s` where it belongs: big, or in the panel next to a drawing or a photo; `where` asks for one of them */
  open: (s: Selection, where?: 'page' | 'panel') => void
  /** desktop: the small one becomes the big one, and the big one the small one */
  swap: () => void
  /** desktop: only the big one stays */
  closeSmall: () => void
  /** forgets all steps to something that is gone */
  prune: (ok: (s: Selection) => boolean) => void
  /** something is of another type now: wherever it is open, or was on the way, stands its page of that type */
  retype: (id: string, kind: string) => void
  /** opens `s` in the panel (a step forward); `none` closes it and forgets the way */
  navigate: (s: Selection) => void
  /** shows `s` in place of what is open, without a new step */
  replace: (s: Selection) => void
  /** back to entry `index` of the history (default: one step) */
  back: (index?: number) => void
  /** on to entry `index` of `ahead` (default: one step) */
  forward: (index?: number) => void
}

/** Identity of an entry: the same thing twice in a row is one step. */
export function selectionKey(s: Selection): string {
  switch (s.kind) {
    case 'none':
    case 'places':
      return s.kind
    case 'things':
      return 'things|' + s.ids.join('|')
    case 'pair':
      return `pair|${s.a}|${s.b}`
    case 'adr':
      return `adr|${s.facet}|${JSON.stringify(s.parts)}`
    case 'event':
    case 'place':
    case 'orgCategory':
    case 'area':
    case 'photo':
    case 'topic':
    case 'task':
    case 'help':
      return `${s.kind}|${s.id}`
    case 'life':
      return `life|${s.id}|${s.of}|${s.area ?? ''}`
    case 'lang':
      return `lang|${s.tag}|${s.custom ?? ''}`
  }
}

const MAX_HISTORY = 50
const FILTER_VERSION = 2

/** The settings from before this store (separate localStorage keys), taken over once. */
function legacy(): Partial<Persisted> {
  const out: Partial<Persisted> = {}
  try {
    const v = localStorage.getItem('mainView')
    if (v === 'map' || v === 'stats' || v === 'graph' || v === 'tree') out.mainView = v
    const f = JSON.parse(localStorage.getItem('filter') ?? 'null')
    if (f) {
      // v2: organisations are hidden in the graph by default
      if ((f.v ?? 1) < FILTER_VERSION) delete f.showOrgs
      delete f.v
      out.filter = { ...EMPTY_FILTER, ...f, query: '' }
    }
    const cam = JSON.parse(localStorage.getItem('mapCamera') ?? 'null')
    if (cam?.center) out.mapCamera = cam
  } catch {
    /* ignore */
  }
  return out
}

/** Desktop: only the address book has the list next to it, until it is put away there. */
export const listShown = (u: Pick<Persisted, 'lists' | 'mainView'>) => u.mainView === 'contacts' && (u.lists.contacts ?? true)

export const DEFAULT_MAP_SHOW: MapShow = { people: true, orgs: true, categories: [], photos: true, places: true, sheets: true, satellite: false }

const defaults: Persisted = {
  mainView: 'contacts',
  page: null,
  mini: null,
  side: 'right',
  past: [],
  future: [],
  narrowed: false,
  lists: {},
  view: 'all',
  filter: EMPTY_FILTER,
  history: [],
  ahead: [],
  sheetSnap: 'full',
  picked: [],
  mapCamera: null,
  graphCamera: null,
  statsScroll: 0,
  listScroll: 0,
  treeAnchor: '',
  treeOptions: DEFAULT_TREE_OPTIONS,
  treeCamera: null,
  orgAnchor: '',
  orgOptions: DEFAULT_ORG_CHART_OPTIONS,
  orgCamera: null,
  eventsHidden: [],
  holidays: DEFAULT_HOLIDAYS,
  calendar: { mode: 'month', day: '', span: 'year' },
  mapShow: DEFAULT_MAP_SHOW,
  openSheets: {},
  photoSquares: false,
  photoStacks: true,
  photosBy: 'date',
  docsBy: 'date',
  docStacks: true,
  gridAcross: 3,
  gridAs: 'list',
  gridBy: 'none',
  gridSort: DEFAULT_SORT,
  pilesFlat: [],
  photoPage: 'albums',
  albumSort: 'name',
  recipeSort: { by: 'name', desc: false },
  recipeAcross: 2,
  connectionSort: { by: 'relevant', desc: true },
  relevantSort: { by: 'relevant', desc: true },
  photoScroll: 0,
  docsHidden: [],
  partsHidden: [],
  partsFolded: [],
  inboxGrouped: false,
  taskLayout: 'list',
  tasksDone: false,
  tasksMine: false,
  taskScroll: 0,
  docScroll: 0,
  recipeScroll: 0,
  noteScroll: 0,
  openPhoto: '',
  photoInfo: true,
  factOrder: { by: 'relevant', desc: true },
  factShow: 'all',
  recent: [],
}

export const stepOf = (u: Persisted & Pick<Session, 'photoList'>): Step => ({ trash: u.view === 'trash', photo: u.openPhoto, photoList: u.openPhoto ? u.photoList : null, view: u.mainView, page: u.page, panel: u.openPhoto ? u.history : u.history.filter((s) => s.kind !== 'photo'), mini: u.mini, side: u.side, photoPage: u.photoPage, photoScroll: u.photoScroll, calendar: u.calendar, filter: u.filter, narrowed: u.narrowed })
/** The panel of a step; next to a photo what is known about it, if that is wanted (phone: below it, only when asked for). */
const panelOf = (s: Step, info: boolean): Selection[] =>
  s.photo && info && !s.panel.some((x) => x.kind === 'photo') && matchMedia('(min-width: 1024px)').matches ? [...s.panel, { kind: 'photo', id: s.photo }] : s.panel
/** Being at a step again, with the photo that lay over it or without one. */
const at = (s: Step, pageDir: 1 | -1, withFilter: boolean, info: boolean) => ({
  mainView: s.view,
  page: s.page,
  history: panelOf(s, info),
  ahead: [],
  mini: s.mini ?? null,
  side: s.side ?? ('right' as const),
  photoPage: s.photoPage,
  photoScroll: s.photoScroll,
  // steps kept from before there was a calendar have none
  ...(s.calendar ? { calendar: s.calendar } : {}),
  ...(withFilter ? { filter: s.filter, view: s.trash ? ('trash' as const) : ('all' as const) } : {}),
  narrowed: s.narrowed,
  openPhoto: s.photo ?? '',
  photoList: s.photoList ?? null,
  editThing: '',
  sheetSnap: 'half' as const,
  pageDir,
})
/** without what would fill the storage of the browser */
const lean = (s: Step): Step => ({ ...s, ...(s.photoList ? { photoList: null } : {}), filter: withoutFiles(s.filter) })
const narrowness = (s: Step) => JSON.stringify([s.filter.tokens, s.filter.categories, s.filter.coreOnly, !!s.trash])
/** What the photos view shows at a step: only all photos can be narrowed down. */
export const photoPageOf = (s: Pick<Step, 'photoPage' | 'filter' | 'trash'>): PhotoPage => (filterActive(s.filter) || s.trash ? 'all' : s.photoPage)
/**
 * The albums are where the photos begin, also without a step from there: when they were narrowed down
 * with the search since one came, or when there is no way back from the photos at all. Null: `past` leads on.
 */
export function albumsBefore(s: Step, past: Step[]): Step | null {
  if (s.view !== 'photos' || s.page || s.photo || photoPageOf(s) === 'albums') return null
  const before = past[past.length - 1]
  if (s.photoPage === 'albums' ? s.narrowed || (before && narrowness(before) === narrowness(s)) : before) return null
  return { ...s, photoPage: 'albums', photoScroll: 0, filter: { ...EMPTY_FILTER, sort: s.filter.sort, showOrgs: s.filter.showOrgs }, trash: false, narrowed: false }
}

// ---------------------------------------------------------------- desktop: big and small (panes.ts)

const wide = () => matchMedia('(min-width: 1024px)').matches
/** In which of the two something was touched last; null: in neither (search, menu of the views). */
let from: From = null
if (typeof window !== 'undefined') {
  const touched = (e: Event) => {
    const el = e.target instanceof Element ? e.target : null, role = el?.closest<HTMLElement>('[data-frame]')?.dataset.role
    // a menu belongs to where it was opened
    if (role) from = role === 'small' ? 'small' : 'big'
    else if (el?.closest('[data-top-layer],[data-top-bar]')) from = null
  }
  window.addEventListener('pointerdown', touched, true)
  window.addEventListener('keydown', touched, true)
}
const rules = { same: (a: Selection, b: Selection) => selectionKey(a) === selectionKey(b), canBeBig: isPage }
/** What of the panel is seen on the card: not what is known about a photo, and not the big page once more, open for editing. */
export const cardOf = (u: Pick<Persisted, 'page' | 'history'>): Selection | null => {
  const top = u.history.findLast((s) => s.kind !== 'photo')
  return top && !(u.page && samePage(u.page, top)) ? top : null
}
export const panesOf = (u: Pick<Persisted, 'mainView' | 'page' | 'history' | 'mini'>): Panes & { side: Side } => {
  const card = cardOf(u), big: Pane = u.page ? { page: u.page } : { view: u.mainView }
  return { big, small: card ? { page: card } : u.mini && (u.page || u.mini !== u.mainView) ? { view: u.mini } : null, side: (u as Persisted).side }
}
/** The same as what a step says. */
const arranged = ({ big, small, side }: Panes, u: Persisted): Pick<Step, 'view' | 'page' | 'panel' | 'mini' | 'side'> => {
  const mini = small && 'view' in small ? small.view : null
  return { view: 'view' in big ? big.view : (mini ?? u.mainView), page: 'page' in big ? big.page : null, panel: small && 'page' in small ? [small.page] : [], mini, side: small ? side : 'right' }
}
const sameCalendar = (a: CalendarPlace, b: CalendarPlace) => a.mode === b.mode && a.day === b.day && a.span === b.span
const samePage = (a: Selection | null, b: Selection | null) => (a && selectionKey(a)) === (b && selectionKey(b))
/** One step on or back. Only a photo comes or goes: what lies under it stays exactly as it is. */
const move = (u: Persisted, s: Step, dir: 1 | -1, withFilter: boolean) => {
  const to = at(s, dir, withFilter, u.photoInfo)
  if (!(u.openPhoto || s.photo) || s.view !== u.mainView || !samePage(s.page, u.page) || s.photoPage !== u.photoPage) return to
  const { editThing: _, ...rest } = to
  return { ...rest, photoScroll: u.photoScroll, sheetSnap: u.sheetSnap, dir }
}

export const useUi = create<UiState>()(
  persist(
    (set, get) => ({
      ...defaults,
      ...legacy(),
      photoList: null,
      docSpot: null,
      aside: '',
      docPick: null,
      searching: false,
      editThing: '',
      dir: 1,
      pageDir: 1,
      set: (p) => set(p),
      go: (to) => {
        const u = get(), view = to.view ?? u.mainView
        if (wide() && to.page === undefined && !to.panel) {
          const p = panesOf(u), now = from && !u.openPhoto ? openView(p, view, from) : chooseView(p, view, opensBeside(view))
          const next: Step = { ...stepOf(u), photo: undefined, photoList: null, ...arranged(now, u), photoPage: to.photoPage ?? u.photoPage, photoScroll: to.photoPage ? 0 : u.photoScroll, calendar: to.calendar ?? u.calendar, filter: to.filter ?? u.filter, narrowed: !!to.filter }
          const same = !u.openPhoto && now === p && next.photoPage === u.photoPage && sameCalendar(next.calendar, u.calendar) && !to.filter
          return same ? undefined : set({ ...at(next, 1, true, u.photoInfo), past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [] })
        }
        const panel = u.history.filter((s) => s.kind !== 'photo'), top = panel[panel.length - 1]
        const next: Step = { view, page: to.page ?? null, panel: to.panel ?? [], photoPage: to.photoPage ?? u.photoPage, photoScroll: to.photoPage ? 0 : u.photoScroll, calendar: to.calendar ?? u.calendar, filter: to.filter ?? u.filter, trash: u.view === 'trash', narrowed: !!to.filter }
        if (to.page === undefined && !to.panel) {
          const one = [top, u.page].find((s) => s && s.kind !== 'places' && isPage(s))
          if (opensBeside(view)) next.panel = panel.length ? panel : one ? [one] : []
          else if (view === 'contacts' && one?.kind === 'things') next.page = one
        }
        const same = !u.openPhoto && view === u.mainView && samePage(next.page, u.page) && next.photoPage === u.photoPage && sameCalendar(next.calendar, u.calendar) && !to.filter
        // staying where one is does not forget what that was narrowed down by
        if (same) next.narrowed = u.narrowed
        set({
          ...at(next, 1, true, u.photoInfo),
          ...(same ? {} : { past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [] }),
          // a drawing was asked for: the sheet does not cover it
          sheetSnap: 'peek',
        })
      },
      goBack: (index) => {
        const u = get(), i = index ?? u.past.length - 1, to = u.past[i], here = stepOf(u)
        const albums = index === undefined ? albumsBefore(here, u.past) : null
        // on again, it is narrowed down as it was
        if (albums) return set({ ...at(albums, -1, true, u.photoInfo), future: [{ ...here, narrowed: true }, ...u.future] })
        if (!to) return u.openPhoto ? set({ openPhoto: '', photoList: null, history: u.history.filter((s) => s.kind !== 'photo'), dir: -1 }) : u.page ? set({ page: null, history: [], ahead: [], pageDir: -1 }) : undefined
        const between = u.past.slice(i + 1)
        const inPhotos = u.mainView === 'photos' && to.view === 'photos'
        set({ ...move(u, to, -1, inPhotos || u.narrowed || between.some((s) => s.narrowed)), past: u.past.slice(0, i), future: [...between, here, ...u.future] })
      },
      goForward: (index = 0) => {
        const u = get(), to = u.future[index]
        if (!to) return
        const between = u.future.slice(0, index)
        set({ ...move(u, to, 1, to.narrowed || between.some((s) => s.narrowed)), past: [...u.past, stepOf(u), ...between], future: u.future.slice(index + 1) })
      },
      show: (id, list) => {
        set({ aside: '' })
        const u = get(), wide = matchMedia('(min-width: 1024px)').matches
        if (u.openPhoto === id) set({ photoList: list, searching: false })
        // phone: what was open before does not lie over this one (its step brings it back), so whoever is mentioned in it can open there
        else set({ past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [], narrowed: false, openPhoto: id, photoList: list, searching: false, ...(wide ? {} : { history: [], ahead: [] }) })
        if (u.photoInfo && wide) get().navigate({ kind: 'photo', id })
      },
      leave: () => {
        const u = get(), to = u.past[u.past.length - 1]
        if (!to) return set({ page: null, history: [], ahead: [], pageDir: -1 })
        set({ ...at(to, -1, u.narrowed, u.photoInfo), past: u.past.slice(0, -1) })
      },
      showLife: (id, of) => {
        const u = get(), s: Selection = { kind: 'life', id, of }
        if (u.mainView !== 'map' || u.page || u.openPhoto) return u.go({ view: 'map', panel: [s] })
        u.navigate(s)
        set({ sheetSnap: 'peek' })
      },
      open: (s, where) => {
        const u = get()
        if (wide() && !u.openPhoto && where !== 'panel' && s.kind !== 'none') {
          const next = { ...stepOf(u), ...arranged(openPage(panesOf(u), s, from, rules, where === 'page'), u), narrowed: false }
          return set({ ...at(next, 1, true, u.photoInfo), past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [] })
        }
        const big = isPage(s) && (where === 'page' || (!where && !opensBeside(u.mainView) && !u.openPhoto))
        if (!big) return u.navigate(s)
        if (u.page && samePage(u.page, s) && !u.openPhoto) return set({ page: s, history: [], ahead: [], editThing: '' })
        u.go({ view: opensBeside(u.mainView) ? (s.kind === 'event' ? 'events' : 'contacts') : u.mainView, page: s })
      },
      swap: () => {
        const u = get(), p = panesOf(u)
        if (p.small) set({ ...at({ ...stepOf(u), ...arranged(swapped(p), u), narrowed: false }, 1, true, u.photoInfo), past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [] })
      },
      closeSmall: () => {
        const u = get()
        set({ ...at({ ...stepOf(u), panel: [], mini: null, side: 'right', narrowed: false }, 1, true, u.photoInfo), past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [] })
      },
      prune: (ok) => {
        const u = get()
        const steps = (list: Step[]) => list.filter((s) => !s.page || ok(s.page)).map((s) => (s.panel.every(ok) ? s : { ...s, panel: s.panel.filter(ok) }))
        set({ past: steps(u.past), future: steps(u.future), history: u.history.filter(ok), ahead: u.ahead.filter(ok), page: u.page && ok(u.page) ? u.page : null })
      },
      retype: (id, kind) => {
        const u = get(), now = <S extends Selection | null>(s: S) => (s && shownIn(s) === id ? (selectionOf(kind, id) as S) : s)
        const steps = (list: Step[]) => list.map((s) => ({ ...s, page: now(s.page), panel: s.panel.map(now) }))
        set({ page: now(u.page), history: u.history.map(now), ahead: u.ahead.map(now), past: steps(u.past), future: steps(u.future) })
      },
      navigate: (s) => {
        const { history, ahead, sheetSnap, mainView, editThing } = get()
        if (s.kind === 'none') return set({ history: [], ahead: [], dir: -1, editThing: '' })
        const key = selectionKey(s)
        const cur = history[history.length - 1]
        if (cur && selectionKey(cur) === key) return set({ history: [...history.slice(0, -1), s] })
        // going to where we just came from is a step back, not a new one (like iOS)
        const prev = history[history.length - 2]
        if (prev && selectionKey(prev) === key) return set({ history: history.slice(0, -1), ahead: [cur, ...ahead], dir: -1 })
        set({
          history: [...history, s].slice(-MAX_HISTORY),
          ahead: [],
          dir: 1,
          // a closed sheet opens fully, but only half up over a needle on the map; a pulled-down one comes half up to show what was tapped
          sheetSnap: !history.length ? (mainView === 'map' && !editThing && NEEDLED.includes(s.kind) ? 'half' : 'full') : sheetSnap === 'peek' ? 'half' : sheetSnap,
        })
      },
      replace: (s) => {
        const { history } = get()
        if (s.kind === 'none') return set({ history: [], ahead: [], dir: -1 })
        set({ history: history.length ? [...history.slice(0, -1), s] : [s] })
      },
      back: (index) => {
        const { history, ahead } = get()
        const i = index ?? history.length - 2
        if (i < 0) return set({ history: [], ahead: [], dir: -1 })
        set({ history: history.slice(0, i + 1), ahead: [...history.slice(i + 1), ...ahead], dir: -1 })
      },
      forward: (index = 0) => {
        const { history, ahead } = get()
        set({ history: [...history, ...ahead.slice(0, index + 1)], ahead: ahead.slice(index + 1), dir: 1 })
      },
    }),
    {
      name: 'ui',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ mainView, page, mini, side, past, future, narrowed, lists, view, filter, history, ahead, sheetSnap, picked, mapCamera, graphCamera, statsScroll, listScroll, treeAnchor, treeOptions, treeCamera, orgAnchor, orgOptions, orgCamera, eventsHidden, holidays, calendar, mapShow, openSheets, photoSquares, photoStacks, photosBy, docsBy, docStacks, gridAcross, gridAs, gridBy, gridSort, pilesFlat, photoPage, albumSort, recipeSort, recipeAcross, connectionSort, relevantSort, photoScroll, docsHidden, partsHidden, partsFolded, taskLayout, tasksDone, tasksMine, taskScroll, inboxGrouped, docScroll, recipeScroll, noteScroll, openPhoto, photoInfo, factOrder, factShow, recent }) => ({
        factOrder,
        factShow,
        mainView,
        page,
        mini,
        side,
        past: past.map(lean),
        future: future.map(lean),
        narrowed,
        lists,
        view,
        filter: withoutFiles(filter),
        history,
        ahead,
        sheetSnap,
        // which photos there are is only known when they are asked for
        picked: picked.filter((p) => !isFilePick(p)),
        mapCamera,
        graphCamera,
        statsScroll,
        listScroll,
        treeAnchor,
        treeOptions,
        treeCamera,
        orgAnchor,
        orgOptions,
        orgCamera,
        eventsHidden,
        holidays,
        calendar,
        mapShow,
        openSheets,
        photoSquares,
        photoStacks,
        photosBy,
        docsBy,
        docStacks,
        gridAcross,
        gridAs,
        gridBy,
        gridSort,
        pilesFlat,
        photoPage,
        albumSort,
        recipeSort,
        recipeAcross,
        connectionSort,
        relevantSort,
        photoScroll,
        docsHidden,
        partsHidden,
        partsFolded,
        inboxGrouped,
        taskLayout,
        tasksDone,
        tasksMine,
        taskScroll,
        docScroll,
        recipeScroll,
        noteScroll,
        openPhoto,
        photoInfo,
        recent,
      }),
      // switches that came later are on, also for whoever saved the others before
      merge: (saved, now) => {
        const s = { ...(saved as Partial<Persisted> | undefined) }
        // the timeline is gone: whoever had it open sees the events instead
        if ((s.mainView as string) === 'timeline') s.mainView = 'events'
        // from before there were pages: what was open is one now, and the phone's list is a view
        const old = s as { listOpen?: boolean }
        if (old.listOpen !== undefined) {
          if (old.listOpen && !matchMedia('(min-width: 1024px)').matches) s.mainView = 'contacts'
          const last = s.history?.[s.history.length - 1]
          if (!isDrawing(s.mainView ?? now.mainView) && !s.openPhoto) Object.assign(s, { history: [], page: last && isPage(last) ? last : null })
          delete old.listOpen
        }
        // the grid was grouped by kind at first, and that was kept although nobody had chosen it
        const grid = s as { gridGroup?: GridGroup }
        if (grid.gridGroup && grid.gridGroup !== 'kind') s.gridBy = grid.gridGroup
        delete grid.gridGroup
        // it was sorted by "auto" before there was relevance
        if ((s.gridSort?.by as string) === 'auto') s.gridSort = DEFAULT_SORT
        // from before an open photo was a step: the way back leads to what lies under it
        if (s.openPhoto && !s.past?.some((x) => x.photo !== undefined)) {
          s.past = [...(s.past ?? []), stepOf({ ...now, ...s, openPhoto: '' })]
        }
        return { ...now, ...s, mapShow: { ...now.mapShow, ...s.mapShow }, filter: { ...now.filter, ...s.filter } }
      },
    },
  ),
)

/** What lies under an open photo (without one: where one is) and the way there, so that nothing changes there while it is open. */
export function below(u: Persisted & Pick<Session, 'photoList'>): { here: Step; past: Step[] } {
  const from = u.openPhoto ? u.past.findLastIndex((s) => !s.photo) : -1
  if (from >= 0) return { here: u.past[from], past: u.past.slice(0, from) }
  return { here: { ...stepOf(u), photo: '' }, past: u.openPhoto ? [] : u.past }
}

const NONE: Selection = { kind: 'none' }
export const currentSelection = (history: Selection[]): Selection => history[history.length - 1] ?? NONE
/** The CV or list of places that the panel shows, also when something in it was opened from there. */
export const openLife = (history: Selection[]) => history.findLast((s) => s.kind === 'life')
/** What the sheet shows now (stable object while it does not change). */
export const useSelection = () => useUi((s) => currentSelection(s.history))

/** For positions that change on every frame (scrolling, panning): written at most every `ms`. */
export function throttledSave<K extends keyof Persisted>(key: K, ms = 250) {
  let t: ReturnType<typeof setTimeout> | null = null
  let last: Persisted[K]
  return (v: Persisted[K]) => {
    last = v
    if (t) return
    t = setTimeout(() => {
      t = null
      useUi.getState().set({ [key]: last } as Partial<Persisted>)
    }, ms)
  }
}

/** How far the stacks among the files were scrolled that are on the way back. */
const inStacks = new Map<string, number>()
export const forgetScroll = (stack: string) => void inStacks.delete(stack)

/**
 * Keeps the scroll position of `ref` under `key`: back where it was when the view comes back
 * (switching views, reload). Content that is still growing is waited for a few frames. `stack`: one that is
 * open in that view has its own, until the app is closed.
 */
export function useKeptScroll(ref: RefObject<HTMLElement | null>, key: 'statsScroll' | 'listScroll' | 'docScroll' | 'recipeScroll' | 'noteScroll' | 'taskScroll', stack = '') {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const want = stack ? (inStacks.get(stack) ?? 0) : useUi.getState()[key]
    let frames = 0
    let raf = 0
    const restore = () => {
      el.scrollTop = want
      if (Math.abs(el.scrollTop - want) > 1 && frames++ < 30) raf = requestAnimationFrame(restore)
    }
    restore()
    const save = throttledSave(key)
    let last = want
    const onScroll = () => {
      last = el.scrollTop
      if (!stack) save(last)
    }
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('scroll', onScroll)
      if (stack) inStacks.set(stack, last)
      else useUi.getState().set({ [key]: el.scrollTop })
    }
  }, [ref, key, stack])
}
