import { useCallback, useEffect, useMemo, useState } from 'react'
import { request } from '@/browser/page'
import { useApp } from '@/context'
import { useDocVersion } from '@/hooks/useY'
import { spare } from './copies'
import { doublesIn, noteItems, openItems, tidyBook, tidyFiles, type Item, type Suggestion } from './inbox'
import type { Media } from './media'
import { bringMedia, findMedia, library, mediaOf, useLibraryChanges, useMediaVersion } from './mediaStore'
import { dateHint } from './stacks'

/* The notifications (inbox.ts) on this device: found a moment after the last change, only while somebody looks. */

/** What this browser's server knows of the whole library: which files have several originals, and which photos could have a better date. */
function useFiles(on: boolean) {
  const changes = useLibraryChanges(), [all, setAll] = useState<{ copies: string[]; dated: [string, string][] }>({ copies: [], dated: [] })
  useEffect(() => {
    if (!on) return
    let alive = true
    const load = async () => {
      const copies: string[] = []
      for (let before: [number, string] | undefined; ; ) {
        const { entries, next } = await findMedia({ tags: [['copies']], before })
        copies.push(...entries.map((m) => m.id))
        if (!next) break
        before = next
      }
      const dated = (await (await request('/media/find/dates')).json()) as [string, string][]
      await bringMedia([...copies, ...dated.flat()])
      if (alive) setAll({ copies, dated })
    }
    const timer = setTimeout(() => void load().catch((err) => console.error('inbox', err)), 300)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [on, changes])
  return all
}

/** All that nobody has answered yet, the newest first. */
export function useInbox(on = true): Item[] {
  const { doc } = useApp(), later = useDocVersion(doc, { debounceMs: 1500, enabled: on }), now = useDocVersion(doc, { enabled: on }), media = useMediaVersion()
  const [book, setBook] = useState<Suggestion[]>([]), files = useFiles(on)
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(() => setBook(tidyBook(doc)), 50)
    return () => clearTimeout(timer)
  }, [doc, later, on])
  const items = useMemo(() => {
    if (!on) return []
    const here = (ids: string[]) => ids.flatMap((id) => mediaOf(id) ?? [])
    const documents = library().live.filter(spare), copies = [...new Map([...here(files.copies), ...documents].map((m) => [m.id, m])).values()]
    // looked at once more here: it may just have been answered
    const dated = files.dated.flatMap(([id, from]): [Media, string][] => {
      const m = mediaOf(id), other = mediaOf(from)
      return m && other && dateHint(m, [m, other]) ? [[m, from]] : []
    })
    return openItems(doc, [...book, ...tidyFiles(doc, copies, dated)])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, now, media, book, files, on])
  useEffect(() => noteItems(doc, items), [doc, items])
  return items
}

/** How many entries are probably there twice, for the line on top of the contacts. */
export function useDuplicateCount(on: boolean) {
  const { doc } = useApp(), version = useDocVersion(doc, { debounceMs: 1500, enabled: on }), [n, setN] = useState(0)
  const count = useCallback(() => setN(openItems(doc, doublesIn(doc)).length), [doc])
  useEffect(() => {
    if (!on) return
    const timer = setTimeout(count, 300)
    return () => clearTimeout(timer)
  }, [count, version, on])
  return on ? n : 0
}
