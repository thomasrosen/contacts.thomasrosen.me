import { createContext, useContext } from 'react'
import type * as Y from 'yjs'
import type YProvider from 'y-partyserver/provider'

export type Selection = { kind: 'persons'; ids: string[] } | { kind: 'connection'; id: string } | { kind: 'none' }

export type AppCtx = {
  doc: Y.Doc
  provider: YProvider
  user: string
  selection: Selection
  select: (s: Selection) => void
  /** click on a person: plain click selects one, Cmd/Ctrl/Shift click toggles */
  clickPerson: (id: string, additive: boolean) => void
}

export const Ctx = createContext<AppCtx | null>(null)
export const useApp = () => {
  const c = useContext(Ctx)
  if (!c) throw new Error('no app context')
  return c
}
