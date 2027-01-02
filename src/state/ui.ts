import { useLayoutEffect, useMemo, type RefObject } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { MainView, Selection, View } from '@/context'
import type { FactSort } from '@/model/factOrder'
import { EMPTY_FILTER, filterActive, withoutFiles, type Filter, type Token } from '@/model/filter'
import { DEFAULT_ORG_CHART_OPTIONS, type OrgChartOptions } from '@/model/orgChart'
import { DEFAULT_HOLIDAYS, type HolidayChoice } from '@/model/holidays'
import { DEFAULT_SORT, type GridGroup } from '@/model/gridOrder'
import { isGridView, lookOf, takeOld, type GridLook, type GridLooks, type GridView, type OldGrid } from '@/model/gridViews'
import type { CommentSpot } from '@/model/media'
import type { PilesBy } from '@/model/piles'
import { isFilePick } from '@/model/picks'
import type { SourceSpot } from '@/model/sources'
import type { ListKind } from '@/model/specialDays'
import { isType, KIND } from '@/model/schema'
import { DEFAULT_TREE_OPTIONS, type TreeOptions } from '@/model/familyTree'
import { chooseView, isDrawing, openPage, openView, swapped, type From, type Pane, type Panes, type Side } from './panes'

/*
 * Where the app is (not what is in it): which view is open and the page in it, the panel next to it, the
 * way there and back, what is chosen, where everything was scrolled to.
 *
 * The big area has two sorts of views. In a drawing (map, graph, trees) what is opened stands in the
 * panel, so both are seen. In all others it is opened big, as a page over the view; the panel only
 * comes for a moment there, to edit something. `open` decides; `go` is a step of the big area, `navigate`
 * one of the panel.
 *
 * There is one way for all of it (`past`, `future`; `goBack`, `goForward`): a step is a picture of everything
 * that is seen side by side, so what was big and what was small is in it too. What changes nothing that is
 * seen (`stepKey`) is no step: to edit what is open, or what is known about a photo.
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
/** Phone: how far the sheet is pulled up: its title, a little less than half of the screen, or all of it. Below the title it is closed. */
export type SheetSnap = 'peek' | 'half' | 'full'
/** how much of the screen „half“ is */
export const SHEET_HALF = 0.44

/** One step of the big area, with everything needed to be there again. */
export type Step = {
  view: MainView
  page: Selection | null
  /** the panel next to it, see `history` */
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
  /** phone: how far the sheet was pulled up */
  snap?: SheetSnap
}
export type PhotoPage = 'all' | 'albums' | 'unnamed' | 'uploads'
export type CalendarMode = 'month' | 'week' | 'day' | 'list' | 'past'
/** How long a time one looks back at. */
export type CalendarSpan = 'year' | 'month' | 'week' | 'day'
/** What the calendar shows. `day`: a date in it ("2026-12-24"), '' for today, whichever day that is; `span`: of the look back. */
export type CalendarPlace = { mode: CalendarMode; day: string; span: CalendarSpan }

/** Views where something is drawn: what is opened there stands next to it. */
export { isDrawing }
/** Views that stay as they are while something is open: it stands in the panel next to them. The drawings, the lists of what there is, the tasks and the money. */
export const opensBeside = (v: MainView) => isDrawing(v) || isGridView(v) || v === 'tasks' || v === 'money'
/** What can be a page of its own; everything else is only edited in the panel. */
export const isPage = (s: Selection) => (s.kind === 'things' ? s.ids.length === 1 : ['event', 'place', 'topic', 'task', 'orgCategory', 'adr', 'lang', 'help'].includes(s.kind))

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
  /** the steps before this one, oldest first, and those one came back from, nearest first */
  past: Step[]
  future: Step[]
  narrowed: boolean
  view: View
  filter: Filter
  /** desktop: the list next to the view has a search and filter of its own */
  /** what the panel shows is the last entry. Empty: closed. Before it only what is still there under it (`under`), no way back */
  history: Selection[]
  sheetSnap: SheetSnap
  picked: string[]
  mapCamera: MapCam | null
  graphCamera: GraphCam | null
  statsScroll: number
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
  /** what those stacks are made by */
  photosBy: PilesBy
  /** address book, files, notes and recipes: what is not as at first in each of them (model/gridViews.ts) */
  grids: GridLooks
  /** stacks (by id, piles.ts) in which all photos lie side by side, the last ones that were asked for */
  pilesFlat: string[]
  /** photos: all of them, the albums, or the spots without a name */
  photoPage: PhotoPage
  /** albums: by name, or what one has most to do with first */
  albumSort: 'name' | 'relevant'
  /** a person's connections, and the relevant people below them */
  connectionSort: PeopleSort
  relevantSort: PeopleSort
  photoScroll: number
  /** tasks: one list by when they are due, or a column for each label; with those that are done */
  taskLayout: 'list' | 'board'
  tasksDone: boolean
  /** only those one is responsible for oneself */
  tasksMine: boolean
  taskScroll: number
  /** the money view: what was spent or what things cost; of which year, '' for all */
  moneyPart: 'spent' | 'prices'
  moneyYear: string | null
  moneyScroll: number
  /** the notifications stand under what they are about, not by date */
  inboxGrouped: boolean
  docScroll: number
  fileScroll: number
  recipeScroll: number
  noteScroll: number
  factScroll: number
  /** the photo that is open (over whatever view it was opened from) */
  openPhoto: string
  /** what is known about it stands next to it */
  photoInfo: boolean
  /** of a photo of a letter or receipt only the sheet of paper is shown */
  paperView: boolean
  /** the same on every page and in the list of all */
  factOrder: FactSort
  /** facts: those that are connected, or where somebody has to say with whom */
  factShow: FactShow
  /** what was searched for last, newest first */
  recent: Recent[]
}
export type FactShow = 'all' | 'linked' | 'open'
/** `desc`: the most relevant first, or Z before A */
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
  /** opens `s` where it belongs: big, or in the panel next to a drawing or a photo (an event always there); `where` asks for one of them */
  open: (s: Selection, where?: 'page' | 'panel') => void
  /** desktop: the small one becomes the big one, and the big one the small one */
  swap: () => void
  /** desktop: only the big one stays */
  closeSmall: () => void
  /** forgets all steps to something that is gone */
  prune: (ok: (s: Selection) => boolean) => void
  /** something is of another type now: wherever it is open, or was on the way, stands its page of that type */
  retype: (id: string, kind: string) => void
  /** opens `s` in the panel (a step forward); `none` closes it: back to where it was not open yet */
  navigate: (s: Selection) => void
  /** shows `s` in place of what is open, without a new step */
  replace: (s: Selection) => void
}

/** Identity of an entry: the same thing twice in a row is one step. */
export function selectionKey(s: Selection): string {
  switch (s.kind) {
    case 'none':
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

const MAX_HISTORY = 100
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

export const DEFAULT_MAP_SHOW: MapShow = { people: true, orgs: true, categories: [], photos: true, places: true, sheets: true, satellite: false }

const defaults: Persisted = {
  mainView: 'contacts',
  page: null,
  mini: null,
  side: 'right',
  past: [],
  future: [],
  narrowed: false,
  view: 'all',
  filter: EMPTY_FILTER,
  history: [],
  sheetSnap: 'full',
  picked: [],
  mapCamera: null,
  graphCamera: null,
  statsScroll: 0,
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
  grids: {},
  pilesFlat: [],
  photoPage: 'albums',
  albumSort: 'name',
  connectionSort: { by: 'relevant', desc: true },
  relevantSort: { by: 'relevant', desc: true },
  photoScroll: 0,
  inboxGrouped: false,
  taskLayout: 'list',
  tasksDone: false,
  tasksMine: false,
  taskScroll: 0,
  moneyPart: 'spent',
  moneyYear: null,
  moneyScroll: 0,
  docScroll: 0,
  fileScroll: 0,
  recipeScroll: 0,
  noteScroll: 0,
  factScroll: 0,
  openPhoto: '',
  photoInfo: true,
  paperView: true,
  factOrder: { by: 'relevant', desc: true },
  factShow: 'all',
  recent: [],
}

export const stepOf = (u: Persisted & Pick<Session, 'photoList'>): Step => ({ trash: u.view === 'trash', photo: u.openPhoto, photoList: u.openPhoto ? u.photoList : null, view: u.mainView, page: u.page, panel: u.openPhoto ? u.history : u.history.filter((s) => s.kind !== 'photo'), mini: u.mini, side: u.side, photoPage: u.photoPage, photoScroll: u.photoScroll, calendar: u.calendar, filter: u.filter, narrowed: u.narrowed, snap: u.sheetSnap })
/** The panel of a step; next to a photo what is known about it, if that is wanted (phone: below it, only when asked for). */
const panelOf = (s: Step, info: boolean): Selection[] =>
  s.photo && info && !s.panel.some((x) => x.kind === 'photo') && matchMedia('(min-width: 1024px)').matches ? [...s.panel, { kind: 'photo', id: s.photo }] : s.panel
/** Being at a step again, with the photo that lay over it or without one. */
const at = (s: Step, pageDir: 1 | -1, withFilter: boolean, info: boolean) => ({
  mainView: s.view,
  page: s.page,
  history: panelOf(s, info),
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
 * The albums are where the photos begin: back never leaves the photos without them, whatever was searched for and
 * wherever one came from. Only photos that were opened from somewhere else (all of a person, a period) lead back there.
 * Null: `past` leads on.
 */
export function albumsBefore(s: Step, past: Step[]): Step | null {
  if (s.view !== 'photos' || s.page || s.photo || beside(s) || photoPageOf(s) === 'albums') return null
  const before = past[past.length - 1], searched = s.photoPage === 'albums'
  if (before && (searched ? before.view === 'photos' && photoPageOf(before) === 'albums' : before.view === 'photos' || s.narrowed)) return null
  // narrowed: the search is given up here, so one step further back it is there again as it was
  return { ...s, photoPage: 'albums', photoScroll: 0, filter: { ...EMPTY_FILTER, showOrgs: s.filter.showOrgs }, trash: false, narrowed: true }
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
  return { view: 'view' in big ? big.view : (mini ?? u.mainView), page: 'page' in big ? big.page : null, panel: small && 'page' in small ? [...u.history.filter((s, i, all) => s.kind === 'life' && !samePage(s, small.page) && i === all.findLastIndex((x) => x.kind === 'life')), small.page] : [], mini, side: small ? side : 'right' }
}
const samePage = (a: Selection | null, b: Selection | null) => (a && selectionKey(a)) === (b && selectionKey(b))
/** What the panel of a step shows, if that says more than what is big: not while it edits just that, or says what is known about the photo. */
export function beside(s: Pick<Step, 'panel' | 'page' | 'photo'>): Selection | null {
  const top = s.panel[s.panel.length - 1]
  return !top || top.kind === 'none' || top.kind === 'photo' || (!s.photo && samePage(top, s.page)) ? null : top
}
/** The view that stands small next to what is big, if nothing else is open there. */
export const miniOf = (s: Pick<Step, 'view' | 'page' | 'mini'>): MainView | null => (s.mini && (s.page || s.mini !== s.view) ? s.mini : null)
/** What is big at a step, and with what stands next to it all that is seen. */
const bigKey = (s: Step) => JSON.stringify([s.view, s.page && selectionKey(s.page), s.photo ?? '', s.photoPage, s.calendar ? [s.calendar.mode, s.calendar.day, s.calendar.span] : null])
export const stepKey = (s: Step) => bigKey(s) + ((b) => (b ? selectionKey(b) : (miniOf(s) ?? '')))(beside(s))
/** Nobody would notice going from one to the other. */
const sameStep = (a: Step, b: Step) => stepKey(a) === stepKey(b) && (!(a.narrowed || b.narrowed) || narrowness(a) === narrowness(b))
/** `past` without steps back that would change nothing. */
const tidy = (past: Step[], here: Step) => past.filter((s, i) => !sameStep(s, past[i + 1] ?? here))
/** How far up the sheet is for `s`: a closed one opens fully, but only half up over a needle on the map; a pulled-down one comes half up. */
const snapFor = (u: Persisted & Pick<Session, 'editThing'>, s: Selection): SheetSnap => (!u.history.length ? (u.mainView === 'map' && !u.editThing && NEEDLED.includes(s.kind) ? 'half' : 'full') : u.sheetSnap === 'peek' ? 'half' : u.sheetSnap)
/** One step on or back. Only a photo or the panel comes or goes: what lies under it stays exactly as it is. */
const move = (u: Persisted & Session, s: Step, dir: 1 | -1, withFilter: boolean) => {
  const to = at(s, dir, withFilter, u.photoInfo), here = stepOf(u)
  const over = u.openPhoto || s.photo || stepKey(here) !== stepKey(s)
  if (!over || bigKey({ ...here, photo: '' }) !== bigKey({ ...s, photo: '' })) return to
  const top = beside(s)
  return { ...to, editThing: top ? u.editThing : '', photoScroll: u.photoScroll, sheetSnap: u.openPhoto && !s.photo && s.snap ? s.snap : top ? snapFor(u, top) : u.sheetSnap, dir }
}
/** Desktop: on to another arrangement of the two, unless that is what is seen already. */
const onTo = (u: Persisted & Session, to: Step, filtered = false) => {
  const here = stepOf(u), same = stepKey(to) === stepKey(here) && !filtered, next = { ...to, narrowed: filtered || (same && u.narrowed) }
  return { ...at(next, 1, true, u.photoInfo), ...(same ? {} : { past: [...u.past, here].slice(-MAX_HISTORY), future: [] }) }
}
/** What stays in the panel under something new: the list of a life (its places stay on the map), what is known about a photo, and where one was. */
const under = (panel: Selection[]) => panel.filter((s, i) => i === panel.length - 1 || (['life', 'photo'].includes(s.kind) && !panel.slice(i + 1).some((x) => x.kind === s.kind)))
/** Something else is in the panel: a step, unless it is the same that is seen, or what was seen just before (that is a step back, as in iOS). Closed, it goes back to before it was open. */
const turn = (u: Persisted & Session, panel: Selection[]) => {
  const here = stepOf(u), next = { ...here, panel, narrowed: false }, key = stepKey(next)
  if (key === stepKey(here)) return { history: panel }
  let i = u.past.length - 1
  if (!beside(next)) while (i >= 0 && bigKey(u.past[i]) === bigKey(here) && stepKey(u.past[i]) !== key) i--
  const to = u.past[i]
  if (to && stepKey(to) === key) return { history: panelOf(to, u.photoInfo), narrowed: to.narrowed || u.narrowed || u.past.slice(i + 1).some((s) => s.narrowed), past: u.past.slice(0, i), future: [...u.past.slice(i + 1), here, ...u.future], dir: -1 as const }
  return { history: panel, narrowed: false, past: [...u.past, here].slice(-MAX_HISTORY), future: [], dir: (beside(next) ? 1 : -1) as 1 | -1 }
}

/** Where `goBack` or `goForward` leads by one step. Null: nowhere. */
export function nextStep(u: Persisted & Pick<Session, 'photoList'>, dir: 1 | -1): Step | null {
  if (dir > 0) return u.future[0] ?? null
  const here = stepOf(u), panel = here.panel.filter((s) => s.kind !== 'photo')
  return albumsBefore(here, u.past) ?? u.past.at(-1) ?? (here.photo ? { ...here, photo: '', photoList: null, panel } : here.page ? { ...here, page: null, panel: [] } : null)
}
/** Phone: what the sheet shows that a photo or file was opened from: it stays there, under that, and is there again when that closes. */
export function sheetUnder(u: Pick<Persisted, 'openPhoto' | 'past' | 'mainView' | 'page'>): { sheet: Selection; snap: SheetSnap } | null {
  const s = u.openPhoto ? u.past.findLast((x) => !x.photo) : undefined, sheet = s?.panel.findLast((x) => x.kind !== 'photo' && x.kind !== 'none')
  return s && sheet && s.view === u.mainView && samePage(s.page, u.page) ? { sheet, snap: s.snap ?? 'full' } : null
}
/** What a step changes; going there and back (edgeSwipe.ts) leaves everything else as it is. */
export const STEP_KEYS = ['mainView', 'page', 'history', 'mini', 'side', 'photoPage', 'photoScroll', 'calendar', 'filter', 'view', 'narrowed', 'openPhoto', 'photoList', 'editThing', 'sheetSnap', 'pageDir', 'dir', 'past', 'future'] as const
/**
 * Phone, what moves on a step: the sheet comes, goes, or shows something else; or one thing, a page or a photo, lies
 * `over` a view that stays as it is (a photo also over the sheet); or `all` is another one.
 */
export type Moves = 'sheet-up' | 'sheet-down' | 'sheet' | 'over' | 'all'
export function movesOn(here: Step, to: Step, dir: 1 | -1): Moves {
  if (narrowness(here) !== narrowness(to)) return 'all'
  const a = beside(here), b = beside(to)
  if (bigKey(here) === bigKey(to)) return a && b ? 'sheet' : b ? 'sheet-up' : a ? 'sheet-down' : 'all'
  const [more, less] = dir < 0 ? [here, to] : [to, here]
  const without = more.photo ? { ...more, photo: '' } : { ...more, page: null }
  return !less.photo && (!!more.photo || !beside(less)) && bigKey(without) === bigKey({ ...less, photo: '' }) ? 'over' : 'all'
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
          const p = panesOf(u), asked = from && p[from], seen = [p.big, p.small].some((x) => x && 'view' in x && x.view === view)
          // the views share one search: next to another view it would be narrowed down by what was only meant for this one
          const now = asked && !u.openPhoto && (seen || !to.filter || 'page' in asked) ? openView(p, view, from, rules) : chooseView(p, view, opensBeside(view))
          const next: Step = { ...stepOf(u), photo: undefined, photoList: null, ...arranged(now, u), photoPage: to.photoPage ?? u.photoPage, photoScroll: to.photoPage ? 0 : u.photoScroll, calendar: to.calendar ?? u.calendar, filter: to.filter ?? u.filter, narrowed: !!to.filter }
          return set(onTo(u, next, !!to.filter))
        }
        const panel = u.history.filter((s) => s.kind !== 'photo'), top = panel[panel.length - 1]
        const next: Step = { view, page: to.page ?? null, panel: to.panel ?? [], photoPage: to.photoPage ?? u.photoPage, photoScroll: to.photoPage ? 0 : u.photoScroll, calendar: to.calendar ?? u.calendar, filter: to.filter ?? u.filter, trash: u.view === 'trash', narrowed: !!to.filter }
        if (to.page === undefined && !to.panel) {
          const one = [top, u.page].find((s) => s && isPage(s))
          if (opensBeside(view)) next.panel = panel.length ? panel : one ? [one] : []
        }
        const same = stepKey(next) === stepKey(stepOf(u)) && !to.filter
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
        if (!to) return u.openPhoto ? set({ openPhoto: '', photoList: null, history: u.history.filter((s) => s.kind !== 'photo'), dir: -1 }) : u.page ? set({ page: null, history: [], pageDir: -1 }) : undefined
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
        // phone: what was open before does not lie over this one but under it (`sheetUnder`), so whoever is mentioned in it can open there
        else set({ past: [...u.past, stepOf(u)].slice(-MAX_HISTORY), future: [], narrowed: false, openPhoto: id, photoList: list, searching: false, ...(wide ? {} : { history: [] }) })
        if (u.photoInfo && wide) get().navigate({ kind: 'photo', id })
      },
      leave: () => {
        const u = get(), i = u.past.findLastIndex((s) => !samePage(s.page, u.page)), to = u.past[i]
        if (!to) return set({ page: null, history: [], past: [], pageDir: -1 })
        set({ ...at(to, -1, u.narrowed, u.photoInfo), past: u.past.slice(0, i) })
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
          return set(onTo(u, { ...stepOf(u), ...arranged(openPage(panesOf(u), s, from, rules, where === 'page'), u) }))
        }
        // what is big already is seen once nothing lies over it
        if (u.page && samePage(u.page, s) && where !== 'panel' && !u.openPhoto) return (u.navigate({ kind: 'none' }), set({ page: s }))
        // a page that is big over the address book, the files … goes on in itself
        const grid = isGridView(u.mainView), beside = opensBeside(u.mainView) && !(grid && u.page)
        // an event lies over everything, and what is opened while something lies there does so too
        const over = beside || s.kind === 'event' || !!cardOf(u) || !!u.openPhoto
        if (!isPage(s) || (where ? where === 'panel' : over)) return u.navigate(s)
        u.go({ view: beside ? (s.kind === 'event' ? 'events' : grid ? u.mainView : 'contacts') : u.mainView, page: s })
      },
      swap: () => {
        const u = get(), p = panesOf(u)
        if (p.small) set(onTo(u, { ...stepOf(u), ...arranged(swapped(p), u) }))
      },
      closeSmall: () => {
        const u = get()
        set(onTo(u, { ...stepOf(u), panel: [], mini: null, side: 'right' }))
      },
      prune: (ok) => {
        const u = get()
        const steps = (list: Step[]) => list.filter((s) => !s.page || ok(s.page)).map((s) => (s.panel.every(ok) ? s : { ...s, panel: s.panel.filter(ok) }))
        const now = { history: u.history.filter(ok), page: u.page && ok(u.page) ? u.page : null }, here = stepOf({ ...u, ...now })
        // those ahead stand the other way round: nearest first
        set({ ...now, past: tidy(steps(u.past), here), future: tidy(steps(u.future).reverse(), here).reverse() })
      },
      retype: (id, kind) => {
        const u = get(), now = <S extends Selection | null>(s: S) => (s && shownIn(s) === id ? (selectionOf(kind, id) as S) : s)
        const steps = (list: Step[]) => list.map((s) => ({ ...s, page: now(s.page), panel: s.panel.map(now) }))
        set({ page: now(u.page), history: u.history.map(now), past: steps(u.past), future: steps(u.future) })
      },
      navigate: (s) => {
        const u = get(), cur = u.history[u.history.length - 1]
        if (s.kind === 'none') {
          // what was opened from a photo closes: what is known about that is there again
          const photo = u.openPhoto && cur?.kind !== 'photo' ? u.history.findLastIndex((x) => x.kind === 'photo') : -1
          return set({ dir: -1, ...turn(u, u.history.slice(0, photo + 1)), editThing: '' })
        }
        if (cur && selectionKey(cur) === selectionKey(s)) return set({ history: [...u.history.slice(0, -1), s] })
        // with nothing small there yet it comes in at the right
        set({ dir: 1, ...turn(u, [...under(u.history), s]), sheetSnap: snapFor(u, s), ...(panesOf(u).small ? {} : { side: 'right' as const }) })
      },
      replace: (s) => {
        const u = get(), history = s.kind === 'none' ? [] : [...u.history.slice(0, -1), s]
        set({ history, past: tidy(u.past, stepOf({ ...u, history })), ...(s.kind === 'none' ? { dir: -1 } : {}) })
      },
    }),
    {
      name: 'ui',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ mainView, page, mini, side, past, future, narrowed, view, filter, history, sheetSnap, picked, mapCamera, graphCamera, statsScroll, treeAnchor, treeOptions, treeCamera, orgAnchor, orgOptions, orgCamera, eventsHidden, holidays, calendar, mapShow, openSheets, photoSquares, photoStacks, photosBy, grids, pilesFlat, photoPage, albumSort, connectionSort, relevantSort, photoScroll, taskLayout, tasksDone, tasksMine, taskScroll, moneyPart, moneyYear, moneyScroll, inboxGrouped, docScroll, fileScroll, recipeScroll, noteScroll, factScroll, openPhoto, photoInfo, paperView, factOrder, factShow, recent }) => ({
        factOrder,
        factShow,
        mainView,
        page,
        mini,
        side,
        past: past.map(lean),
        future: future.map(lean),
        narrowed,
        view,
        filter: withoutFiles(filter),
        history,
        sheetSnap,
        // which photos there are is only known when they are asked for
        picked: picked.filter((p) => !isFilePick(p)),
        mapCamera,
        graphCamera,
        statsScroll,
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
        grids,
        pilesFlat,
        photoPage,
        albumSort,
        connectionSort,
        relevantSort,
        photoScroll,
        inboxGrouped,
        taskLayout,
        tasksDone,
        tasksMine,
        taskScroll,
        moneyPart,
        moneyYear,
        moneyScroll,
        docScroll,
        fileScroll,
        recipeScroll,
        noteScroll,
        factScroll,
        openPhoto,
        photoInfo,
        paperView,
        recent,
      }),
      // switches that came later are on, also for whoever saved the others before
      merge: (saved, now) => {
        const s = { ...(saved as Partial<Persisted> | undefined) }
        // the timeline is gone: whoever had it open sees the events instead
        if ((s.mainView as string) === 'timeline') s.mainView = 'events'
        // the grid was a view of its own, next to a list of contacts: now it is the address book
        const merged = <T extends string>(view: T) => ((view as string) === 'documents' ? 'contacts' : view)
        if (s.mainView) s.mainView = merged(s.mainView)
        for (const way of ['past', 'future'] as const) if (s[way]) s[way] = s[way].map((x) => ({ ...x, view: merged(x.view) }))
        // the list of all places is gone: the address book can be grouped by place
        const gone = (x?: Selection | null) => (x?.kind as string) === 'places', without = (x: Step): Step => ({ ...x, page: gone(x.page) ? null : x.page, panel: x.panel.filter((y) => !gone(y)) })
        if (gone(s.page)) s.page = null
        if (s.history) s.history = s.history.filter((x) => !gone(x))
        for (const way of ['past', 'future'] as const) if (s[way]) s[way] = s[way].map(without).filter((x, i, all) => !i || !sameStep(x, all[i - 1]))
        // from before there were pages: what was open is one now, and the phone's list is a view
        const old = s as { listOpen?: boolean }
        if (old.listOpen !== undefined) {
          if (old.listOpen && !matchMedia('(min-width: 1024px)').matches) s.mainView = 'contacts'
          const last = s.history?.[s.history.length - 1]
          if (!isDrawing(s.mainView ?? now.mainView) && !s.openPhoto) Object.assign(s, { history: [], page: last && isPage(last) ? last : null })
          delete old.listOpen
        }
        // the grid was grouped by kind at first, and that was kept although nobody had chosen it
        const grid = s as OldGrid & { gridGroup?: GridGroup }
        if (grid.gridGroup && grid.gridGroup !== 'kind') grid.gridBy = grid.gridGroup
        delete grid.gridGroup
        // it was sorted by "auto" before there was relevance
        if ((grid.gridSort?.by as string) === 'auto') grid.gridSort = DEFAULT_SORT
        // the address book, the files, the notes and the recipes have settings of their own
        const chosen = takeOld(grid)
        s.grids ??= chosen
        // from before an open photo was a step: the way back leads to what lies under it
        if (s.openPhoto && !s.past?.some((x) => x.photo !== undefined)) {
          s.past = [...(s.past ?? []), stepOf({ ...now, ...s, openPhoto: '' })]
        }
        // the panel had a way of its own before: it becomes part of the one there is
        const own = s as { ahead?: Selection[] }
        if (own.ahead) {
          const way = s.history ?? [], here = { ...now, ...s, photoList: null }
          s.past = tidy([...(s.past ?? []), ...way.map((_, i) => stepOf({ ...here, history: way.slice(0, i) }))], stepOf(here))
          s.history = way.slice(-1)
        }
        delete own.ahead
        return { ...now, ...s, mapShow: { ...now.mapShow, ...s.mapShow }, filter: { ...now.filter, ...s.filter } }
      },
    },
  ),
)

const NONE: Selection = { kind: 'none' }
export const currentSelection = (history: Selection[]): Selection => history[history.length - 1] ?? NONE
/** The CV or list of places that the panel shows, also when something in it was opened from there. */
export const openLife = (history: Selection[]) => history.findLast((s) => s.kind === 'life')
/** What the sheet shows now (stable object while it does not change). */
export const useSelection = () => useUi((s) => currentSelection(s.history))

/** What an address book, the files … show and how: as at first, with what was changed in it. */
export function useLook(view: GridView): GridLook {
  const changed = useUi((u) => u.grids[view])
  return useMemo(() => lookOf(view, changed), [view, changed])
}
export const lookNow = (view: GridView) => lookOf(view, useUi.getState().grids[view])
/** Where each of them keeps how far it was scrolled. */
export const GRID_SCROLL = { contacts: 'docScroll', files: 'fileScroll', notes: 'noteScroll', recipes: 'recipeScroll', facts: 'factScroll' } as const satisfies Record<GridView, keyof Persisted>
/** `top`: what was at the top is somewhere else now, so it starts there again. */
export function setLook(view: GridView, look: Partial<GridLook>, top = true) {
  const { grids, set } = useUi.getState()
  set({ grids: { ...grids, [view]: { ...grids[view], ...look } }, ...(top ? { [GRID_SCROLL[view]]: 0 } : {}) })
}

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
export function useKeptScroll(ref: RefObject<HTMLElement | null>, key: 'statsScroll' | 'taskScroll' | 'moneyScroll' | (typeof GRID_SCROLL)[GridView], stack = '') {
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
