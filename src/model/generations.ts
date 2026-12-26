import { wordText } from './words'
import type * as Y from 'yjs'
import { newProp, newThing, setProps } from './migrate'
import { createThing, liveThings, memoDoc, val } from './ops'
import { getRoots, KIND } from './schema'

/*
 * Names for the years people are born in ("Millennials"). Each is a thing of kind 'generation'
 * (label, fromYear, toYear; no toYear: still going on), so everybody can change, add and delete
 * them (Generations.tsx). They may overlap: someone can belong to several.
 */

/**
 * What an address book starts with. Greatest to Gen Z: Pew Research Center; Lost: Strauss and
 * Howe; Zillennials: the years most sources give. Pew names no end for Gen Alpha; 2013–2024 is the
 * common reading (McCrindle and others start Gen Beta 2025).
 */
export const DEFAULT_GENERATIONS = [
  { id: 'generation-lost', label: 'Lost Generation', from: 1883, to: 1900 },
  { id: 'generation-greatest', label: 'Greatest Generation', from: 1901, to: 1927 },
  { id: 'generation-silent', label: 'Silent Generation', from: 1928, to: 1945 },
  { id: 'generation-boomer', label: 'Babyboomer', from: 1946, to: 1964 },
  { id: 'generation-x', label: 'Generation X', from: 1965, to: 1980 },
  { id: 'generation-millennial', label: 'Millennials (Gen Y)', from: 1981, to: 1996 },
  { id: 'generation-zillennial', label: 'Zillennials', from: 1993, to: 1998 },
  { id: 'generation-z', label: 'Generation Z', from: 1997, to: 2012 },
  { id: 'generation-alpha', label: 'Generation Alpha', from: 2013, to: 2024 },
  { id: 'generation-beta', label: 'Generation Beta', from: 2025, to: 2039 },
]

/** Fixed ids, so a deleted one stays deleted. */
const missing = (doc: Y.Doc) => DEFAULT_GENERATIONS.filter((g) => !getRoots(doc).things.has(g.id))
export const needsDefaultGenerations = (doc: Y.Doc) => missing(doc).length > 0

export function ensureDefaultGenerations(doc: Y.Doc) {
  const now = Date.now()
  const s = { at: now, by: 'system' }
  doc.transact(() => {
    for (const g of missing(doc)) {
      const t = newThing(KIND.generation, undefined, now)
      setProps(t, [newProp('label', g.label, 0, s), newProp('fromYear', String(g.from), 1, s), newProp('toYear', String(g.to), 2, s)])
      getRoots(doc).things.set(g.id, t)
    }
  }, 'migration')
}

export type NamedGeneration = { id: string; label: string; /** what it is kept as */ name: string; /** no year yet: nobody belongs to it */ from?: number; /** none: still going on */ to?: number }

export const GENERATION_KEYS = ['label', 'fromYear', 'toYear']

/** All of them, oldest first. */
export const namedGenerations = (doc: Y.Doc): NamedGeneration[] =>
  memoDoc(doc, 'namedGenerations', { keys: GENERATION_KEYS }, () =>
    liveThings(doc, KIND.generation)
      .map(([id, t]) => ({ id, name: val(t, 'label').trim(), label: wordText(doc, val(t, 'label').trim()), from: parseYear(val(t, 'fromYear')), to: parseYear(val(t, 'toYear')) }))
      .sort((a, b) => (a.from ?? Infinity) - (b.from ?? Infinity) || (a.to ?? Infinity) - (b.to ?? Infinity)),
  )

/** "1981" → 1981; anything else: undefined. */
export const parseYear = (v: string) => (/^\d{4}$/.test(v.trim()) ? Number(v) : undefined)

export const isBornIn = (g: NamedGeneration, year: number) => g.from !== undefined && year >= g.from && year <= (g.to ?? Infinity)

export const createGeneration = (doc: Y.Doc, user: string) => createThing(doc, user, KIND.generation, [{ key: 'label', value: '' }, { key: 'fromYear', value: '' }, { key: 'toYear', value: '' }])
