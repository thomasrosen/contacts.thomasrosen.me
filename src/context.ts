import { createContext, useContext } from 'react'
import type * as Y from 'yjs'
import type { BookProvider } from '@/browser/provider'
import type { AddressParts, AdrFacet } from '@/model/address'
import type { CategoryFor } from '@/model/places'
import type { Filter } from '@/model/filter'
import type { Sync } from '@/model/sync'
import type { MapCamera } from '@/components/mapCamera'
import type { SheetSnap } from '@/state/ui'

/** origin: the person this one was just created from (its connection editor offers a way back) */
/** adr: everyone sharing a part of an address (facet), opened from the address of `from` */
export type Selection =
  | { kind: 'things'; ids: string[]; origin?: { id: string; link: string } }
  | { kind: 'pair'; a: string; b: string }
  | { kind: 'adr'; facet: AdrFacet; parts: AddressParts; from?: string }
  /** lang: everyone who speaks a language (tag; `custom`: a name typed in by hand), opened from `from` */
  | { kind: 'lang'; tag: string; custom?: string; from?: string }
  | { kind: 'event'; id: string }
  | { kind: 'place'; id: string }
  /** every organisation that is or was of this category */
  | { kind: 'orgCategory'; id: string }
  /** everything in a circle on the map (model/area.ts) */
  | { kind: 'area'; id: string }
  /** a person's CV or another list of their places (`of`, model/life.ts): the map shows only these. `area`: only those in a circle */
  | { kind: 'life'; id: string; of: string; area?: string }
  /** what is known about a photo or file of the library (the picture itself: `openPhoto` in state/ui.ts) */
  | { kind: 'photo'; id: string }
  /** phone: the list of all places, one level above the map (desktop: it stands next to the map) */
  | { kind: 'places' }
  /** a thing named in facts, with all of them */
  | { kind: 'topic'; id: string }
  | { kind: 'task'; id: string }
  /** a document of the help (docs), or with '' the list of them */
  | { kind: 'help'; id: string }
  | { kind: 'none' }
export type View = 'all' | 'trash'
/** What the big area next to the list shows. */
export type MainView = 'contacts' | 'graph' | 'map' | 'stats' | 'tree' | 'orgs' | 'events' | 'photos' | 'documents' | 'recipes' | 'notes' | 'facts' | 'topics' | 'tasks' | 'search'

export type AppCtx = {
  doc: Y.Doc
  provider: BookProvider
  status: Sync['status']
  /** person id of whoever uses the app (stamps store this) */
  user: string
  /** what is open where this is asked: on a page the page, everywhere else the panel; none: closed */
  selection: Selection
  /** opens something where it belongs (see `open` in state/ui.ts); none closes it */
  select: (s: Selection) => void
  /** the way here, oldest first (the last one is `selection`) */
  history: Selection[]
  /** phone: how far the sheet is pulled up */
  sheetSnap: SheetSnap
  setSheetSnap: (s: SheetSnap) => void
  /** plain click opens one, Cmd/Ctrl click chooses it or takes it out again */
  clickThing: (id: string, additive: boolean) => void
  view: View
  setView: (v: View) => void
  filter: Filter
  setFilter: (f: Filter) => void
  /** all categories, or only those for something, with one of them open */
  openCategories: (about?: CategoryFor, id?: string) => void
  openSocialServices: () => void
  openRoles: () => void
  openGenerations: () => void
  /** forget who you are and pick again */
  switchUser: () => void
  /** narrow screens: panels cover the whole window */
  compact: boolean
  /** desktop: this view stands on the small card, about as wide as a phone, and nothing lies over it */
  small?: boolean
  /** desktop: the list next to the view */
  listOpen: boolean
  setListOpen: (open: boolean) => void
  mainView: MainView
  setMainView: (v: MainView) => void
  /** Switch to the big map and turn it to `cam` (phone: the sheet slides down out of the way). */
  openMap: (cam: MapCamera) => void
  /** Switch to the family tree, show the family of a person and scroll to them. */
  openTree: (id: string) => void
  /** the organisation chart that shows this organisation, scrolled to it */
  openOrgChart: (id: string) => void
  /**
   * What is chosen (Auswahl), of every kind (model/picks.ts): by long press, Cmd/Ctrl click, a rectangle or
   * Cmd+A, kept across all views until it is ended. Shown above the search.
   */
  picked: string[]
  /** add or remove one or more; ids already picked are removed when `on` is left out */
  togglePick: (ids: string[], on?: boolean) => void
  /** exactly these */
  setPicked: (picks: string[]) => void
  clearPicked: () => void
  /** a click on nobody in a drawing: with a mouse it ends the choice */
  clickGround: () => void
}

export const Ctx = createContext<AppCtx | null>(null)
export const useApp = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('no app context')
  return c
}
