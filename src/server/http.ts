import { ai, type AiEnv } from './ai'
import { OUTSIDE } from './book'
import { CAL_FIND, CAL_PRINCIPAL, CAL_ROOT } from './caldav'
import { DAV_ROOT } from './carddav'
import { geo, type AnswerCache } from './geo'
import { placeLink } from './placeLink'
import { appleProfile, PROFILES } from './profiles'
import { snapchatPhoto } from './snapchat'

/*
 * What a server answers under which address, and who may ask: the same everywhere. The start script
 * calls `serve` with every request that is not for one of the app's own files.
 */

/** Where the server runs, for one request. */
export type Place = {
  /** the password of the address book; without one everybody gets in (development) */
  password?: string
  /** Gives the request to the address book it is for (`AddressBook.request`); also the WebSockets under /parties/. */
  toBook: (request: Request) => Promise<Response>
  /** goes on after the answer was sent */
  later: (work: Promise<unknown>) => void
  /** keeps what OpenStreetMap answered; without one it is asked every time */
  answers?: AnswerCache
  ai: AiEnv
}

/** The right password, in the address or as a header. */
export function authorized(request: Request, password: string | undefined) {
  if (!password) return true
  return (new URL(request.url).searchParams.get('key') ?? request.headers.get('x-access-key')) === password
}

export async function serve(request: Request, place: Place): Promise<Response> {
  const url = new URL(request.url), path = url.pathname

  // contacts on the iPhone (CardDAV): signs in itself (HTTP Basic), see AddressBook.dav
  if (path === '/.well-known/carddav') return Response.redirect(new URL(DAV_ROOT, url).toString(), 301)
  if (path === '/dav' || path.startsWith(DAV_ROOT)) return place.toBook(request)

  // events in the iPhone's calendar (CalDAV): signs in itself, see AddressBook.caldav
  if (CAL_FIND.test(path) || path === '/caldav') return Response.redirect(new URL(CAL_PRINCIPAL, url).toString(), 301)
  if (path.startsWith(CAL_ROOT)) return place.toBook(request)

  // for AI programs (MCP): an API key or a token for one, see AddressBook.outside
  if (OUTSIDE.test(path)) return place.toBook(request)

  // the profiles that add both to an iPhone or a Mac
  if (path.startsWith(PROFILES)) return appleProfile(url)

  // everything from here on needs the password
  if (!authorized(request, place.password)) return new Response('Unauthorized', { status: 401 })

  if (path === '/api/check') return new Response(null, { status: 204 })
  // address suggestions from OpenStreetMap (cached and throttled)
  if (path.startsWith('/api/geo/')) return geo(request, place)
  // reading sentences, pictures and sound
  if (path.startsWith('/api/ai/')) return ai(request, place.ai)
  // what a link shared from Google Maps or Apple Maps is about
  if (path === '/api/place-link') return placeLink(request)
  // public Snapchat profile picture (no CORS on Snapchat's CDN)
  if (path === '/api/snapchat-photo') return snapchatPhoto(url)

  // the address book itself: its sync (WebSocket), backups, pictures, the library
  if (path.startsWith('/parties/')) return place.toBook(request)
  return new Response('Not found', { status: 404 })
}
