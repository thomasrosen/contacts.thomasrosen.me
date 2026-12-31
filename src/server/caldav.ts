import { requestedProps, response, unquote, xmlEsc } from './carddav'

/*
 * A minimal CalDAV server (RFC 4791, with RFC 6578 sync and the parts of RFC 6638 the iPhone needs
 * to offer attendees) for the Calendar and Reminders apps on the iPhone and the Mac: one calendar with
 * the events of the address book and one list with its tasks. The data lives in the address book's Durable Object (see CalStore,
 * implemented in iphone.ts); this file only speaks the protocol. What an event looks like as a
 * calendar file is in src/model/caldav.ts, for a task it is src/model/reminders.ts.
 *
 *   /.well-known/caldav (and older guesses)   → /caldav/principal/
 *   /caldav/principal/                        the signed-in person
 *   /caldav/personen/                         everybody, searched when attendees are added
 *   /caldav/kalender/termine/<id>.ics         one event
 *   /caldav/kalender/tasks/<id>.ics           one task
 *   /caldav/kalender/inbox/, outbox/          invitations: always empty; nothing is ever sent
 *
 * Learned with iOS 27: without /.well-known/caldav the account can't be added at all; attendees
 * need an e-mail address; the iPhone asks through the outbox whether they are free.
 */

export const CAL_ROOT = '/caldav/'
export const CAL_PRINCIPAL = CAL_ROOT + 'principal/'
const PEOPLE = CAL_ROOT + 'personen/'
const HOME = CAL_ROOT + 'kalender/'
/** What Calendar and Reminders show as a calendar or a list; which app gets it depends on the component. */
const COLLECTIONS = [
  { of: 'events', name: 'Termine', path: HOME + 'termine/', component: 'VEVENT', color: '#FF9500FF' },
  { of: 'tasks', name: 'Tasks', path: HOME + 'tasks/', component: 'VTODO', color: '#007AFFFF' },
] as const
type Collection = (typeof COLLECTIONS)[number]
const CALENDAR = COLLECTIONS[0].path
const INBOX = HOME + 'inbox/'
const OUTBOX = HOME + 'outbox/'
const syncPrefix = (c: Collection) => `https://contacts.thomasrosen.me/ns/${c.path.slice(HOME.length)}`
/** Where Apple devices look for the calendar when they only go by the server's name. */
export const CAL_FIND = /^\/(\.well-known\/caldav$|principals\/|calendar\/dav\/)/

const DAV = 'DAV:'
const CAL = 'urn:ietf:params:xml:ns:caldav'
const CS = 'http://calendarserver.org/ns/'
const APPLE = 'http://apple.com/ns/ical/'
const HEADERS = {
  DAV: '1, 3, calendar-access, calendar-auto-schedule, calendarserver-principal-property-search, calendarserver-principal-search',
  'cache-control': 'no-store',
}
const ALLOW = 'OPTIONS, GET, HEAD, PUT, DELETE, POST, PROPFIND, PROPPATCH, REPORT'
const XML = { 'content-type': 'application/xml; charset=utf-8' }
const MAX_FOUND = 30

export type CalPerson = { id: string; name: string; mail: string; /** also searched: nickname, further addresses */ more?: string }
export type FileRef = { id: string; etag: string; deleted: boolean }

/** The files of one collection. */
export interface CalFiles {
  /** changes counter: ctag and sync token */
  seq(): number
  /** what is there, or everything changed since */
  refs(since?: number): FileRef[]
  file(id: string): (FileRef & { ics: string }) | undefined
  put(id: string, body: string, ifMatch: string | null, ifNoneMatch: string | null): Promise<Response>
  remove(id: string): Promise<Response>
  /** the colour chosen on the device ("#FF9500FF") */
  color: { get(): string | undefined; set(v: string): void }
}

export interface CalStore {
  /** the signed-in person; mail: the address they signed in with */
  user: CalPerson
  people(): CalPerson[]
  events: CalFiles
  tasks: CalFiles
}

// ------------------------------------------------------------------ helpers

const key = (ns: string, name: string) => `${ns}|${name}`
const href = (h: string) => `<d:href>${xmlEsc(h)}</d:href>`
const decodeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')

const hrefOf = (c: Collection, id: string) => c.path + encodeURIComponent(id) + '.ics'
function idOf(c: Collection, path: string): string | null {
  if (!path.startsWith(c.path) || !path.endsWith('.ics')) return null
  try {
    return decodeURIComponent(path.slice(c.path.length, -4)) || null
  } catch {
    return null
  }
}

const multistatus = (responses: string[], extra = '') =>
  new Response(
    `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav" xmlns:cs="${CS}" xmlns:cal="${CAL}">${responses.join('')}${extra}</d:multistatus>`,
    { status: 207, headers: { ...XML, ...HEADERS } },
  )
const gone = (h: string) => `<d:response>${href(h)}<d:status>HTTP/1.1 404 Not Found</d:status></d:response>`

// ------------------------------------------------------------------ properties

function personProps(p: CalPerson, path: string) {
  const [first, ...rest] = p.name.split(' ')
  return new Map<string, string>([
    [key(DAV, 'resourcetype'), '<d:principal/><d:collection/>'],
    [key(DAV, 'displayname'), xmlEsc(p.name)],
    [key(DAV, 'principal-URL'), href(path)],
    [key(CAL, 'calendar-user-address-set'), href(`mailto:${p.mail}`) + href(path)],
    [key(CAL, 'calendar-user-type'), 'INDIVIDUAL'],
    [key(CS, 'email-address-set'), `<cs:email-address>${xmlEsc(p.mail)}</cs:email-address>`],
    [key(CS, 'first-name'), xmlEsc(first)],
    [key(CS, 'last-name'), xmlEsc(rest.join(' '))],
    [key(CS, 'record-type'), 'users'],
  ])
}

function collectionProps(path: string, store: CalStore) {
  const collection = COLLECTIONS.find((c) => c.path === path)
  const m = path === CAL_PRINCIPAL ? personProps(store.user, CAL_PRINCIPAL) : new Map([[key(DAV, 'resourcetype'), '<d:collection/>']])
  const privilege = (names: string[]) => names.map((n) => `<d:privilege><${n}/></d:privilege>`).join('')
  const reports = (names: string[]) => names.map((n) => `<d:supported-report><d:report><${n}/></d:report></d:supported-report>`).join('')
  m.set(key(DAV, 'current-user-principal'), href(CAL_PRINCIPAL))
  m.set(key(DAV, 'principal-URL'), href(CAL_PRINCIPAL))
  m.set(key(DAV, 'owner'), href(CAL_PRINCIPAL))
  m.set(key(DAV, 'principal-collection-set'), href(PEOPLE))
  m.set(key(DAV, 'supported-report-set'), reports(['d:principal-property-search', 'd:principal-search-property-set', 'cs:calendarserver-principal-search']))
  m.set(key(DAV, 'current-user-privilege-set'), privilege(['d:all', 'd:read', 'd:write', 'd:write-content', 'd:write-properties', 'd:bind', 'd:unbind', 'd:read-current-user-privilege-set']))
  m.set(key(CAL, 'calendar-home-set'), href(HOME))
  m.set(key(CAL, 'schedule-inbox-URL'), href(INBOX))
  m.set(key(CAL, 'schedule-outbox-URL'), href(OUTBOX))
  if (path === INBOX) {
    m.set(key(DAV, 'resourcetype'), '<d:collection/><cal:schedule-inbox/>')
    m.set(key(CAL, 'schedule-default-calendar-URL'), href(CALENDAR))
    m.set(key(CS, 'getctag'), '0')
  } else if (path === OUTBOX) {
    m.set(key(DAV, 'resourcetype'), '<d:collection/><cal:schedule-outbox/>')
    m.set(key(DAV, 'current-user-privilege-set'), privilege(['d:all', 'd:read', 'cal:schedule-send', 'cal:schedule-send-invite', 'cal:schedule-send-reply', 'cal:schedule-send-freebusy']))
  } else if (collection) {
    const { name, component, of } = collection, files = store[of]
    m.set(key(DAV, 'resourcetype'), '<d:collection/><cal:calendar/>')
    m.set(key(DAV, 'displayname'), name)
    m.set(key(APPLE, 'calendar-color'), files.color.get() ?? collection.color)
    m.set(key(CAL, 'supported-calendar-component-set'), `<cal:comp name="${component}"/>`)
    m.set(key(CAL, 'schedule-calendar-transp'), '<cal:transparent/>')
    m.set(key(CS, 'getctag'), String(files.seq()))
    m.set(key(DAV, 'sync-token'), syncPrefix(collection) + files.seq())
    m.set(key(DAV, 'supported-report-set'), reports(['cal:calendar-query', 'cal:calendar-multiget', 'd:sync-collection']))
  }
  return m
}

function fileProps(c: Collection, files: CalFiles, ref: FileRef, withData: boolean) {
  const m = new Map<string, string>([
    [key(DAV, 'resourcetype'), ''],
    [key(DAV, 'getetag'), `&quot;${ref.etag}&quot;`],
    [key(CAL, 'schedule-tag'), `&quot;${ref.etag}&quot;`],
    [key(DAV, 'getcontenttype'), `text/calendar; charset=utf-8; component=${c.component}`],
    [key(DAV, 'current-user-privilege-set'), '<d:privilege><d:all/></d:privilege>'],
  ])
  if (withData) m.set(key(CAL, 'calendar-data'), xmlEsc(files.file(ref.id)?.ics ?? ''))
  return m
}

// ------------------------------------------------------------------ requests

export async function handleCalDav(request: Request, store: CalStore): Promise<Response> {
  const url = new URL(request.url)
  const method = request.method.toUpperCase()
  const path = url.pathname.endsWith('/') || url.pathname.endsWith('.ics') ? url.pathname : url.pathname + '/'
  const notAllowed = () => new Response('Method not allowed', { status: 405, headers: { ...HEADERS, Allow: ALLOW } })
  if (method === 'OPTIONS') return new Response(null, { headers: { ...HEADERS, Allow: ALLOW } })
  const body = await request.text()
  const wanted = requestedProps(body)
  const withData = !!wanted?.some((p) => p.ns === CAL && p.name === 'calendar-data')
  const collection = COLLECTIONS.find((c) => path.startsWith(c.path))
  const one = (c: Collection) => (ref: FileRef) => response(hrefOf(c, ref.id), fileProps(c, store[c.of], ref, withData), wanted)

  const id = collection ? idOf(collection, path) : null
  if (collection && id !== null) {
    const files = store[collection.of]
    if (method === 'PUT') return files.put(id, body, unquote(request.headers.get('If-Match')) ?? unquote(request.headers.get('If-Schedule-Tag-Match')), request.headers.get('If-None-Match'))
    if (method === 'DELETE') return files.remove(id)
    const file = files.file(id)
    if (method === 'GET' || method === 'HEAD') {
      if (!file) return new Response('Not found', { status: 404 })
      const headers = { ...HEADERS, 'content-type': 'text/calendar; charset=utf-8', ETag: `"${file.etag}"`, 'Schedule-Tag': `"${file.etag}"` }
      return new Response(method === 'HEAD' ? null : file.ics, { headers })
    }
    if (method === 'PROPFIND') return file ? multistatus([one(collection)(file)]) : new Response('Not found', { status: 404 })
    return notAllowed()
  }

  if (method === 'REPORT' && /<(?:[\w.-]+:)?principal-search-property-set[\s>/]/.test(body)) {
    return new Response(
      `<?xml version="1.0" encoding="utf-8"?>\n<d:principal-search-property-set xmlns:d="DAV:" xmlns:cs="${CS}"><d:principal-search-property><d:prop><d:displayname/></d:prop><d:description xml:lang="de">Name</d:description></d:principal-search-property><d:principal-search-property><d:prop><cs:email-address-set/></d:prop><d:description xml:lang="de">E-Mail</d:description></d:principal-search-property></d:principal-search-property-set>`,
      { headers: { ...XML, ...HEADERS } },
    )
  }
  // adding attendees: people of the address book, also those without an e-mail address
  if (method === 'REPORT' && /(principal-property-search|principal-search|calendar-user-search)[\s>]/.test(body)) {
    const words = [...body.matchAll(/<(?:[\w.-]+:)?(?:search-token|match)(?:\s[^>]*)?>([^<]+)</g)].map((m) => decodeXml(m[1]).trim().toLowerCase()).filter(Boolean)
    const every = /search-token/.test(body)
    const hit = (p: CalPerson) => {
      const text = `${p.name} ${p.mail} ${p.more ?? ''}`.toLowerCase()
      return every ? words.every((w) => text.includes(w)) : words.some((w) => text.includes(w))
    }
    // the properties asked for stand after the search conditions, which have <prop> elements of their own
    const asked = requestedProps(body.replace(/<(?:[\w.-]+:)?property-search>[\s\S]*?<\/(?:[\w.-]+:)?property-search>/g, ''))
    const found = words.length ? store.people().filter(hit).slice(0, MAX_FOUND) : []
    return multistatus(found.map((p) => response(PEOPLE + p.id + '/', personProps(p, PEOPLE + p.id + '/'), asked)))
  }
  if (path.startsWith(PEOPLE) && path !== PEOPLE) {
    if (method !== 'PROPFIND') return notAllowed()
    const p = store.people().find((x) => `${PEOPLE}${x.id}/` === path)
    return p ? multistatus([response(path, personProps(p, path), wanted)]) : new Response('Not found', { status: 404 })
  }

  if (![CAL_ROOT, CAL_PRINCIPAL, PEOPLE, HOME, INBOX, OUTBOX, ...COLLECTIONS.map((c) => c.path)].includes(path)) return new Response('Not found', { status: 404 })

  if (method === 'PROPFIND') {
    const props = (p: string) => response(p, collectionProps(p, store), wanted)
    const out = [props(path)]
    if (request.headers.get('Depth') !== '0') {
      if (path === HOME) out.push(...COLLECTIONS.map((c) => props(c.path)), props(INBOX), props(OUTBOX))
      if (collection) out.push(...store[collection.of].refs().map(one(collection)))
    }
    return multistatus(out)
  }
  if (method === 'PROPPATCH') {
    // the colour is kept; order, default alarms … are accepted and stay on the device
    const color = /<(?:[\w.-]+:)?calendar-color[^>]*>\s*(#[0-9a-fA-F]{6}(?:[0-9a-fA-F]{2})?)\s*</.exec(body)?.[1]
    if (collection && color) store[collection.of].color.set(color)
    return multistatus([response(path, new Map((wanted ?? []).map((p) => [key(p.ns, p.name), ''])), wanted)])
  }

  if (method === 'REPORT' && collection) {
    const files = store[collection.of], prefix = syncPrefix(collection)
    if (/sync-collection/.test(body)) {
      const token = /<(?:[\w.-]+:)?sync-token[^>]*>([^<]*)</.exec(body)?.[1]?.trim() ?? ''
      const since = token.startsWith(prefix) ? Number(token.slice(prefix.length)) : token ? NaN : 0
      if (!Number.isInteger(since) || since < 0 || since > files.seq())
        return new Response(`<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:"><d:valid-sync-token/></d:error>`, { status: 403, headers: XML })
      return multistatus(
        (token ? files.refs(since) : files.refs()).map((x) => (x.deleted ? gone(hrefOf(collection, x.id)) : one(collection)(x))),
        `<d:sync-token>${prefix}${files.seq()}</d:sync-token>`,
      )
    }
    if (/calendar-multiget/.test(body)) {
      const refs = new Map(files.refs().map((x) => [x.id, x]))
      const hrefs = [...body.matchAll(/<(?:[\w.-]+:)?href[^>]*>([^<]*)</g)].map((m) => decodeXml(m[1]).trim())
      return multistatus(
        hrefs.map((h) => {
          const ref = refs.get(idOf(collection, new URL(h, url).pathname) ?? '')
          return ref ? one(collection)(ref) : gone(h)
        }),
      )
    }
    // calendar-query: everything matches, whatever the filter (enough for the clients in use)
    return multistatus(files.refs().map(one(collection)))
  }
  if (method === 'REPORT') return multistatus([])
  if (method === 'POST' && path === OUTBOX) return outbox(body)
  if (method === 'GET') return new Response('CalDAV: Termine', { headers: { 'content-type': 'text/plain; charset=utf-8' } })
  // no further calendars
  return method === 'MKCALENDAR' ? new Response('Not allowed', { status: 403, headers: HEADERS }) : notAllowed()
}

/** "Is this person free?": always yes. An invitation sent this way is only said to be delivered. */
function outbox(body: string) {
  const lines = body.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean)
  const line = (name: string) => lines.find((l) => l.startsWith(name)) ?? ''
  // 'ATTENDEE;CN="A: B":mailto:x' → "mailto:x" (a colon in quotes doesn't count)
  const address = (l: string) => /^(?:"[^"]*"|[^":])*:(.*)$/.exec(l)?.[1] ?? ''
  const answers = lines
    .filter((l) => /^ATTENDEE[;:]/.test(l))
    .map((l) => {
      const reply = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//contacts.thomasrosen.me//Termine//DE', 'METHOD:REPLY', 'BEGIN:VFREEBUSY', line('UID'), line('DTSTAMP'), line('DTSTART'), line('DTEND'), line('ORGANIZER'), l, 'END:VFREEBUSY', 'END:VCALENDAR']
      const free = /BEGIN:VFREEBUSY/.test(body) ? `<cal:calendar-data>${xmlEsc(reply.filter(Boolean).join('\r\n') + '\r\n')}</cal:calendar-data>` : ''
      return `<cal:response><cal:recipient>${href(address(l))}</cal:recipient><cal:request-status>2.0;Success</cal:request-status>${free}</cal:response>`
    })
  return new Response(`<?xml version="1.0" encoding="utf-8"?>\n<cal:schedule-response xmlns:d="DAV:" xmlns:cal="${CAL}">${answers.join('')}</cal:schedule-response>`, { headers: { ...XML, ...HEADERS } })
}
