import { createContext, useContext } from 'react'
import type * as Y from 'yjs'
import type YProvider from 'y-partyserver/provider'
import type { AddressParts, AdrFacet } from '@/model/address'
import type { Filter } from '@/model/filter'
import type { Sync } from '@/model/sync'

/** origin: the person this one was just created from (its connection editor offers a way back) */
/** adr: everyone sharing a part of an address (facet), opened from the address of `from` */
export type Selection =
  | { kind: 'things'; ids: string[]; origin?: { id: string; link: string } }
  | { kind: 'pair'; a: string; b: string }
  | { kind: 'adr'; facet: AdrFacet; parts: AddressParts; from?: string }
  | { kind: 'none' }
export type View = 'all' | 'trash'
/** Who the long-press menu is about, and where it was opened (a row, or a point on graph or map). */
export type ActionsTarget = { ids: string[]; x: number; y: number; rect?: { left: number; top: number; width: number; height: number } }
/** What the big area next to the list shows. */
export type MainView = 'graph' | 'map'

export type AppCtx = {
  doc: Y.Doc
  provider: YProvider
  status: Sync['status']
  /** person id of whoever uses the app (stamps store this) */
  user: string
  accessKey: string
  selection: Selection
  select: (s: Selection) => void
  /** plain click selects one, Cmd/Ctrl/Shift click toggles */
  clickThing: (id: string, additive: boolean) => void
  view: View
  setView: (v: View) => void
  filter: Filter
  setFilter: (f: Filter) => void
  openCategories: () => void
  openSocialServices: () => void
  /** forget who you are and pick again */
  switchUser: () => void
  /** narrow screens: panels cover the whole window */
  compact: boolean
  listOpen: boolean
  setListOpen: (open: boolean) => void
  mainView: MainView
  setMainView: (v: MainView) => void
  /**
   * The chosen people (Auswahl): picked by long press or Cmd/Shift click, kept across list, graph
   * and map until they are connected, merged or unpicked. Shown bottom left.
   */
  picked: string[]
  /** add or remove one or more; ids already picked are removed when `on` is left out */
  togglePick: (ids: string[], on?: boolean) => void
  clearPicked: () => void
  /** the long-press menu (select, call, mail, …) */
  openActions: (t: ActionsTarget) => void
}

export const Ctx = createContext<AppCtx | null>(null)
export const useApp = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('no app context')
  return c
}
