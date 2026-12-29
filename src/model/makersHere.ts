import { useEffect, useMemo } from 'react'
import type * as Y from 'yjs'
import { create } from 'zustand'
import { useDocVersion } from '@/hooks/useY'
import { askedMakers, type Media } from './media'
import { useFarMakers } from './mediaMany'
import { hasAll, library, mediaOf, useMediaVersion } from './mediaStore'
import { guessMakersOf, makerGroups, traitsOf, type MakerGroup } from './makers'
import { getThing, isDeleted, mergedIds, resolveWho } from './ops'

/* Who probably took which photos (makers.ts), on this device: worked out a moment after the last change, only while somebody looks. */

/** Worked out in the page, as long as all photos are in memory. */
const useNear = create<{ groups: MakerGroup[] }>(() => ({ groups: [] }))
let timer: ReturnType<typeof setTimeout> | undefined, last = 0, took = 0
function soon(now: [string, string][]) {
  clearTimeout(timer)
  timer = setTimeout(() => {
    const start = Date.now()
    useNear.setState({ groups: makerGroups(guessMakersOf(library().live, new Map(now))) })
    last = Date.now()
    took = last - start
  }, Math.max(100, last + took * 20 - Date.now()))
}

const NOBODY: [string, string][] = []
/** Everything that is still asked, the newest first; what was answered a moment ago is gone already. */
export function useMakerGroups(doc: Y.Doc): MakerGroup[] {
  const media = useMediaVersion(), all = hasAll(), version = useDocVersion(doc, { debounceMs: 1500 })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const now = useMemo(() => { const m = mergedIds(doc); return m.length ? m : NOBODY }, [doc, version])
  const far = useFarMakers(now), near = useNear((s) => s.groups)
  useEffect(() => {
    if (all) soon(now)
  }, [all, now, media])
  return useMemo(() => {
    const who = (id: string) => resolveWho(doc, id), seen = new Set<string>()
    const open = (id: string, g: MakerGroup) => {
      seen.add(id)
      const m = mediaOf(id)
      // older ones are not in memory, and nobody can have answered them there
      return !m || (!m.deletedAt && !m.props.madeBy?.length && !m.props.notBy?.some((x) => g.by.includes(who(x))) && (g.why !== 'added' || askedMakers(m).length > 0))
    }
    const groups = ((all ? near : far) ?? []).flatMap((g) => {
      const by = g.by.filter((x) => !isDeleted(getThing(doc, x))), ids = g.ids.filter((id) => open(id, g))
      return by.length && ids.length ? [{ ...g, by, ids }] : []
    })
    // added just now: nobody has had a look at them yet
    const fresh = library().live.filter((m: Media) => askedMakers(m).length > 0 && !seen.has(m.id) && traitsOf(m))
    const more = makerGroups(fresh.map((m) => ({ id: m.id, at: m.createdAt, by: [...new Set(askedMakers(m).map(who))], sure: 0.5, why: 'added', cam: '', like: 0 })))
    return [...more, ...groups]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, version, media, all, near, far])
}
/** What is asked about this photo; undefined: nothing. */
export function useMakerOf(doc: Y.Doc, id: string): MakerGroup | undefined {
  const groups = useMakerGroups(doc)
  return useMemo(() => groups.find((g) => g.ids.includes(id)), [groups, id])
}
