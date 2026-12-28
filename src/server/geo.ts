/*
 * Address suggestions from OpenStreetMap, passed through the server so that
 * - every answer is cached (the same question never reaches OSM twice within 30 days),
 * - requests are spaced out per upstream, and a refusal (429/403) pauses all requests for a while,
 * - OSM sees one identifiable client (User-Agent) as its usage policies ask.
 *
 * Photon (photon.komoot.io, built for search-as-you-type) answers the suggestions. Nominatim is
 * only asked once per picked suggestion, for the full breakdown of the place (Kiez, Stadtteil,
 * Stadtbezirk, Kreis …); its policy allows at most one request per second and no autocomplete.
 */

const USER_AGENT = 'contacts.thomasrosen.me address autocomplete (+https://contacts.thomasrosen.me)'
const CACHE_SECONDS = 30 * 24 * 3600
const LAYERS = new Set(['house', 'street', 'locality', 'district', 'city', 'county', 'state', 'country', 'other'])

type Upstream = { spacing: number; next: number; pausedUntil: number; maxWait?: number }
const upstreams: Record<'photon' | 'nominatim' | 'overpass', Upstream> = {
  photon: { spacing: 250, next: 0, pausedUntil: 0 },
  nominatim: { spacing: 1100, next: 0, pausedUntil: 0 },
  // map data (see src/model/geoFetch.ts): asked one place at a time by the browser
  overpass: { spacing: 1500, next: 0, pausedUntil: 0, maxWait: 8000 },
}
/** Public Overpass servers, tried in this order (the first one refuses some networks). */
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter', 'https://overpass.private.coffee/api/interpreter']
const MAX_QUERY = 4000
const PAUSE_MS = 10 * 60 * 1000
/** Give up instead of queueing longer than this (the user has typed on by then). */
const MAX_WAIT_MS = 4000

/** Answers by address; how long each may be kept stands in its `cache-control`. */
export type AnswerCache = { match: (key: string) => Promise<Response | undefined>; put: (key: string, answer: Response) => Promise<void> }

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...extra } })

async function callUpstream(name: keyof typeof upstreams, target: string): Promise<Response> {
  const u = upstreams[name]
  const now = Date.now()
  if (now < u.pausedUntil) return json({ error: 'paused' }, 503, { 'retry-after': String(Math.ceil((u.pausedUntil - now) / 1000)) })
  const at = Math.max(now, u.next)
  if (at - now > (u.maxWait ?? MAX_WAIT_MS)) return json({ error: 'busy' }, 503, { 'retry-after': '2' })
  u.next = at + u.spacing
  if (at > now) await new Promise((r) => setTimeout(r, at - now))
  const res = await fetch(target, { headers: { 'user-agent': USER_AGENT, referer: 'https://contacts.thomasrosen.me/', accept: 'application/json' } })
  if (res.status === 429 || res.status === 403) {
    u.pausedUntil = Date.now() + PAUSE_MS
    return json({ error: 'refused' }, 503, { 'retry-after': String(PAUSE_MS / 1000) })
  }
  if (!res.ok) return json({ error: 'upstream' }, 502)
  // passed on as it comes (map data can be several MB)
  return new Response(res.body, { headers: { 'content-type': 'application/json' } })
}

/** Overpass: the servers in turn, until one answers with JSON. */
async function callOverpass(query: string): Promise<Response> {
  let last: Response = json({ error: 'upstream' }, 502)
  for (const base of OVERPASS) {
    const target = `${base}?data=${encodeURIComponent(query)}`
    const res = await callUpstream('overpass', target).catch(() => json({ error: 'upstream' }, 502))
    if (res.ok && (res.headers.get('content-type') ?? '').includes('json')) return res
    // a busy or refusing server does not pause the others
    upstreams.overpass.pausedUntil = 0
    last = res
  }
  return last
}

/** Parameters of a Nominatim search for map shapes that are passed on (structured search). */
const PLACE_PARAMS = ['q', 'street', 'city', 'county', 'state', 'country', 'postalcode', 'countrycodes', 'featureType', 'polygon_threshold']

/**
 * /api/geo/search?q=…&layer=street&layer=house  ·  /api/geo/lookup?osm=W123
 * /api/geo/place?city=…&country=…&polygon_threshold=0.001  (Nominatim with outline)
 * /api/geo/find?q=…&viewbox=7,50.8,7.2,50.7  (Nominatim: a place by name in that box, or by its address)
 * /api/geo/reverse?lat=…&lon=…  (Nominatim: the address at a spot)
 * /api/geo/overpass?data=…  (map data around a place; `fresh=1` skips the cache)
 */
export async function geo(request: Request, { answers: cache, later }: { answers?: AnswerCache; later: (work: Promise<unknown>) => void }): Promise<Response> {
  const url = new URL(request.url)
  let name: keyof typeof upstreams
  let target: URL
  let cacheKey: URL
  if (url.pathname === '/api/geo/search') {
    const q = (url.searchParams.get('q') ?? '').trim().replace(/\s+/g, ' ').slice(0, 200)
    if (q.length < 2) return json({ features: [] })
    const layers = url.searchParams.getAll('layer').filter((l) => LAYERS.has(l)).sort()
    target = new URL('https://photon.komoot.io/api/')
    target.searchParams.set('q', q)
    target.searchParams.set('lang', 'de')
    target.searchParams.set('limit', '8')
    for (const l of layers) target.searchParams.append('layer', l)
    name = 'photon'
    cacheKey = new URL('https://geo-cache.invalid/search')
    cacheKey.searchParams.set('q', q.toLowerCase())
    for (const l of layers) cacheKey.searchParams.append('layer', l)
  } else if (url.pathname === '/api/geo/lookup') {
    const osm = url.searchParams.get('osm') ?? ''
    if (!/^[NWR]\d{1,12}$/.test(osm)) return json({ error: 'bad id' }, 400)
    target = new URL('https://nominatim.openstreetmap.org/lookup')
    target.searchParams.set('osm_ids', osm)
    target.searchParams.set('format', 'jsonv2')
    target.searchParams.set('addressdetails', '1')
    target.searchParams.set('accept-language', 'de')
    name = 'nominatim'
    cacheKey = new URL(`https://geo-cache.invalid/lookup/${osm}`)
  } else if (url.pathname === '/api/geo/place') {
    target = new URL('https://nominatim.openstreetmap.org/search')
    cacheKey = new URL('https://geo-cache.invalid/place')
    for (const k of PLACE_PARAMS) {
      const v = (url.searchParams.get(k) ?? '').trim().slice(0, 200)
      if (!v) continue
      target.searchParams.set(k, v)
      cacheKey.searchParams.set(k, v.toLowerCase())
    }
    if (target.searchParams.size === 0) return json([])
    target.searchParams.set('format', 'jsonv2')
    target.searchParams.set('limit', '3')
    target.searchParams.set('polygon_geojson', '1')
    target.searchParams.set('accept-language', 'de')
    name = 'nominatim'
  } else if (url.pathname === '/api/geo/find' || url.pathname === '/api/geo/reverse') {
    const find = url.pathname === '/api/geo/find'
    target = new URL(`https://nominatim.openstreetmap.org/${find ? 'search' : 'reverse'}`)
    cacheKey = new URL(`https://geo-cache.invalid/${find ? 'find' : 'reverse'}`)
    for (const k of find ? ['q', 'viewbox'] : ['lat', 'lon']) {
      const v = (url.searchParams.get(k) ?? '').trim().slice(0, 300)
      if (!v) continue
      target.searchParams.set(k, v)
      cacheKey.searchParams.set(k, v.toLowerCase())
    }
    if (!cacheKey.searchParams.has(find ? 'q' : 'lat')) return json({ error: 'bad query' }, 400)
    if (find && cacheKey.searchParams.has('viewbox')) target.searchParams.set('bounded', '1')
    if (find) target.searchParams.set('limit', '5')
    if (find) target.searchParams.set('namedetails', '1')
    target.searchParams.set('format', 'jsonv2')
    target.searchParams.set('addressdetails', '1')
    target.searchParams.set('accept-language', 'de')
    name = 'nominatim'
  } else if (url.pathname === '/api/geo/overpass') {
    const query = url.searchParams.get('data') ?? ''
    if (!query || query.length > MAX_QUERY || !query.startsWith('[out:json]')) return json({ error: 'bad query' }, 400)
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(query))
    const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
    const key = `https://geo-cache.invalid/overpass/${hex}`
    if (url.searchParams.get('fresh') !== '1') {
      const cached = await cache?.match(key)
      if (cached) return cached
    }
    const res = await callOverpass(query)
    if (!res.ok) return res
    const stored = new Response(res.body, res)
    stored.headers.set('cache-control', `public, max-age=${CACHE_SECONDS}`)
    if (cache) later(cache.put(key, stored.clone()))
    return stored
  } else return json({ error: 'not found' }, 404)

  const cached = await cache?.match(cacheKey.toString())
  if (cached) return cached
  const res = await callUpstream(name, target.toString())
  if (res.ok) {
    const stored = new Response(res.body, res)
    stored.headers.set('cache-control', `public, max-age=${CACHE_SECONDS}`)
    if (cache) later(cache.put(cacheKey.toString(), stored.clone()))
    return stored
  }
  return res
}
