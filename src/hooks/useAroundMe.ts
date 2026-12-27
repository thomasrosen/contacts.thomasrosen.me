import { useEffect } from 'react'
import type * as Y from 'yjs'
import { follow, useWhere } from '@/components/whereAmI'
import type { Filter } from '@/model/filter'
import { distance } from '@/model/geoData'
import { setMe } from '@/model/searchHere'
import { asked } from '@/model/searchMatch'
import { printQuery } from '@/model/searchLanguage'

/** Follows this device while something is searched for around it ("10 km um mich"), and searches again as it moves. */
export function useAroundMe(doc: Y.Doc, filter: Filter, again: () => void) {
  const words = filter.query.trim() || filter.tokens.some((t) => t.k === 'query' && t.id.includes('near:')) ? asked(doc, filter.tokens, filter.query) : null
  const wanted = !!words && printQuery(words).includes('near:me')
  useEffect(() => {
    if (!wanted) return
    let last = useWhere.getState().at
    setMe(last ?? undefined)
    const stop = follow(), off = useWhere.subscribe(({ at }) => {
      if (!at || (last && distance(last, at) < 100)) return
      last = at
      setMe(at)
      again()
    })
    again()
    return () => {
      off()
      stop()
      setMe(undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted])
}
