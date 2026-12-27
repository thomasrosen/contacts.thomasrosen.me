import { useEffect, useState } from 'react'
import type * as Y from 'yjs'
import { readSearch } from '@/model/ai'
import { MAX_SEARCH } from '@/model/aiTasks'
import { liveCategories } from '@/model/ops'
import { orgCategories } from '@/model/places'
import { readFormal, type Query } from '@/model/searchLanguage'
import type { Found } from '@/model/search'
import { fold } from '@/model/text'

/*
 * The AI translates a sentence into the language of the search, where the rules did not get all of it.
 * It adds to what the rules found and is never waited for. What it said once is kept on this device.
 */

const KEY = 'searchAi', KEEP = 60, PAUSE = 700
/** What it said by day and sentence: "last week" is another one tomorrow. An empty answer: it made nothing of it. */
const said = new Map<string, string>()
try {
  for (const [k, v] of JSON.parse(localStorage.getItem(KEY) ?? '[]') as [string, string][]) said.set(k, v)
} catch {
  /* without it, it is asked again */
}
const keyOf = (text: string) => `${new Date().toDateString()}|${fold(text.trim()).replace(/\s+/g, ' ')}`

/** A sentence with words nobody understood, and nothing that fits it well. */
export const needsAi = (text: string, { read, best }: Pick<Found, 'read' | 'best'>) => text.length <= MAX_SEARCH && !!read.plain.trim() && text.trim().split(/\s+/).length > 2 && best < 0.8

export function useAiSearch(doc: Y.Doc, text: string, found: Found | null): Query | null {
  const [, setCame] = useState(0)
  const key = text.trim() ? keyOf(text) : '', needed = !!found && needsAi(text, found)
  useEffect(() => {
    if (!needed || said.has(key)) return
    const stop = new AbortController()
    const t = setTimeout(async () => {
      try {
        const names = (l: string[]) => [...new Set(l.filter((x) => x && x.length < 100))].slice(0, 300)
        const formal = await readSearch({ text: text.trim(), labels: names(orgCategories(doc).map((c) => c.label)), relations: names(liveCategories(doc).flatMap((c) => [c.label, c.labelPast ?? ''])) }, stop.signal)
        said.set(key, readFormal(formal) ? formal : '')
        localStorage.setItem(KEY, JSON.stringify([...said].slice(-KEEP)))
        setCame((n) => n + 1)
      } catch {
        // offline, used up or gone on typing: the rules are enough
      }
    }, PAUSE)
    return () => {
      clearTimeout(t)
      stop.abort()
    }
  }, [doc, key, needed, text])
  // the answer stays, also when it makes the finds good enough
  return needed ? readFormal(said.get(key) ?? '') : null
}
