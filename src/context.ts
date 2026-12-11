import { createContext, useContext } from 'react'
import type * as Y from 'yjs'
import type YProvider from 'y-partyserver/provider'

export type Selection = { kind: 'persons'; ids: string[] } | { kind: 'connection'; id: string } | { kind: 'none' }
export type View = 'all' | 'core' | 'trash'
export type Filter = { query: string; categories: string[] }

export type AppCtx = {
  doc: Y.Doc
  provider: YProvider
  user: string
  accessKey: string
  selection: Selection
  select: (s: Selection) => void
  /** plain click selects one, Cmd/Ctrl/Shift click toggles */
  clickPerson: (id: string, additive: boolean) => void
  view: View
  setView: (v: View) => void
  filter: Filter
  setFilter: (f: Filter) => void
  openCategories: () => void
}

export const Ctx = createContext<AppCtx | null>(null)
export const useApp = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('no app context')
  return c
}

/** The left sidebar lives in an outer provider; this lets the header toggle it. */
export const LeftSidebarCtx = createContext<{ toggle: () => void; closeMobile: () => void }>({ toggle: () => {}, closeMobile: () => {} })
