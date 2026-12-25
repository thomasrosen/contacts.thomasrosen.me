import { useLayoutEffect, type RefObject } from 'react'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import type { MainView, Selection, View } from '@/context'
import { EMPTY_FILTER, type Filter, type Token } from '@/model/filter'
import { DEFAULT_ORG_CHART_OPTIONS, type OrgChartOptions } from '@/model/orgChart'
import type { DocKind } from '@/model/media'
import type { SourceSpot } from '@/model/sources'
import type { ListKind } from '@/model/specialDays'
import { DEFAULT_TREE_OPTIONS, type TreeOptions } from '@/model/familyTree'

/*
 * Where the app is (not what is in it): which view is open, the way the sheet took (its history),
 * what is chosen, where map, graph, statistics and list were scrolled to.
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

type Persisted = {
  mainView: MainView
  /** phone: the list covers graph/map; desktop: the list next to them */
  listOpen: boolean
  view: View
  filter: Filter
  /** desktop: the list next to the view has a search and filter of its own */
  listView: View
  listFilter: Filter
  /** the sheet's way here, oldest first; the last entry is what it shows. Empty: closed. */
  history: Selection[]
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
  /** timeline: the stretch of time that was looked at (in minutes), and the kinds that are hidden */
  timelineRange: [number, number] | null
  /** timeline: how high a row is, in px */
  timelineRow: number
  timelineHidden: string[]
  /** list of events: what is switched off */
  eventsHidden: ListKind[]
  /** map: what is shown; organisations only of these categories (empty: all) */
  mapShow: MapShow
  /** photos: cut to squares instead of whole */
  photoSquares: boolean
  /** photos: all of them, the albums, or the spots without a name */
  photoPage: 'all' | 'albums' | 'unnamed'
  /** albums: by name, or what one has most to do with first */
  albumSort: 'name' | 'relevant'
  /** a person's connections, and the relevant people below them */
  connectionSort: PeopleSort
  relevantSort: PeopleSort
  photoScroll: number
  /** documents: only this kind */
  docKind: '' | DocKind
  docScroll: number
  /** the photo that is open (over whatever view it was opened from) */
  openPhoto: string
  /** what is known about it stands next to it */
  photoInfo: boolean
  /** what was searched for last, newest first */
  recent: Recent[]
}
/** `desc`: the most relevant first, or Z before A */
export type PeopleSort = { by: 'relevant' | 'name'; desc: boolean }
export type MapShow = { people: boolean; orgs: boolean; categories: string[]; photos: boolean; places: boolean; satellite: boolean }
/** Something found with the search and opened, a filter that was set, or a text. */
export type Recent = { open: string } | { token: Token }

/** Where in a document or recording, and the words there. */
export type DocSpot = { media: string; words?: string } & SourceSpot

/** only until the app is closed */
type Session = {
  /** the photos to page through while one is open; null: those of the photos view */
  photoList: string[] | null
  /** the spot a document opens at */
  docSpot: DocSpot | null
  /** a source that waits for its spot: the words marked next */
  docPick: { done: (spot: { words: string; at: SourceSpot }) => void } | null
  /** phone: the search covers the screen */
  searching: boolean
  /** the person or organisation whose page is open for editing */
  editThing: string
}

export type UiState = Persisted & Session & {
  /** the last move in the sheet: 1 forward, -1 back (only for its animation) */
  dir: 1 | -1
  set: (p: Partial<Persisted & Session> & { dir?: 1 | -1 }) => void
  /** opens `s` in the sheet (a step forward); `none` closes it and forgets the way */
  navigate: (s: Selection) => void
  /** shows `s` in place of what is open, without a new step */
  replace: (s: Selection) => void
  /** back to entry `index` of the history (default: one step) */
  back: (index?: number) => void
}

/** Identity of an entry: the same thing twice in a row is one step. */
export function selectionKey(s: Selection): string {
  switch (s.kind) {
    case 'none':
      return 'none'
    case 'things':
      return 'things|' + s.ids.join('|')
    case 'pair':
      return `pair|${s.a}|${s.b}`
    case 'adr':
      return `adr|${s.facet}|${JSON.stringify(s.parts)}`
    case 'event':
    case 'place':
    case 'orgCategory':
    case 'photo':
      return `${s.kind}|${s.id}`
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

const defaults: Persisted = {
  mainView: 'graph',
  listOpen: true,
  view: 'all',
  filter: EMPTY_FILTER,
  listView: 'all',
  listFilter: EMPTY_FILTER,
  history: [],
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
  timelineRange: null,
  timelineRow: 24,
  timelineHidden: [],
  eventsHidden: [],
  mapShow: { people: true, orgs: true, categories: [], photos: true, places: true, satellite: false },
  photoSquares: false,
  photoPage: 'albums',
  albumSort: 'name',
  connectionSort: { by: 'relevant', desc: true },
  relevantSort: { by: 'relevant', desc: true },
  photoScroll: 0,
  docKind: '',
  docScroll: 0,
  openPhoto: '',
  photoInfo: true,
  recent: [],
}

export const useUi = create<UiState>()(
  persist(
    (set, get) => ({
      ...defaults,
      ...legacy(),
      photoList: null,
      docSpot: null,
      docPick: null,
      searching: false,
      editThing: '',
      dir: 1,
      set: (p) => set(p),
      navigate: (s) => {
        const { history, sheetSnap } = get()
        if (s.kind === 'none') return set({ history: [], dir: -1, editThing: '' })
        const key = selectionKey(s)
        const cur = history[history.length - 1]
        if (cur && selectionKey(cur) === key) return set({ history: [...history.slice(0, -1), s] })
        // going to where we just came from is a step back, not a new one (like iOS)
        const prev = history[history.length - 2]
        if (prev && selectionKey(prev) === key) return set({ history: history.slice(0, -1), dir: -1 })
        set({
          history: [...history, s].slice(-MAX_HISTORY),
          dir: 1,
          // a closed sheet opens fully; a pulled-down one comes half up to show what was tapped
          sheetSnap: !history.length ? 'full' : sheetSnap === 'peek' ? 'half' : sheetSnap,
        })
      },
      replace: (s) => {
        const { history } = get()
        if (s.kind === 'none') return set({ history: [], dir: -1 })
        set({ history: history.length ? [...history.slice(0, -1), s] : [s] })
      },
      back: (index) => {
        const { history } = get()
        const i = index ?? history.length - 2
        if (i < 0) return set({ history: [], dir: -1 })
        set({ history: history.slice(0, i + 1), dir: -1 })
      },
    }),
    {
      name: 'ui',
      version: 1,
      storage: createJSONStorage(() => localStorage),
      partialize: ({ mainView, listOpen, view, filter, listView, listFilter, history, sheetSnap, picked, mapCamera, graphCamera, statsScroll, listScroll, treeAnchor, treeOptions, treeCamera, orgAnchor, orgOptions, orgCamera, timelineRange, timelineRow, timelineHidden, eventsHidden, mapShow, photoSquares, photoPage, albumSort, connectionSort, relevantSort, photoScroll, docKind, docScroll, openPhoto, photoInfo, recent }) => ({
        mainView,
        listOpen,
        view,
        filter,
        listView,
        listFilter,
        history,
        sheetSnap,
        picked,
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
        timelineRange,
        timelineRow,
        timelineHidden,
        eventsHidden,
        mapShow,
        photoSquares,
        photoPage,
        albumSort,
        connectionSort,
        relevantSort,
        photoScroll,
        docKind,
        docScroll,
        openPhoto,
        photoInfo,
        recent,
      }),
      // switches that came later are on, also for whoever saved the others before
      merge: (saved, now) => {
        const s = (saved ?? {}) as Partial<Persisted>
        return { ...now, ...s, mapShow: { ...now.mapShow, ...s.mapShow }, filter: { ...now.filter, ...s.filter }, listFilter: { ...now.listFilter, sort: s.filter?.sort ?? 'name', ...s.listFilter } }
      },
    },
  ),
)

const NONE: Selection = { kind: 'none' }
export const currentSelection = (history: Selection[]): Selection => history[history.length - 1] ?? NONE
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

/**
 * Keeps the scroll position of `ref` under `key`: back where it was when the view comes back
 * (switching views, reload). Content that is still growing is waited for a few frames.
 */
export function useKeptScroll(ref: RefObject<HTMLElement | null>, key: 'statsScroll' | 'listScroll' | 'docScroll') {
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const want = useUi.getState()[key]
    let frames = 0
    let raf = 0
    const restore = () => {
      el.scrollTop = want
      if (Math.abs(el.scrollTop - want) > 1 && frames++ < 30) raf = requestAnimationFrame(restore)
    }
    restore()
    const save = throttledSave(key)
    const onScroll = () => save(el.scrollTop)
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(raf)
      el.removeEventListener('scroll', onScroll)
      useUi.getState().set({ [key]: el.scrollTop })
    }
  }, [ref, key])
}
