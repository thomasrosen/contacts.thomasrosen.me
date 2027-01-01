import { EMPTY_FILTER, sameToken, type Token } from '@/model/filter'
import { useUi } from '@/state/ui'
import { requestMapFit } from './mapCamera'

/** The big map, with nothing on it but where this event took place (model/eventSpots.ts). It is a filter of the search, so it is seen there and can be taken away. */
export function showPlaces(event: string) {
  const { filter, go } = useUi.getState(), token: Token = { k: 'thing', id: event, role: 'at' }, there = filter.tokens.some((t) => sameToken(t, token))
  go({ view: 'map', filter: { ...EMPTY_FILTER, tokens: [token] } })
  // the map may have been moved since
  if (there) requestMapFit()
}
