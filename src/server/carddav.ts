/*
 * A minimal CardDAV server (RFC 6352, with RFC 6578 sync) for the Contacts app on the iPhone and
 * the Mac: one user, one address book. The data lives in the address book's Durable Object
 * (see DavStore, implemented in index.ts); this file only speaks the protocol.
 *
 *   /.well-known/carddav           → /dav/
 *   /dav/                          root
 *   /dav/principal/                the signed-in person
 *   /dav/books/                    address book home
 *   /dav/books/kontakte/           the address book (people and organisations)
 *   /dav/books/kontakte/<id>.vcf   one contact (vCard 3.0)
 */

export const DAV_ROOT = '/dav/'
const PRINCIPAL = '/dav/principal/'
const HOME = '/dav/books/'
export const BOOK = '/dav/books/kontakte/'
const SYNC_PREFIX = 'https://contacts.thomasrosen.me/ns/sync/'

const NS_DAV = 'DAV:'
const NS_CARD = 'urn:ietf:params:xml:ns:carddav'
const NS_CS = 'http://calendarserver.org/ns/'
const NS_APPLE = 'http://apple.com/ns/ical/'

export type CardRef = { id: string; etag: string }
export type CardChange = CardRef & { deleted: boolean }

export interface DavStore {
  /** name of the signed-in person */
  userName: string
  /** changes counter: ctag and sync token */
  seq(): number
  cards(): CardRef[]
  changes(since: number): CardChange[]
  /** the full vCard (with photo) of a live contact */
  card(id: string): (CardRef & { vcard: string }) | undefined
  put(id: string, body: string, ifMatch: string | null, ifNoneMatch: string | null): Promise<Response>
  remove(id: string, ifMatch: string | null): Promise<Response>
}

// ------------------------------------------------------------------ helpers

export const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const quote = (etag: string) => `"${etag}"`
export const unquote = (etag: string | null) => etag?.trim().replace(/^W\//, '').replace(/^"|"$/g, '') ?? null

export const cardHref = (id: string) => BOOK + encodeURIComponent(id) + '.vcf'
export function idFromHref(href: string): string | null {
  let path = href
  try {
    path = new URL(href, 'https://x').pathname
  } catch {
    /* keep */
  }
  if (!path.startsWith(BOOK)) return null
  const rest = path.slice(BOOK.length)
  if (!rest.endsWith('.vcf') || rest.includes('/')) return null
  try {
    return decodeURIComponent(rest.slice(0, -4)) || null
  } catch {
    return null
  }
}

const DAV_HEADERS = { DAV: '1, 3, addressbook, extended-mkcol', 'MS-Author-Via': 'DAV' }
const ALLOW = 'OPTIONS, GET, HEAD, PUT, DELETE, PROPFIND, REPORT'

function multistatus(responses: string[], extra = '') {
  const body =
    `<?xml version="1.0" encoding="utf-8"?>\n` +
    `<d:multistatus xmlns:d="DAV:" xmlns:card="${NS_CARD}" xmlns:cs="${NS_CS}">` +
    responses.join('') +
    extra +
    `</d:multistatus>`
  return new Response(body, { status: 207, headers: { 'content-type': 'application/xml; charset=utf-8', ...DAV_HEADERS } })
}

export type PropName = { ns: string; name: string }
const propKey = (p: PropName) => `${p.ns}|${p.name}`

/** The element names inside the first <prop> of a request body (namespace-resolved, roughly). */
export function requestedProps(body: string): PropName[] | null {
  const prefixes = new Map<string, string>()
  for (const m of body.matchAll(/xmlns(?::([\w.-]+))?\s*=\s*["']([^"']*)["']/g)) prefixes.set(m[1] ?? '', m[2])
  const prop = /<(?:[\w.-]+:)?prop(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w.-]+:)?prop\s*>/.exec(body)
  if (!prop) return null
  const out: PropName[] = []
  for (const m of prop[1].matchAll(/<(?:([\w.-]+):)?([\w.-]+)[^>]*?\/?>/g)) {
    if (m[0].startsWith('</')) continue
    const inner = /xmlns\s*=\s*["']([^"']*)["']/.exec(m[0])?.[1]
    out.push({ ns: inner ?? prefixes.get(m[1] ?? '') ?? NS_DAV, name: m[2] })
  }
  // only the top level of <prop> counts (address-data may hold children)
  return out.filter((p, i) => !(p.name === 'prop' && i > 0))
}

function propXml(p: PropName, value: string | null) {
  const tag = (prefix: string) => (value === null || value === '' ? `<${prefix}${p.name}/>` : `<${prefix}${p.name}>${value}</${prefix}${p.name}>`)
  if (p.ns === NS_DAV) return tag('d:')
  if (p.ns === NS_CARD) return tag('card:')
  if (p.ns === NS_CS) return tag('cs:')
  return value === null || value === '' ? `<x:${p.name} xmlns:x="${xmlEsc(p.ns)}"/>` : `<x:${p.name} xmlns:x="${xmlEsc(p.ns)}">${value}</x:${p.name}>`
}

/** One <response>: found props with 200, the rest with 404. */
export function response(href: string, available: Map<string, string>, wanted: PropName[] | null) {
  const list = wanted ?? [...available.keys()].map((k) => ({ ns: k.split('|')[0], name: k.split('|')[1] }))
  const ok: string[] = []
  const missing: string[] = []
  for (const p of list) {
    const v = available.get(propKey(p))
    if (v === undefined) missing.push(propXml(p, null))
    else ok.push(propXml(p, v))
  }
  let out = `<d:response><d:href>${xmlEsc(href)}</d:href>`
  if (ok.length) out += `<d:propstat><d:prop>${ok.join('')}</d:prop><d:status>HTTP/1.1 200 OK</d:status></d:propstat>`
  if (missing.length) out += `<d:propstat><d:prop>${missing.join('')}</d:prop><d:status>HTTP/1.1 404 Not Found</d:status></d:propstat>`
  return out + `</d:response>`
}

const k = (ns: string, name: string) => `${ns}|${name}`

function commonProps(store: DavStore) {
  return new Map<string, string>([
    [k(NS_DAV, 'current-user-principal'), `<d:href>${PRINCIPAL}</d:href>`],
    [k(NS_DAV, 'principal-URL'), `<d:href>${PRINCIPAL}</d:href>`],
    [k(NS_DAV, 'owner'), `<d:href>${PRINCIPAL}</d:href>`],
    [k(NS_CARD, 'addressbook-home-set'), `<d:href>${HOME}</d:href>`],
    [k(NS_DAV, 'supported-report-set'), ''],
    [
      k(NS_DAV, 'current-user-privilege-set'),
      ['read', 'write', 'write-content', 'write-properties', 'bind', 'unbind', 'read-current-user-privilege-set'].map((p) => `<d:privilege><d:${p}/></d:privilege>`).join(''),
    ],
    [k(NS_DAV, 'displayname'), xmlEsc(store.userName)],
  ])
}

function collectionProps(store: DavStore, path: string) {
  const props = commonProps(store)
  if (path === PRINCIPAL) {
    props.set(k(NS_DAV, 'resourcetype'), '<d:principal/><d:collection/>')
    props.set(k(NS_CARD, 'principal-address'), '')
  } else if (path === BOOK) {
    props.set(k(NS_DAV, 'resourcetype'), '<d:collection/><card:addressbook/>')
    props.set(k(NS_DAV, 'displayname'), 'Kontakte')
    props.set(k(NS_CARD, 'addressbook-description'), 'Kontakte aus contacts.thomasrosen.me')
    props.set(k(NS_CS, 'getctag'), String(store.seq()))
    props.set(k(NS_DAV, 'sync-token'), SYNC_PREFIX + store.seq())
    props.set(k(NS_CARD, 'supported-address-data'), '<card:address-data-type content-type="text/vcard" version="3.0"/>')
    props.set(k(NS_CARD, 'max-resource-size'), '2000000')
    props.set(
      k(NS_DAV, 'supported-report-set'),
      ['<card:addressbook-multiget/>', '<card:addressbook-query/>', '<d:sync-collection/>'].map((r) => `<d:supported-report><d:report>${r}</d:report></d:supported-report>`).join(''),
    )
    props.set(k(NS_APPLE, 'calendar-color'), '#2563eb')
  } else props.set(k(NS_DAV, 'resourcetype'), '<d:collection/>')
  return props
}

function cardProps(store: DavStore, ref: CardRef, withData: boolean) {
  const props = commonProps(store)
  props.delete(k(NS_DAV, 'displayname'))
  props.set(k(NS_DAV, 'resourcetype'), '')
  props.set(k(NS_DAV, 'getetag'), xmlEsc(quote(ref.etag)))
  props.set(k(NS_DAV, 'getcontenttype'), 'text/vcard; charset=utf-8')
  if (withData) {
    const card = store.card(ref.id)
    if (card) props.set(k(NS_CARD, 'address-data'), xmlEsc(card.vcard))
  }
  return props
}

const wantsData = (wanted: PropName[] | null) => !!wanted?.some((p) => p.ns === NS_CARD && p.name === 'address-data')

// ------------------------------------------------------------------ requests

const normalizePath = (p: string) => (p.endsWith('/') || p.endsWith('.vcf') ? p : p + '/')

export async function handleDav(request: Request, store: DavStore): Promise<Response> {
  const url = new URL(request.url)
  const path = normalizePath(url.pathname)
  const method = request.method.toUpperCase()

  if (method === 'OPTIONS') return new Response(null, { status: 200, headers: { ...DAV_HEADERS, Allow: ALLOW } })

  const id = idFromHref(path)
  if (id !== null) {
    if (method === 'GET' || method === 'HEAD') {
      const card = store.card(id)
      if (!card) return new Response('Not found', { status: 404 })
      return new Response(method === 'HEAD' ? null : card.vcard, { headers: { 'content-type': 'text/vcard; charset=utf-8', ETag: quote(card.etag) } })
    }
    if (method === 'PUT') return store.put(id, await request.text(), unquote(request.headers.get('If-Match')), request.headers.get('If-None-Match'))
    if (method === 'DELETE') return store.remove(id, unquote(request.headers.get('If-Match')))
    if (method === 'PROPFIND') {
      const ref = store.cards().find((c) => c.id === id)
      if (!ref) return new Response('Not found', { status: 404 })
      const wanted = requestedProps(await request.text())
      return multistatus([response(cardHref(id), cardProps(store, ref, wantsData(wanted)), wanted)])
    }
    return new Response('Method not allowed', { status: 405, headers: { Allow: ALLOW } })
  }

  const known = [DAV_ROOT, PRINCIPAL, HOME, BOOK]
  if (!known.includes(path)) return new Response('Not found', { status: 404 })

  if (method === 'PROPFIND') {
    const wanted = requestedProps(await request.text())
    const depth = request.headers.get('Depth') ?? '1'
    const out = [response(path, collectionProps(store, path), wanted)]
    if (depth !== '0') {
      if (path === DAV_ROOT) out.push(response(PRINCIPAL, collectionProps(store, PRINCIPAL), wanted), response(HOME, collectionProps(store, HOME), wanted))
      if (path === HOME) out.push(response(BOOK, collectionProps(store, BOOK), wanted))
      if (path === BOOK) for (const ref of store.cards()) out.push(response(cardHref(ref.id), cardProps(store, ref, wantsData(wanted)), wanted))
    }
    return multistatus(out)
  }

  if (method === 'REPORT' && path === BOOK) {
    const body = await request.text()
    const wanted = requestedProps(body)
    const data = wantsData(wanted)
    if (/sync-collection/.test(body)) {
      const token = /<(?:[\w.-]+:)?sync-token[^>]*>([^<]*)</.exec(body)?.[1]?.trim() ?? ''
      let since = 0
      if (token) {
        const n = token.startsWith(SYNC_PREFIX) ? Number(token.slice(SYNC_PREFIX.length)) : NaN
        if (!Number.isInteger(n) || n < 0 || n > store.seq()) {
          return new Response(`<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:"><d:valid-sync-token/></d:error>`, {
            status: 403,
            headers: { 'content-type': 'application/xml; charset=utf-8' },
          })
        }
        since = n
      }
      const out: string[] = []
      for (const c of since ? store.changes(since) : store.cards().map((r) => ({ ...r, deleted: false }))) {
        if (c.deleted) out.push(`<d:response><d:href>${xmlEsc(cardHref(c.id))}</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>`)
        else out.push(response(cardHref(c.id), cardProps(store, c, data), wanted))
      }
      return multistatus(out, `<d:sync-token>${SYNC_PREFIX}${store.seq()}</d:sync-token>`)
    }
    if (/addressbook-multiget/.test(body)) {
      const refs = new Map(store.cards().map((r) => [r.id, r]))
      const out: string[] = []
      for (const m of body.matchAll(/<(?:[\w.-]+:)?href[^>]*>([^<]*)</g)) {
        const href = m[1].trim().replace(/&amp;/g, '&')
        const cid = idFromHref(href)
        const ref = cid !== null ? refs.get(cid) : undefined
        if (!ref) out.push(`<d:response><d:href>${xmlEsc(href)}</d:href><d:status>HTTP/1.1 404 Not Found</d:status></d:response>`)
        else out.push(response(cardHref(ref.id), cardProps(store, ref, data), wanted))
      }
      return multistatus(out)
    }
    if (/addressbook-query/.test(body)) {
      // filters are ignored: every card matches (enough for the clients in use)
      return multistatus(store.cards().map((ref) => response(cardHref(ref.id), cardProps(store, ref, data), wanted)))
    }
    return new Response('Unsupported report', { status: 403 })
  }

  if (method === 'GET') return new Response('CardDAV: Kontakte', { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  return new Response('Method not allowed', { status: 405, headers: { Allow: ALLOW } })
}

// ------------------------------------------------------------------ sign-in (HTTP Basic)

export function basicAuth(request: Request): { user: string; password: string } | null {
  const h = request.headers.get('Authorization')
  const m = h && /^Basic\s+(.+)$/i.exec(h)
  if (!m) return null
  try {
    const raw = new TextDecoder().decode(Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)))
    const i = raw.indexOf(':')
    return i < 0 ? null : { user: raw.slice(0, i), password: raw.slice(i + 1) }
  } catch {
    return null
  }
}

export const unauthorized = () =>
  new Response('Unauthorized', { status: 401, headers: { 'WWW-Authenticate': 'Basic realm="Kontakte", charset="UTF-8"' } })

/** A short stable hash (etags). */
export function hash(s: string) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i)
    h1 = Math.imul(h1 ^ ch, 2654435761)
    h2 = Math.imul(h2 ^ ch, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0')
}
