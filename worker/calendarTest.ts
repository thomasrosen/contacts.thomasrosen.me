/*
 * TEMPORARY: a throwaway calendar (CalDAV) to find out what Apple's Calendar app does when people
 * are invited, before events become part of the app. It has nothing to do with the address book's
 * data: events are kept as they arrive in tables of their own, contacts are only read (for the
 * attendee search), and nothing is ever sent to anybody.
 *
 * Everything is under /api/kalender-test/ (open it in the browser: setup, test list, log).
 * To remove it: delete this file, the lines marked "calendar test" in index.ts and the paths for
 * CALTEST_FIND in wrangler.jsonc, and drop the
 * tables caltest_events and caltest_log (the button „Alles löschen“ drops them, too).
 */
import { hash, requestedProps, response, unquote, xmlEsc } from './carddav'

export const CALTEST_ROOT = '/api/kalender-test/'
export const CALTEST_PROFILE = CALTEST_ROOT + 'profil.mobileconfig'
const PRINCIPAL = CALTEST_ROOT + 'principal/'
const PEOPLE = CALTEST_ROOT + 'personen/'
const HOME = CALTEST_ROOT + 'kalender/'
const CALENDAR = HOME + 'test/'
const INBOX = HOME + 'inbox/'
const OUTBOX = HOME + 'outbox/'
const SYNC_PREFIX = 'https://contacts.thomasrosen.me/ns/caltest/'
/**
 * Stand-in address for people without one, "vorname.nachname+<id>@…": only there to recognise the
 * person again. This name has no mailboxes, so nothing sent to it arrives anywhere.
 */
const NO_MAIL = '@contacts.thomasrosen.me'
const LETTERS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }
const standIn = (p: TestPerson) => {
  const name = p.name
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => LETTERS[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .slice(0, 26) // the part before the @ has room for 64 characters, 37 of them are "+" and the id
    .replace(/^\.+|\.+$/g, '')
  return `${name || 'person'}+${p.id}${NO_MAIL}`
}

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

export type TestPerson = { id: string; name: string; email?: string }
type EventRow = { id: string; etag: string; ics: string; seq: number; deleted: number }

/** Where Apple devices look for the calendar when they only go by the server's name. */
export const CALTEST_FIND = /^\/(\.well-known\/caldav|principals\/|calendar\/dav\/)/
export function calendarTestFind(sql: SqlStorage, request: Request) {
  calendarTestLog(sql, request, '301')
  return new Response(null, { status: 301, headers: { Location: PRINCIPAL, 'cache-control': 'no-store' } })
}

/** One line in the log on the page; also for requests that never got past the sign-in. */
export function calendarTestLog(sql: SqlStorage, request: Request, result: string, body = '', answer = '') {
  sql.exec(`CREATE TABLE IF NOT EXISTS caltest_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, line TEXT NOT NULL, body TEXT NOT NULL, answer TEXT NOT NULL)`)
  const line = `${request.method} ${new URL(request.url).pathname.slice(0, 200)} → ${result} · ${(request.headers.get('User-Agent') ?? '').slice(0, 200)}`
  sql.exec('INSERT INTO caltest_log (at, line, body, answer) VALUES (?, ?, ?, ?)', Date.now(), line, body.slice(0, 20000), answer.slice(0, 4000))
  sql.exec('DELETE FROM caltest_log WHERE id <= (SELECT MAX(id) FROM caltest_log) - 2000')
}

export async function calendarTest(request: Request, sql: SqlStorage, user: TestPerson, people: () => Promise<TestPerson[]>): Promise<Response> {
  sql.exec(`CREATE TABLE IF NOT EXISTS caltest_events (id TEXT PRIMARY KEY, etag TEXT NOT NULL, ics TEXT NOT NULL, seq INTEGER NOT NULL, deleted INTEGER NOT NULL DEFAULT 0)`)
  sql.exec(`CREATE TABLE IF NOT EXISTS caltest_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, line TEXT NOT NULL, body TEXT NOT NULL, answer TEXT NOT NULL)`)
  const url = new URL(request.url)
  const body = await request.text()

  // the page in the browser
  if (url.pathname === CALTEST_ROOT && request.method === 'GET') return page(sql, user)
  if (url.pathname === CALTEST_ROOT + 'loeschen' && request.method === 'POST') {
    if (request.headers.get('Origin') !== url.origin) return new Response('Forbidden', { status: 403 })
    sql.exec('DROP TABLE caltest_events')
    sql.exec('DROP TABLE caltest_log')
    return new Response(null, { status: 303, headers: { Location: CALTEST_ROOT } })
  }

  const res = await dav(request, url, body, sql, user, people)
  calendarTestLog(sql, request, String(res.status), body, res.body ? await res.clone().text() : '')
  return res
}

// ------------------------------------------------------------------ CalDAV

const key = (ns: string, name: string) => `${ns}|${name}`
const href = (h: string) => `<d:href>${xmlEsc(h)}</d:href>`
const mailOf = (p: TestPerson) => p.email || standIn(p)
const mailto = (p: TestPerson) => `mailto:${mailOf(p)}`

const multistatus = (responses: string[], extra = '') =>
  new Response(
    `<?xml version="1.0" encoding="utf-8"?>\n<d:multistatus xmlns:d="DAV:" xmlns:card="urn:ietf:params:xml:ns:carddav" xmlns:cs="${CS}" xmlns:cal="${CAL}">${responses.join('')}${extra}</d:multistatus>`,
    { status: 207, headers: { ...XML, ...HEADERS } },
  )

function personProps(p: TestPerson, path: string) {
  const [first, ...rest] = p.name.split(' ')
  return new Map<string, string>([
    [key(DAV, 'resourcetype'), '<d:principal/><d:collection/>'],
    [key(DAV, 'displayname'), xmlEsc(p.name)],
    [key(DAV, 'principal-URL'), href(path)],
    [key(CAL, 'calendar-user-address-set'), href(mailto(p)) + href(path)],
    [key(CAL, 'calendar-user-type'), 'INDIVIDUAL'],
    [key(CS, 'email-address-set'), `<cs:email-address>${xmlEsc(mailOf(p))}</cs:email-address>`],
    [key(CS, 'first-name'), xmlEsc(first)],
    [key(CS, 'last-name'), xmlEsc(rest.join(' '))],
    [key(CS, 'record-type'), 'users'],
  ])
}

function collectionProps(path: string, user: TestPerson, seq: number) {
  const m = path === PRINCIPAL ? personProps(user, PRINCIPAL) : new Map([[key(DAV, 'resourcetype'), '<d:collection/>']])
  const privilege = (names: string[]) => names.map((n) => `<d:privilege><${n}/></d:privilege>`).join('')
  const reports = (names: string[]) => names.map((n) => `<d:supported-report><d:report><${n}/></d:report></d:supported-report>`).join('')
  m.set(key(DAV, 'current-user-principal'), href(PRINCIPAL))
  m.set(key(DAV, 'principal-URL'), href(PRINCIPAL))
  m.set(key(DAV, 'owner'), href(PRINCIPAL))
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
  } else if (path === CALENDAR) {
    m.set(key(DAV, 'resourcetype'), '<d:collection/><cal:calendar/>')
    m.set(key(DAV, 'displayname'), 'Testkalender')
    m.set(key(APPLE, 'calendar-color'), '#FF9500FF')
    m.set(key(CAL, 'supported-calendar-component-set'), '<cal:comp name="VEVENT"/>')
    m.set(key(CAL, 'schedule-calendar-transp'), '<cal:transparent/>')
    m.set(key(CS, 'getctag'), String(seq))
    m.set(key(DAV, 'sync-token'), SYNC_PREFIX + seq)
    m.set(key(DAV, 'supported-report-set'), reports(['cal:calendar-query', 'cal:calendar-multiget', 'd:sync-collection']))
  }
  return m
}

const eventHref = (id: string) => CALENDAR + encodeURIComponent(id) + '.ics'
function eventProps(e: EventRow) {
  return new Map<string, string>([
    [key(DAV, 'resourcetype'), ''],
    [key(DAV, 'getetag'), `&quot;${e.etag}&quot;`],
    [key(CAL, 'schedule-tag'), `&quot;${e.etag}&quot;`],
    [key(DAV, 'getcontenttype'), 'text/calendar; charset=utf-8; component=VEVENT'],
    [key(DAV, 'current-user-privilege-set'), '<d:privilege><d:all/></d:privilege>'],
    [key(CAL, 'calendar-data'), xmlEsc(e.ics)],
  ])
}

async function dav(request: Request, url: URL, body: string, sql: SqlStorage, user: TestPerson, people: () => Promise<TestPerson[]>): Promise<Response> {
  const method = request.method
  const path = url.pathname.endsWith('/') || url.pathname.endsWith('.ics') ? url.pathname : url.pathname + '/'
  const seq = () => sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM caltest_events').one().n
  const live = () => sql.exec<EventRow>('SELECT * FROM caltest_events WHERE deleted = 0').toArray()
  const rowOf = (id: string) => sql.exec<EventRow>('SELECT * FROM caltest_events WHERE id = ?', id).toArray()[0]
  if (method === 'OPTIONS') return new Response(null, { headers: { ...HEADERS, Allow: ALLOW } })

  // one event
  if (path.startsWith(CALENDAR) && path.endsWith('.ics')) {
    const id = decodeURIComponent(path.slice(CALENDAR.length, -4))
    const row = rowOf(id)
    if (method === 'GET' || method === 'HEAD') {
      if (!row || row.deleted) return new Response('Not found', { status: 404 })
      return new Response(method === 'HEAD' ? null : row.ics, { headers: { ...HEADERS, 'content-type': 'text/calendar; charset=utf-8', ETag: `"${row.etag}"`, 'Schedule-Tag': `"${row.etag}"` } })
    }
    if (method === 'PUT') {
      const match = unquote(request.headers.get('If-Match')) ?? unquote(request.headers.get('If-Schedule-Tag-Match'))
      if ((match && match !== row?.etag) || (row && !row.deleted && request.headers.get('If-None-Match')?.trim() === '*')) return new Response('Changed', { status: 412 })
      if (!/BEGIN:VCALENDAR/.test(body) || body.length > 500_000) return new Response('Invalid calendar', { status: 400 })
      const etag = hash(body)
      sql.exec('INSERT INTO caltest_events (id, etag, ics, seq, deleted) VALUES (?, ?, ?, ?, 0) ON CONFLICT(id) DO UPDATE SET etag = excluded.etag, ics = excluded.ics, seq = excluded.seq, deleted = 0', id, etag, body, seq() + 1)
      return new Response(null, { status: row && !row.deleted ? 204 : 201, headers: { ...HEADERS, ETag: `"${etag}"`, 'Schedule-Tag': `"${etag}"` } })
    }
    if (method === 'DELETE') {
      if (!row || row.deleted) return new Response('Not found', { status: 404 })
      // ignored, like contacts: counts as changed (new etag, too), so it comes back with the next sync
      sql.exec('UPDATE caltest_events SET seq = ?, etag = ? WHERE id = ?', seq() + 1, hash(row.ics + (seq() + 1)), id)
      return new Response(null, { status: 204, headers: HEADERS })
    }
    if (method === 'PROPFIND') return row && !row.deleted ? multistatus([response(path, eventProps(row), requestedProps(body))]) : new Response('Not found', { status: 404 })
    return new Response('Method not allowed', { status: 405, headers: { ...HEADERS, Allow: ALLOW } })
  }

  const wanted = requestedProps(body)

  // attendee search: people of the address book, also those without an e-mail address
  if (method === 'REPORT' && /<(?:[\w.-]+:)?principal-search-property-set[\s>/]/.test(body)) {
    return new Response(
      `<?xml version="1.0" encoding="utf-8"?>\n<d:principal-search-property-set xmlns:d="DAV:" xmlns:cs="${CS}"><d:principal-search-property><d:prop><d:displayname/></d:prop><d:description xml:lang="de">Name</d:description></d:principal-search-property><d:principal-search-property><d:prop><cs:email-address-set/></d:prop><d:description xml:lang="de">E-Mail</d:description></d:principal-search-property></d:principal-search-property-set>`,
      { headers: { ...XML, ...HEADERS } },
    )
  }
  if (method === 'REPORT' && /(principal-property-search|principal-search|calendar-user-search)[\s>]/.test(body)) {
    const words = [...body.matchAll(/<(?:[\w.-]+:)?(?:search-token|match)(?:\s[^>]*)?>([^<]+)</g)].map((m) => decodeXml(m[1]).trim().toLowerCase()).filter(Boolean)
    const every = /search-token/.test(body)
    const hit = (p: TestPerson) => {
      const text = `${p.name} ${p.email ?? ''}`.toLowerCase()
      return words.length > 0 && (every ? words.every((w) => text.includes(w)) : words.some((w) => text.includes(w)))
    }
    // the properties asked for stand after the search conditions, which have <prop> elements of their own
    const rest = body.replace(/<(?:[\w.-]+:)?property-search>[\s\S]*?<\/(?:[\w.-]+:)?property-search>/g, '')
    const found = (await people()).filter(hit).slice(0, 30)
    return multistatus(found.map((p) => response(PEOPLE + p.id + '/', personProps(p, PEOPLE + p.id + '/'), requestedProps(rest))))
  }
  if (path.startsWith(PEOPLE) && path !== PEOPLE && method === 'PROPFIND') {
    const p = (await people()).find((x) => PEOPLE + x.id + '/' === path)
    return p ? multistatus([response(path, personProps(p, path), wanted)]) : new Response('Not found', { status: 404 })
  }

  if (![CALTEST_ROOT, PRINCIPAL, PEOPLE, HOME, CALENDAR, INBOX, OUTBOX].includes(path)) return new Response('Not found', { status: 404 })

  if (method === 'PROPFIND') {
    const props = (p: string) => response(p, collectionProps(p, user, seq()), wanted)
    const out = [props(path)]
    if (request.headers.get('Depth') !== '0') {
      if (path === HOME) out.push(props(CALENDAR), props(INBOX), props(OUTBOX))
      if (path === CALENDAR) for (const e of live()) out.push(response(eventHref(e.id), eventProps(e), wanted))
    }
    return multistatus(out)
  }
  // colour, order, default alarms …: accepted, not kept
  if (method === 'PROPPATCH') return multistatus([response(path, new Map((wanted ?? []).map((p) => [key(p.ns, p.name), ''])), wanted)])

  if (method === 'REPORT' && path === CALENDAR) {
    const gone = (h: string) => `<d:response>${href(h)}<d:status>HTTP/1.1 404 Not Found</d:status></d:response>`
    if (/sync-collection/.test(body)) {
      const token = /<(?:[\w.-]+:)?sync-token[^>]*>([^<]*)</.exec(body)?.[1]?.trim() ?? ''
      const since = token ? Number(token.slice(SYNC_PREFIX.length)) : 0
      if (token && (!token.startsWith(SYNC_PREFIX) || !(since <= seq())))
        return new Response(`<?xml version="1.0" encoding="utf-8"?>\n<d:error xmlns:d="DAV:"><d:valid-sync-token/></d:error>`, { status: 403, headers: XML })
      const rows = since ? sql.exec<EventRow>('SELECT * FROM caltest_events WHERE seq > ?', since).toArray() : live()
      return multistatus(rows.map((e) => (e.deleted ? gone(eventHref(e.id)) : response(eventHref(e.id), eventProps(e), wanted))), `<d:sync-token>${SYNC_PREFIX}${seq()}</d:sync-token>`)
    }
    if (/calendar-multiget/.test(body)) {
      const rows = new Map(live().map((e) => [e.id, e]))
      const hrefs = [...body.matchAll(/<(?:[\w.-]+:)?href[^>]*>([^<]*)</g)].map((m) => decodeXml(m[1]).trim())
      return multistatus(
        hrefs.map((h) => {
          const e = rows.get(decodeURIComponent(new URL(h, url).pathname.slice(CALENDAR.length, -4)))
          return e ? response(eventHref(e.id), eventProps(e), wanted) : gone(h)
        }),
      )
    }
    // calendar-query: every event matches, whatever the filter
    return multistatus(live().map((e) => response(eventHref(e.id), eventProps(e), wanted)))
  }
  if (method === 'REPORT') return multistatus([])

  // "is this person free?": always yes. An invitation sent this way is only said to be delivered.
  if (method === 'POST' && path === OUTBOX) {
    const lines = unfold(body)
    const line = (name: string) => lines.find((l) => l.startsWith(name)) ?? ''
    const answers = lines
      .filter((l) => /^ATTENDEE[;:]/.test(l))
      .map((l) => {
        const free = /BEGIN:VFREEBUSY/.test(body)
          ? `<cal:calendar-data>${xmlEsc(['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//contacts.thomasrosen.me//Kalendertest//DE', 'METHOD:REPLY', 'BEGIN:VFREEBUSY', line('UID'), line('DTSTAMP'), line('DTSTART'), line('DTEND'), line('ORGANIZER'), l, 'END:VFREEBUSY', 'END:VCALENDAR'].filter(Boolean).join('\r\n') + '\r\n')}</cal:calendar-data>`
          : ''
        return `<cal:response><cal:recipient>${href(addressOf(l))}</cal:recipient><cal:request-status>2.0;Success</cal:request-status>${free}</cal:response>`
      })
    return new Response(`<?xml version="1.0" encoding="utf-8"?>\n<cal:schedule-response xmlns:d="DAV:" xmlns:cal="${CAL}">${answers.join('')}</cal:schedule-response>`, { headers: { ...XML, ...HEADERS } })
  }
  return new Response('Not allowed', { status: method === 'MKCALENDAR' ? 403 : 405, headers: { ...HEADERS, Allow: ALLOW } })
}

// ------------------------------------------------------------------ reading what arrived

const decodeXml = (s: string) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
const unfold = (ics: string) => ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/).filter(Boolean)
/** "ATTENDEE;CN="A: B":mailto:x" → "mailto:x" (a colon in quotes doesn't count) */
const addressOf = (line: string) => /^(?:"[^"]*"|[^":])*:(.*)$/.exec(line)?.[1] ?? ''

/** The lines of an event worth looking at, one block per date of a series that differs. */
function summary(ics: string) {
  const out: string[] = []
  let inEvent = false, inAlarm = false
  for (const l of unfold(ics)) {
    if (l === 'BEGIN:VEVENT') {
      if (out.length) out.push('')
      inEvent = true
    } else if (l === 'END:VEVENT') inEvent = false
    else if (l === 'BEGIN:VALARM') inAlarm = true
    else if (l === 'END:VALARM') inAlarm = false
    else if (inEvent && !inAlarm && !/^(DTSTAMP|CREATED|LAST-MODIFIED|UID|SEQUENCE|TRANSP|X-APPLE-CREATOR|X-APPLE-TRAVEL)/.test(l)) out.push(l.length > 400 ? l.slice(0, 400) + '…' : l)
  }
  return out.join('\n')
}

// ------------------------------------------------------------------ page and profile

const TESTS: [string, string][] = [
  ['Neuen Termin im „Testkalender“ anlegen, in der Vergangenheit', 'Kommt er an, und geht das Einladen auch bei einem vergangenen Termin?'],
  ['Eine Person mit E-Mail-Adresse einladen, am besten deine eigene zweite Adresse', 'Gibt es das Feld „Teilnehmer“? Kommt wirklich keine E-Mail an?'],
  ['Den Namen einer Person ohne E-Mail-Adresse eintippen', 'Schlägt das iPhone sie vor? Die Vorschläge kommen vom Testkalender, mit einer Ersatzadresse auf @contacts.thomasrosen.me.'],
  ['Eine Adresse einladen, die niemandem gehört, z. B. test@example.com', 'Wird sie angenommen?'],
  ['Eine Person wieder entfernen, dann den Termin verschieben', 'Kommt beides hier an?'],
  ['Einen Ort aus Apples Vorschlägen wählen', 'Welche Angaben schickt Apple mit, z. B. Adresse und Koordinaten?'],
  ['Einen wöchentlichen Termin anlegen und nur bei einem Datum jemanden einladen', 'Lässt sich das pro Datum trennen?'],
  ['Einen Termin löschen', 'Er soll nach dem nächsten Aktualisieren wieder da sein.'],
]

/** Everything as text, oldest first: the events as they arrived and every request; the same one several times in a row only once. */
function protocol(log: { at: number; line: string; body: string; answer: string }[], events: EventRow[], time: (at: number) => string) {
  const short = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)} … (${s.length} Zeichen)` : s)
  const out: string[] = ['=== Termine ===', ...events.map((x) => short(x.ics.trim(), 10000) + '\n'), '=== Anfragen ===']
  for (let i = 0; i < log.length; i++) {
    const l = log[i]
    // the page itself, opened in the browser
    if (l.line.startsWith('GET /') && l.line.includes('Mozilla/')) continue
    const same = (x: typeof l) => x.line === l.line && x.body === l.body && x.answer === l.answer
    let n = 1
    while (i + 1 < log.length && same(log[i + 1])) [n, i] = [n + 1, i + 1]
    out.push(`${time(l.at)} ${l.line}${n > 1 ? ` (${n}×)` : ''}`)
    if (l.body.trim()) out.push('> ' + short(l.body.trim(), 6000))
    if (l.answer.trim()) out.push('< ' + short(l.answer.trim(), 1500))
    out.push('')
  }
  return out.join('\n')
}

function page(sql: SqlStorage, user: TestPerson) {
  const e = xmlEsc
  const time = (at: number) => new Date(at).toLocaleString('de-DE', { timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
  const events = sql.exec<EventRow>('SELECT * FROM caltest_events WHERE deleted = 0 ORDER BY seq DESC').toArray()
  const log = sql.exec<{ at: number; line: string; body: string; answer: string }>('SELECT at, line, body, answer FROM caltest_log ORDER BY id DESC').toArray()
  const html = `<!doctype html><html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Testkalender</title>
<style>
:root{color-scheme:light dark}body{font:16px/1.5 system-ui,sans-serif;max-width:42rem;margin:0 auto;padding:1.25rem 1rem 4rem}h1{font-size:1.5rem;margin:0 0 .25rem}h2{font-size:1.1rem;margin:2rem 0 .5rem}
p,li{margin:.35rem 0}small,.m{color:light-dark(#666,#aaa)}code,pre{font:12px/1.5 ui-monospace,monospace}pre{white-space:pre-wrap;overflow-wrap:anywhere;background:light-dark(#f3f3f3,#222);border-radius:.75rem;padding:.75rem;margin:.5rem 0}
.b{display:inline-block;font:inherit;font-weight:500;padding:.6rem 1.1rem;border:0;border-radius:99px;background:#0a84ff;color:#fff;text-decoration:none;cursor:pointer}.g{background:light-dark(#e8e8e8,#333);color:inherit}.r{background:#d92d20}
summary{cursor:pointer;overflow-wrap:anywhere}details{margin:.4rem 0}label{display:flex;gap:.6rem;align-items:start;margin:.6rem 0}label input{width:1.2rem;height:1.2rem;margin:.15rem 0;flex:none}
</style>
<h1>Testkalender</h1>
<p class="m">Nur zum Ausprobieren. Die Termine landen nicht im Adressbuch, und es wird nie eine E-Mail verschickt.</p>
<h2>1. Einrichten</h2>
<p><a class="b" href="${CALTEST_PROFILE}?user=${encodeURIComponent(user.email ?? '')}">Profil laden</a></p>
<p>Danach: Einstellungen → „Profil geladen“ → Installieren. Das Passwort ist dasselbe wie bei den Kontakten auf dem iPhone. In der Kalender-App erscheint dann „Testkalender“ in Orange.</p>
<details><summary>Das Profil lässt sich nicht installieren?</summary>
<p>Dann ohne Profil: Einstellungen → Apps → Kalender → Accounts → Account hinzufügen → Andere → CalDAV-Account.</p>
<p>Server: <code>contacts.thomasrosen.me</code><br>Benutzername: <code>${e(user.email ?? '')}</code><br>Passwort: dasselbe wie hier</p>
<p>Geht auch das nicht, unten auf „Protokoll kopieren“ tippen: Dort steht jede Anfrage des iPhones, auch abgelehnte.</p></details>
<p class="m"><b>Wichtig:</b> Beim Anlegen immer den „Testkalender“ auswählen. In einem iCloud-Kalender würde Apple echte Einladungen verschicken.</p>
<h2>2. Ausprobieren</h2>
${TESTS.map(([what, why], i) => `<label><input type="checkbox" data-i="${i}"><span>${e(what)}<br><small>${e(why)}</small></span></label>`).join('')}
<h2>3. Was angekommen ist</h2>
<p><a class="b g" href="">Neu laden</a> <button class="b g" id="copy">Termine kopieren</button></p>
<p class="m">„Termine kopieren“ und in den Projekt-Chat einfügen, dort wird es ausgewertet. Darin stehen auch die Namen und Adressen der Eingeladenen.</p>
<div id="out">
${events.map((x) => `<pre>${e(summary(x.ics))}</pre>`).join('') || '<p>Noch keine Termine.</p>'}
</div>
<h2>Protokoll</h2>
<p><button class="b g" id="copylog">Protokoll kopieren</button> <button class="b g" id="savelog">Als Datei speichern</button></p>
<p class="m">Alle Anfragen des iPhones samt Terminen. Ist der Text zum Einfügen zu lang, nimm die Datei.</p>
<textarea id="full" hidden>${e(protocol([...log].reverse(), events, time))}</textarea>
<details id="log"><summary>${log.length} Anfragen vom Gerät</summary>${log.map((l) => `<details><summary><code>${time(l.at)} ${e(l.line)}</code></summary><pre>${e(l.body || '(leer)')}</pre><pre>${e(l.answer || '(leer)')}</pre></details>`).join('')}</details>
<h2>4. Aufräumen</h2>
<p>Auf dem iPhone: Einstellungen → Allgemein → VPN und Geräteverwaltung → „Testkalender“ → Entfernen.</p>
<form method="post" action="${CALTEST_ROOT}loeschen" onsubmit="return confirm('Alle Testtermine und das Protokoll löschen?')"><button class="b r">Alles löschen</button></form>
<script>
for(const c of document.querySelectorAll('input[data-i]')){const k='kalendertest-'+c.dataset.i;c.checked=localStorage.getItem(k)==='1';c.onchange=()=>c.checked?localStorage.setItem(k,'1'):localStorage.removeItem(k)}
document.getElementById('copy').onclick=async(ev)=>{const t=[...document.querySelectorAll('#out pre')].map(p=>p.textContent).join('\\n\\n---\\n\\n');await navigator.clipboard.writeText(t);ev.target.textContent='Kopiert'}
const full=document.getElementById('full');
document.getElementById('copylog').onclick=async(ev)=>{await navigator.clipboard.writeText(full.value);ev.target.textContent='Kopiert'}
document.getElementById('savelog').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([full.value],{type:'text/plain'}));a.download='testkalender-protokoll.txt';a.click()}
</script></html>`
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } })
}

/** Configuration profile for the iPhone and the Mac; asks for the password. Holds nothing secret, so it needs no sign-in. */
export function calendarTestProfile(url: URL) {
  const user = url.searchParams.get('user') ?? ''
  const id = 'me.thomasrosen.contacts.kalendertest'
  const uuid = () => crypto.randomUUID().toUpperCase()
  const s = (k: string, v: string) => `<key>${k}</key><string>${xmlEsc(v)}</string>`
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>PayloadContent</key><array><dict>
${s('CalDAVAccountDescription', 'Testkalender')}
${s('CalDAVHostName', url.hostname)}
<key>CalDAVPort</key><integer>443</integer>
${s('CalDAVPrincipalURL', `https://${url.hostname}${PRINCIPAL}`)}
<key>CalDAVUseSSL</key><true/>
${user ? s('CalDAVUsername', user) : ''}
${s('PayloadDisplayName', 'Testkalender')}
${s('PayloadIdentifier', id + '.caldav')}
${s('PayloadType', 'com.apple.caldav.account')}
${s('PayloadUUID', uuid())}
<key>PayloadVersion</key><integer>1</integer>
</dict></array>
${s('PayloadDisplayName', 'Testkalender')}
${s('PayloadIdentifier', id)}
${s('PayloadType', 'Configuration')}
${s('PayloadUUID', uuid())}
<key>PayloadVersion</key><integer>1</integer>
</dict></plist>
`
  return new Response(xml, { headers: { 'content-type': 'application/x-apple-aspen-config', 'content-disposition': 'attachment; filename="testkalender.mobileconfig"', 'cache-control': 'no-store' } })
}
