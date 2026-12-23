import { isApple, isGoogle, isShort, readApplePage, readLink, toUrl, type LinkedPlace } from '../src/model/placeLinks'

/**
 * What a shared map link is about: GET /api/place-link?url=https://maps.app.goo.gl/…
 *
 * Short links only say so once they are followed, which a browser may not do (no CORS). Google's
 * redirect already carries name and address, its page is never read; Apple's page has name, spot
 * and address in it. Only the map apps' own hosts are asked.
 */

/** A plain client name: with a browser's, Google answers with a page instead of the redirect. */
const UA = 'Mozilla/5.0'
const MAX_HOPS = 5
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
const ask = (u: URL) => fetch(u, { redirect: 'manual', headers: { 'user-agent': UA, 'accept-language': 'de' }, signal: AbortSignal.timeout(8000) })

export async function placeLink(request: Request): Promise<Response> {
  let u = toUrl(new URL(request.url).searchParams.get('url') ?? '')
  try {
    for (let hop = 0; u && hop < MAX_HOPS; hop++) {
      u.protocol = 'https:'
      // in the EU Google may ask for consent first and names where it would go on
      if (u.hostname.startsWith('consent.google.')) {
        u = toUrl(u.searchParams.get('continue') ?? '')
        continue
      }
      if (isGoogle(u)) return json(readLink(u))
      if (!isApple(u) && !isShort(u)) break
      const res = await ask(u)
      const to = res.headers.get('location')
      if (to) {
        u = toUrl(new URL(to, u).href)
        continue
      }
      if (!isApple(u) || !res.ok) break
      const link = readLink(u), page = readApplePage(await res.text())
      const out: LinkedPlace = { ...link, ...Object.fromEntries(Object.entries(page).filter(([, v]) => v !== undefined)) }
      return json(out)
    }
  } catch {
    return json({ error: 'upstream' }, 502)
  }
  return json({ error: 'not a map link' }, 422)
}
