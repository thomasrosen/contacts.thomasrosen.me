import { ai, type AiEnv } from './ai'
import { OUTSIDE } from './book'
import { CAL_FIND, CAL_PRINCIPAL, CAL_ROOT } from './caldav'
import { DAV_ROOT } from './carddav'
import { geo, type AnswerCache } from './geo'
import { placeLink } from './placeLink'
import { appleProfile, PROFILES } from './profiles'
import { shownBy } from './sessions'
import { snapchatPhoto } from './snapchat'
import { refusal } from '../version'

/*
 * What a server answers under which address, and who may ask: the same everywhere. The start script
 * calls `serve` with every request that is not for one of the app's own files.
 */

/** Where the server runs, for one request. */
export type Place = {
  /** who may come in; kept as long as the server runs */
  door: Door
  /** Gives the request to the address book it is for (`AddressBook.request`); also the WebSockets under /parties/. */
  toBook: (request: Request) => Promise<Response>
  /** goes on after the answer was sent */
  later: (work: Promise<unknown>) => void
  /** keeps what OpenStreetMap answered; without one it is asked every time */
  answers?: AnswerCache
  ai: AiEnv
}

/** Only the address book knows who is signed in (sessions.ts). What it said is good for a moment, so that not every request asks twice. */
const TRUST = 60_000
export class Door {
  private known = new Map<string, number>()
  /** 0: may come in; else the status to answer with. */
  async refuses(request: Request, toBook: Place['toBook']): Promise<number> {
    const shown = shownBy(request)
    if ((this.known.get(shown) ?? 0) > Date.now()) return 0
    const { status } = await toBook(new Request(new URL('/api/session/check', request.url), { method: 'POST', headers: { 'x-access-key': shown } }))
    if (status !== 204) return status
    if (this.known.size > 1000) this.known.clear()
    this.known.set(shown, Date.now() + TRUST)
    return 0
  }
  /** Somebody signed out: asked again from now on. */
  forget = () => this.known.clear()
}
/** where a request comes from, as Cloudflare says it; others say it the same way */
export const IP = 'cf-connecting-ip'

/**
 * A server without a password lets everybody in. That is for trying things out on one's own computer, never
 * for one on the internet: under a real name it answers nothing until it has a password.
 */
export const openWithout = (host: string) => /^(localhost|.+\.localhost|.+\.local|\d+\.\d+\.\d+\.\d+|\[[0-9a-f:.]+\])$/i.test(host)
export const noPassword = () => new Response('This server has no password yet (ACCESS_KEY)', { status: 503, headers: { 'cache-control': 'no-store' } })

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

  // which server this is, to find it again at another address, and whether its version fits: nothing else
  if (path === '/api/who') return place.toBook(request)
  // whoever has another version would not understand the answers
  const other = refusal(request)
  if (other) return other
  // signing in, and new tokens: checks itself who that is, see sessions.ts
  if ((path === '/api/session' || path === '/api/session/renew' || path === '/api/invite') && request.method === 'POST') return place.toBook(request)
  if (path === '/api/invite/accept' && request.method === 'POST') {
    // a new password ends the sessions there were
    return place.toBook(request).finally(place.door.forget)
  }

  // everything from here on is only for those that are signed in
  const no = await place.door.refuses(request, place.toBook)
  if (no) return new Response('Unauthorized', { status: no })

  // which server this is, for those that are in
  if (path === '/api/sessions' || path === '/api/session/server') return place.toBook(request)
  if (path === '/api/accounts' && request.method === 'GET') return place.toBook(request)
  if (path === '/api/session/end' || path.startsWith('/api/accounts/')) return place.toBook(request).finally(place.door.forget)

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
