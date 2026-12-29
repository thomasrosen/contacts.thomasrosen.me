import { createContext, useContext } from 'react'
import type * as Y from 'yjs'
import type { BookProvider } from '@/browser/provider'
import type { AddressParts, AdrFacet } from '@/model/address'
import type { CategoryAbout } from '@/model/places'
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
  /** a document of the help (src/help), or with '' the list of them */
  | { kind: 'help'; id: string }
  | { kind: 'none' }
export type View = 'all' | 'trash'
/** What the big area next to the list shows. */
export type MainView = 'contacts' | 'graph' | 'map' | 'stats' | 'tree' | 'orgs' | 'events' | 'photos' | 'documents' | 'recipes' | 'facts' | 'topics' | 'search'

export type Side = 'main' | 'list'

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
  /** plain click selects one, Cmd/Ctrl/Shift click toggles */
  clickThing: (id: string, additive: boolean) => void
  /** whose search and filter these are: on desktop the list has its own */
  side: Side
  view: View
  setView: (v: View) => void
  filter: Filter
  setFilter: (f: Filter) => void
  openCategories: () => void
  openSocialServices: () => void
  openRoles: () => void
  openGenerations: () => void
  /** the categories of organisations; `person`: what addresses are to people */
  openPlaceCategories: (about?: CategoryAbout) => void
  /** forget who you are and pick again */
  switchUser: () => void
  /** narrow screens: panels cover the whole window */
  compact: boolean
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
   * The chosen people (Auswahl): picked by long press or Cmd/Shift click, kept across list, graph
   * and map until they are connected, merged or unpicked. Shown bottom left.
   */
  picked: string[]
  /** add or remove one or more; ids already picked are removed when `on` is left out */
  togglePick: (ids: string[], on?: boolean) => void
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
