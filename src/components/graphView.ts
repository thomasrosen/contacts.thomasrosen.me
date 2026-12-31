import type { IslandMemory } from './graphTypes'
import type { TraitKey } from '@/model/graphAnchors'
import { throttledSave } from '@/state/ui'

export type GraphView = { cats: Record<string, CatMode>; /** photos and files stand in it, too */ files?: boolean; /** events, with who takes part */ events?: boolean; /** tasks that are open, with their events */ tasks?: boolean; /** places, with who and what is there */ places?: boolean; /** facts, with everybody and everything they are about */ facts?: boolean; /** things and themes, with the facts that name them */ topics?: boolean; /** false: what people went through together (events, facts, documents, photos) does not pull them together */ together?: boolean; coreLines?: CoreLines; groupNames?: boolean; grouping?: Grouping; traitsOff?: TraitKey[]; /** areas that are not shown: neither their frame nor who is only in them */ areasOff?: string[]; v?: number }
/** Bump to reset the saved per-category modes once (v2: everything "Hervor" by default). */
const VIEW_VERSION = 2
export const loadView = (): GraphView => {
  try {
    const saved = JSON.parse(localStorage.getItem('graphView') ?? '{}')
    if ((saved.v ?? 1) < VIEW_VERSION) return { cats: {}, v: VIEW_VERSION }
    return { cats: {}, ...saved }
  } catch {
    return { cats: {} }
  }
}

export const saveCamera = throttledSave('graphCamera')

/**
 * The last layout of each kind of grouping on this device (positions and groups), so the next
 * one starts from it, also after a reload or a switch to another view: groups stay where they
 * were instead of the picture being laid out (and turned) anew.
 */
type LayoutMemory = { positions: [string, number, number][]; islands: IslandMemory[] }
const memoryKey = (mode: string) => 'graphLayout:' + mode
export const loadMemory = (mode: string): LayoutMemory | null => {
  try {
    const m = JSON.parse(localStorage.getItem(memoryKey(mode)) ?? 'null')
    return m && Array.isArray(m.positions) && Array.isArray(m.islands) ? m : null
  } catch {
    return null
  }
}
export const saveMemory = (mode: string, m: LayoutMemory) => {
  try {
    localStorage.setItem(memoryKey(mode), JSON.stringify({ positions: m.positions.map(([id, x, y]) => [id, Math.round(x), Math.round(y)]), islands: m.islands }))
  } catch {
    /* full or private mode: the next layout starts fresh */
  }
}

// ------------------------------------------------------------------ view settings (this browser only)

export type CatMode = 'hidden' | 'normal' | 'prominent'
/** lines of core members: as all others, faint (until emphasised), or hidden (until emphasised) */
export type CoreLines = 'normal' | 'faint' | 'hidden'
/** how groups are formed: by connections (with a few shared traits), or by connections and all traits */
export type Grouping = 'links' | 'traits'
