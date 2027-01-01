import type * as Y from 'yjs'
import { addressText, commentKey, countryCodeOf, hasParts, partsOf, splitStreet, ADR_PART_KEYS, type AddressParts } from './address'
import { esc, foldLine } from './carddav'
import { addDays, addToEvent, daysBetween, endOf, eventOf, eventPeople, eventsAbove, joinWhen, momentOf, removeFromEvent, splitWhen, type EventInfo } from './events'
import { addProp, createThing, DATE_LABELS, displayName, getThing, kindOf, propsOf, propValue, removeProp, resolveWho, setDate, setProp, setVal, val } from './ops'
import { getRoots, KIND, type YThing } from './schema'

/*
 * Events for Apple's Calendar app (CalDAV, see src/server/caldav.ts).
 *
 * `eventData` is an event as the calendar gets it, `toICS` writes that as an iCalendar file for one
 * person, `readICS` reads what a device sends. As with contacts (carddav.ts), a change is applied as
 * the difference between the file the device had and the one it sends.
 *
 * - Only events that begin on a known day are in the calendar: it has no "2015" or "December".
 * - Times are the clock at the place, so they go out without a time zone ("floating"), and of what
 *   comes in only the clock time counts.
 * - An event without an end stays open in the app; the calendar needs one and gets an hour.
 * - Guests are attendees. Someone without an e-mail address of their own gets a stand-in that
 *   carries the id. Nobody is ever written to. Addresses that belong to nobody are kept on the
 *   event as `guestEmail`.
 * - The organiser in the file is always the person whose calendar it is, otherwise the iPhone
 *   doesn't let them change anything. It says nothing about who organised the event.
 * - What the app has no place for (alarms, travel time, link, exceptions of a series) is kept next
 *   to the event (`Extras`) and handed back, alarms only to the one who set them.
 */

/** Where times in UTC are translated to; the devices send times with their zone. */
export const HOME_ZONE = 'Europe/Berlin'
const OPEN_MINUTES = 60
const DAY_END = '23:59'

// ------------------------------------------------------------------ people

/**
 * Stand-in address "vorname.nachname+<id>@…" for people without one: only there to recognise them
 * again. This name has no mailboxes, so nothing sent to it arrives anywhere.
 */
const NO_MAIL = '@contacts.thomasrosen.me'
const LETTERS: Record<string, string> = { ä: 'ae', ö: 'oe', ü: 'ue', ß: 'ss' }
export function standIn(id: string, name: string) {
  const plain = name
    .toLowerCase()
    .replace(/[äöüß]/g, (c) => LETTERS[c])
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '.')
    .slice(0, 26) // the part before the @ has room for 64 characters, 37 of them are "+" and the id
    .replace(/^\.+|\.+$/g, '')
  return `${plain || 'person'}+${id}${NO_MAIL}`
}
const standInId = (mail: string) => (mail.toLowerCase().endsWith(NO_MAIL) && mail.includes('+') ? mail.slice(mail.lastIndexOf('+') + 1, -NO_MAIL.length) : '')

/** Which person an e-mail address (in lower case) belongs to, and which address stands for a person. */
export type Mails = { idOf: (mail: string) => string | undefined; mailOf: (id: string) => string | undefined }

/** The contact an attendee's address means; undefined when it belongs to nobody. */
function personOf(doc: Y.Doc, mails: Mails, mail: string): string | undefined {
  const id = standInId(mail)
  if (id) {
    const { things } = getRoots(doc)
    // addresses may come back in small letters, ids from the iPhone have capitals
    const known = things.has(id) ? id : [...things.keys()].find((x) => x.toLowerCase() === id.toLowerCase())
    if (known) return resolveWho(doc, known)
  }
  return mails.idOf(mail.toLowerCase())
}

/** E-mail addresses on events that meanwhile belong to someone: that person was there. */
export function matchGuestEmails(doc: Y.Doc, mails: Mails) {
  for (const [, t] of getRoots(doc).things) {
    if (kindOf(t) !== KIND.event || t.get('deletedAt')) continue
    for (const [propId, p] of propsOf(t, 'guestEmail')) {
      const id = personOf(doc, mails, propValue(p).trim())
      if (!id) continue
      const by = String(p.get('createdBy') ?? '')
      doc.transact(() => {
        addToEvent(doc, by, t, 'guest', id)
        removeProp(doc, by, t, propId)
      })
    }
  }
}

// ------------------------------------------------------------------ document → calendar

type Guest = { id: string; name: string; mail: string }
/** What both directions compare. start/end: "2026-12-22", with a time "2026-12-22T21:00"; an all-day end is the last day. */
export type CalEvent = { title: string; allDay: boolean; start: string; end: string; location: string; note: string; rrule: string }

/** Kept as the device sent it, because the app has no place for it. Lines are unfolded. */
export type Extras = {
  uid?: string
  sequence?: number
  /** link, attachments … */
  lines?: string[]
  /** the place as picked on the device, for as long as it is still that place in the app (`ours`) */
  place?: { ours: string; location: string; structured?: string }
  /** dates left out of a series and those that differ; they only fit times with the same time zone */
  series?: { tz?: string; lines: string[]; zones: string[]; changed: string[] }
}

export type EventData = CalEvent & {
  /** the name of the event it is a part of, added to the title */
  main: string
  /** how the end came about: as entered, only its day is known, or there is none */
  endIs: 'given' | 'day' | 'none'
  guests: Guest[]
  /** the guests are those of the main event */
  guestsFromMain: boolean
  extras: Extras
  createdAt: number
}

/** A day that exists ("2026-02-30" would keep the calendar from loading). */
export const isDay = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && addDays(date, 0) === date
const minutes = (s: string) => {
  const { date, time } = splitWhen(s)
  return daysBetween('1970-01-01', date)! * 1440 + (time?.h ?? 0) * 60 + (time?.min ?? 0)
}
const later = (s: string, by: number) => {
  const at = minutes(s) + by, ofDay = ((at % 1440) + 1440) % 1440
  return joinWhen(addDays('1970-01-01', (at - ofDay) / 1440), { h: Math.floor(ofDay / 60), min: ofDay % 60 })
}

function timesOf(e: EventInfo): Pick<EventData, 'allDay' | 'start' | 'end' | 'endIs'> | null {
  // an hour without its minute is on the hour there, a minute without its hour can't be shown
  const from = momentOf(e.start), to = momentOf(endOf(e)), s = splitWhen(from || splitWhen(e.start).date), n = splitWhen(to || splitWhen(e.end).date)
  if (!isDay(s.date)) return null
  const until = isDay(n.date) && n.date >= s.date ? n.date : ''
  if (!s.time) return { allDay: true, start: s.date, end: until || s.date, endIs: until ? (n.time ? 'day' : 'given') : 'none' }
  const start = joinWhen(s.date, s.time)
  const open = { allDay: false, start, end: later(start, OPEN_MINUTES), endIs: 'none' as const }
  if (!until) return open
  if (n.time) return to >= start ? { allDay: false, start, end: joinWhen(until, n.time), endIs: 'given' } : open
  return { allDay: false, start, end: `${until}T${DAY_END}`, endIs: 'day' }
}

/** The place in Apple's form: its name, then the address on a line of its own. */
export function placeText(t: YThing | undefined) {
  const p = propsOf(t, 'adr')[0]?.[1]
  if (!p) return ''
  const parts = partsOf(p)
  return [propValue(p).trim(), hasParts(parts) ? addressText('', parts) : ''].filter(Boolean).join('\n')
}

/** The event as it is in the calendar; null when it can't be there. */
export function eventData(doc: Y.Doc, id: string, t: YThing, mails: Mails, extras: Extras): EventData | null {
  const e = eventOf(id, t)
  const times = timesOf(e)
  if (!times) return null
  const above = eventsAbove(doc, e)
  // a part takes over place and people while it has none of its own, as in the app
  const all = [t, ...above.map((x) => x.t)]
  const place = all.map(placeText).find(Boolean) ?? ''
  const listed = (x: YThing) => eventPeople(doc, x, 'guest').length || propsOf(x, 'guestEmail').length
  const from = all.find(listed) ?? t
  const guests: Guest[] = eventPeople(doc, from, 'guest').map((p) => {
    const name = displayName(getThing(doc, p.id))
    return { id: p.id, name, mail: mails.mailOf(p.id) ?? standIn(p.id, name) }
  })
  for (const [, p] of propsOf(from, 'guestEmail')) guests.push({ id: '', name: String(p.get('label') ?? '') || propValue(p), mail: propValue(p).trim() })
  const picked = extras.place?.ours === place ? extras.place : undefined
  return {
    title: val(t, 'title').trim(),
    main: above[0] ? val(above[0].t, 'title').trim() : '',
    ...times,
    location: picked?.location ?? place,
    note: propsOf(t, 'note').filter(([, p]) => !p.get('day')).map(([, p]) => propValue(p))[0] ?? '',
    rrule: val(t, 'rrule').trim(),
    guests,
    guestsFromMain: from !== t,
    extras: { ...extras, place: picked },
    createdAt: Number(t.get('createdAt')) || 0,
  }
}

// ------------------------------------------------------------------ calendar → iCalendar

const param = (v: string) => `"${v.replace(/["\r\n]+/g, ' ').trim()}"`
export const compact = (s: string) => s.replace(/[-:]/g, '')
export const suffix = (main: string) => (main ? `(${main})` : '')

export type Viewer = { id: string; name: string; mail: string }

/** The file for one person. `own`: the alarms and such of that person. */
export function toICS(id: string, d: EventData, viewer: Viewer, own: string[] = []): string {
  const { extras } = d
  const series = d.rrule || extras.series?.changed.length ? extras.series : undefined
  const when = (name: string, s: string) => (d.allDay ? `${name};VALUE=DATE:${compact(s)}` : `${name}${series?.tz ? `;TZID=${series.tz}` : ''}:${compact(s)}00`)
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//contacts.thomasrosen.me//Termine//DE',
    'CALSCALE:GREGORIAN',
    ...(series?.zones ?? []),
    'BEGIN:VEVENT',
    `UID:${extras.uid ?? id}`,
    `DTSTAMP:${new Date(d.createdAt).toISOString().replace(/[-:]|\.\d+/g, '')}`,
    `SEQUENCE:${extras.sequence ?? 0}`,
    `SUMMARY:${esc([d.title, suffix(d.main)].filter(Boolean).join(' '))}`,
    when('DTSTART', d.start),
    when('DTEND', d.allDay ? addDays(d.end, 1) : d.end),
  ]
  if (d.rrule) lines.push(`RRULE:${d.rrule}`)
  if (d.location) lines.push(`LOCATION:${esc(d.location)}`)
  if (extras.place?.structured) lines.push(extras.place.structured)
  if (d.note) lines.push(`DESCRIPTION:${esc(d.note)}`)
  // alone with yourself it is a plain event
  if (d.guests.some((g) => g.id !== viewer.id)) {
    const person = (name: string, mail: string) => `CN=${param(name)};EMAIL=${param(mail)}`
    lines.push(`ORGANIZER;${person(viewer.name, viewer.mail)}:mailto:${viewer.mail}`)
    for (const g of d.guests) {
      const mail = g.id === viewer.id ? viewer.mail : g.mail
      lines.push(`ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=ACCEPTED;${person(g.name, mail)}:mailto:${mail}`)
    }
  }
  lines.push(...(extras.lines ?? []), ...(series?.lines ?? []), ...own, 'END:VEVENT', ...(series?.changed ?? []), 'END:VCALENDAR')
  return lines.map(foldLine).join('\r\n') + '\r\n'
}

// ------------------------------------------------------------------ iCalendar → calendar

export type Line = { raw: string; name: string; params: Record<string, string>; value: string }
export type Block = { name: string; raw: string[]; lines: Line[]; blocks: Block[] }

/** 'NAME;A="x;y":value' → its pieces; what is in quotes doesn't separate. */
function parseLine(raw: string): Line {
  const cuts: number[] = []
  let quoted = false, colon = raw.length
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i]
    if (c === '"') quoted = !quoted
    else if (!quoted && c === ';') cuts.push(i)
    else if (!quoted && c === ':') {
      colon = i
      break
    }
  }
  const pieces = [...cuts, colon].map((end, i) => raw.slice(i ? cuts[i - 1] + 1 : 0, end))
  const params: Record<string, string> = {}
  for (const p of pieces.slice(1)) {
    const eq = p.indexOf('=')
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1).replace(/^"|"$/g, '')
  }
  return { raw, name: pieces[0].toUpperCase(), params, value: raw.slice(colon + 1) }
}

export function parseBlocks(text: string): Block {
  const root: Block = { name: '', raw: [], lines: [], blocks: [] }
  const open = [root]
  for (const raw of text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/)) {
    if (!raw.trim()) continue
    const line = parseLine(raw)
    if (line.name === 'BEGIN') {
      const block: Block = { name: line.value.trim().toUpperCase(), raw: [], lines: [], blocks: [] }
      open[open.length - 1].blocks.push(block)
      open.push(block)
    }
    for (const b of open) b.raw.push(raw)
    if (line.name === 'END') {
      if (open.length > 1) open.pop()
    } else if (line.name !== 'BEGIN') open[open.length - 1].lines.push(line)
  }
  return root
}

export const unesc = (v: string) => v.replace(/\\(.)/g, (_, c: string) => (c === 'n' || c === 'N' ? '\n' : c))

/** "20261222T210000", with a zone or in UTC → the date and time as the clock there shows it. */
export function readWhen(line: Line): string {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z?))?$/.exec(line.value.trim())
  if (!m) return ''
  const [, y, mo, d, h, min, utc] = m
  if (!h) return `${y}-${mo}-${d}`
  if (!utc) return `${y}-${mo}-${d}T${h}:${min}`
  return new Date(Date.UTC(+y, +mo - 1, +d, +h, +min)).toLocaleString('sv-SE', { timeZone: HOME_ZONE }).slice(0, 16).replace(' ', 'T')
}

/** Minutes of "P1DT2H30M". */
function readDuration(v: string) {
  const m = /^\+?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:\d+S)?)?$/.exec(v.trim())
  return m ? Number(m[1] ?? 0) * 10080 + Number(m[2] ?? 0) * 1440 + Number(m[3] ?? 0) * 60 + Number(m[4] ?? 0) : 0
}

export type Attendee = { mail: string; name: string }
export type ReadEvent = {
  event: CalEvent
  attendees: Attendee[]
  organizer: string
  place: Place
  /** of the extras all but the place's `ours`, which is only known once the place is in the document */
  extras: Extras
  structured?: string
  own: string[]
}

/** Lines the app has its own place for, or writes itself. */
const OURS = new Set(['UID', 'DTSTAMP', 'CREATED', 'LAST-MODIFIED', 'SEQUENCE', 'SUMMARY', 'DTSTART', 'DTEND', 'DURATION', 'LOCATION', 'DESCRIPTION', 'ATTENDEE', 'ORGANIZER', 'RRULE', 'X-APPLE-STRUCTURED-LOCATION', 'X-APPLE-CREATOR-IDENTITY', 'X-APPLE-CREATOR-TEAM-IDENTITY'])
const SERIES = new Set(['EXDATE', 'RDATE', 'EXRULE'])
const isOwn = (name: string) => name === 'TRANSP' || /^X-(APPLE-TRAVEL|APPLE-DEFAULT-ALARM|MOZ-)/.test(name)

/** What a device sends; throws when it is no event. */
export function readICS(text: string): ReadEvent {
  const file = parseBlocks(text).blocks.find((b) => b.name === 'VCALENDAR')
  const events = file?.blocks.filter((b) => b.name === 'VEVENT') ?? []
  const one = (b: Block, name: string) => b.lines.find((l) => l.name === name)
  const main = events.find((b) => !one(b, 'RECURRENCE-ID')) ?? events[0]
  const startLine = main && one(main, 'DTSTART')
  const start = startLine ? readWhen(startLine) : ''
  if (!file || !main || !startLine || !isDay(splitWhen(start).date)) throw new Error('no event')
  const textOf = (name: string) => unesc(one(main, name)?.value ?? '')

  const allDay = !splitWhen(start).time
  const endLine = one(main, 'DTEND'), duration = readDuration(one(main, 'DURATION')?.value ?? '')
  let end = endLine ? readWhen(endLine) : ''
  if (allDay) {
    // the file names the day after the last one
    end = isDay(splitWhen(end).date) ? addDays(splitWhen(end).date, -1) : addDays(start, Math.max(1, Math.round(duration / 1440)) - 1)
    if (end < start) end = start
  } else if (!splitWhen(end).time || !isDay(splitWhen(end).date)) end = later(start, duration)

  const structured = one(main, 'X-APPLE-STRUCTURED-LOCATION')
  const address = (l: Line) => (l.params.EMAIL && !/^mailto:/i.test(l.value) ? l.params.EMAIL : l.value.replace(/^mailto:/i, '')).trim()
  const changed = events.filter((b) => b !== main)
  const rrule = one(main, 'RRULE')?.value.trim() ?? ''
  return {
    event: { title: textOf('SUMMARY').trim(), allDay, start, end, location: textOf('LOCATION').trim(), note: textOf('DESCRIPTION'), rrule },
    attendees: main.lines.filter((l) => l.name === 'ATTENDEE').map((l) => ({ mail: address(l), name: (l.params.CN ?? '').trim() })).filter((a) => a.mail),
    organizer: one(main, 'ORGANIZER') ? address(one(main, 'ORGANIZER')!) : '',
    place: readPlace(textOf('LOCATION'), structured),
    structured: structured?.raw,
    extras: {
      uid: one(main, 'UID')?.value.trim() || undefined,
      sequence: Number(one(main, 'SEQUENCE')?.value) || 0,
      lines: main.lines.filter((l) => !OURS.has(l.name) && !SERIES.has(l.name) && l.name !== 'RECURRENCE-ID' && !isOwn(l.name)).map((l) => l.raw),
      series:
        rrule || changed.length
          ? {
              tz: startLine.params.TZID,
              lines: main.lines.filter((l) => SERIES.has(l.name)).map((l) => l.raw),
              zones: file.blocks.filter((b) => b.name === 'VTIMEZONE').flatMap((b) => b.raw),
              changed: changed.flatMap((b) => b.raw),
            }
          : undefined,
    },
    own: [...main.lines.filter((l) => isOwn(l.name)).map((l) => l.raw), ...main.blocks.filter((b) => b.name === 'VALARM').flatMap((b) => b.raw)],
  }
}

// ------------------------------------------------------------------ the place

export type Place = { name: string; parts: AddressParts }

/** Towns as Apple names them on a device set to English. */
const TOWNS: Record<string, string> = { Cologne: 'Köln', Munich: 'München', Nuremberg: 'Nürnberg', Hanover: 'Hannover', Brunswick: 'Braunschweig', Vienna: 'Wien', Zurich: 'Zürich', Geneva: 'Genf', Lucerne: 'Luzern' }
const GERMAN = ['DE', 'AT', 'CH']

/**
 * Country, region and town out of the reference to Apple Maps that comes with a picked place. The
 * address as text doesn't say what is what ("North Rhine-Westphalia, Germany"). It is a protocol
 * buffer without a public description; the numbers were read off places picked on an iPhone.
 */
function mapsAddress(handle: string | undefined): { country?: string; region?: string; locality?: string } {
  const fields = (b: Uint8Array) => {
    const out = new Map<number, Uint8Array>()
    let i = 0
    const int = () => {
      let n = 0, by = 1
      for (;;) {
        const c = b[i++]
        if (c === undefined) throw new Error('cut off')
        n += (c & 127) * by
        by *= 128
        if (c < 128) return n
      }
    }
    while (i < b.length) {
      const tag = int(), type = tag % 8
      if (type === 0) int()
      else if (type === 1) i += 8
      else if (type === 5) i += 4
      else if (type === 2) {
        const n = int()
        out.set(Math.floor(tag / 8), b.subarray(i, i + n))
        i += n
      } else throw new Error('unknown')
    }
    return out
  }
  try {
    const none = new Uint8Array()
    const place = fields(Uint8Array.from(atob(handle ?? ''), (c) => c.charCodeAt(0))).get(2)
    const address = fields(fields(place ?? none).get(4) ?? none)
    const text = (n: number) => (address.has(n) ? new TextDecoder().decode(address.get(n)).trim() : undefined)
    return { country: countryCodeOf(text(2) ?? '') || undefined, region: text(3), locality: text(6) }
  } catch {
    return {}
  }
}

/** "Hauptstraße 5, 50667 Cologne, Germany" → its parts; what can't be placed is in `rest`. */
export function readAddress(text: string, hint: { country?: string; region?: string; locality?: string } = {}): { parts: AddressParts; rest: string[] } {
  const parts: AddressParts = {}
  let words = text.split(/[\n,]/).map((x) => x.trim().replace(/\s+/g, ' ')).filter(Boolean)
  const last = words[words.length - 1] ?? ''
  const country = /^(England|Scotland|Wales|Northern Ireland)$/.test(last) ? 'GB' : countryCodeOf(last)
  if (country) words.pop()
  parts.country = country || hint.country || ''
  const take = (test: RegExp, found: (m: RegExpExecArray, i: number) => void) => {
    const i = words.findIndex((w) => test.test(w))
    if (i < 0) return false
    const m = test.exec(words[i])!
    words = words.filter((_, j) => j !== i)
    found(m, i)
    return true
  }
  const townBefore = (i: number) => {
    if (i > 0) [parts.locality] = words.splice(i - 1, 1)
  }
  // "50667 Köln", "1012 AB Amsterdam" · "San Francisco, CA 94103" · "London, SE1 9SG"
  const zip =
    take(/^(?:[A-Z]{1,2}-)?(\d{4}(?: ?[A-Z]{2}|\d)?) (\D.*)$/, (m) => ([, parts.postalCode, parts.locality] = m)) ||
    take(/^([A-Z]{2,3}) (\d{4,5}(?:-\d{4})?)$/, (m, i) => {
      ;[, parts.region, parts.postalCode] = m
      townBefore(i)
    }) ||
    take(/^([A-Z]{1,2}\d[A-Z\d]? \d[A-Z]{2})$/, (m, i) => {
      parts.postalCode = m[1]
      townBefore(i)
    })
  if (!parts.locality && hint.locality) {
    parts.locality = hint.locality
    words = words.filter((w) => w !== hint.locality)
  }
  // a street before the town: with a number, or in an address that has a postcode
  if (words.length && (/\d/.test(words[0]) || zip)) Object.assign(parts, splitStreet(words.shift()!, parts.country))
  if (hint.region && words.includes(hint.region)) {
    words = words.filter((w) => w !== hint.region)
    if (!parts.locality) parts.region = hint.region
  }
  if (!parts.locality && words.length === 1 && country) parts.locality = words.pop()
  if (GERMAN.includes(parts.country) && parts.locality) parts.locality = TOWNS[parts.locality] ?? parts.locality
  for (const k of ADR_PART_KEYS) if (!parts[k]) delete parts[k]
  return { parts, rest: words }
}

/** The place of an event: picked on the device (name and address), or typed. */
function readPlace(location: string, picked?: Line): Place {
  const text = location.trim()
  if (!text) return { name: '', parts: {} }
  const nl = text.indexOf('\n')
  const address = (picked?.params['X-ADDRESS'] ?? '').replace(/\\n|\^n/gi, '\n').trim()
  let name = (picked?.params['X-TITLE'] ?? '').trim() || (nl > 0 ? text.slice(0, nl).trim() : '')
  const hint = mapsAddress(picked?.params['X-APPLE-MAPKIT-HANDLE'])
  const { parts, rest } = readAddress(address || (nl > 0 ? text.slice(nl + 1) : text), hint)
  if (!name && !picked) {
    // typed: an address only when it clearly is one ("Hauptstraße 5, 50667 Köln")
    return parts.postalCode && !rest.length ? { name: '', parts } : { name: text, parts: {} }
  }
  if (rest.length) parts.extended = rest.join(', ')
  // for a plain address its first line is the name: "Hauptstraße 5"
  const own = splitStreet(name, parts.country)
  if (own.houseNumber && (parts.street ? own.street === parts.street && own.houseNumber === parts.houseNumber : !!parts.locality)) {
    Object.assign(parts, own)
    name = ''
  }
  if (name === parts.locality && !parts.street) name = ''
  return { name, parts }
}

// ------------------------------------------------------------------ difference → document

/** What the calendar can't show of a time (that its minute or hour is open) stays as long as nothing else was entered there. */
export function keepOpen(current: string, next: string) {
  const { time } = splitWhen(current), n = splitWhen(next)
  if (!time || !n.date) return next
  const same = n.time ? time.min === undefined && time.h === n.time.h && n.time.min === 0 : time.h === undefined
  return same ? joinWhen(n.date, time) : next
}

/** The new end when the times changed on the device. Moving an event keeps an end that is open or only known by its day. */
function endAfter(current: string, endIs: EventData['endIs'], base: CalEvent, next: CalEvent) {
  const asRead = next.allDay && next.end === next.start ? '' : next.end
  if (base.allDay !== next.allDay) return asRead
  const { date, time } = splitWhen(current)
  if (minutes(next.end) - minutes(next.start) === minutes(base.end) - minutes(base.start)) {
    if (endIs === 'given') return next.start === base.start ? current : next.end
    return date ? joinWhen(addDays(date, daysBetween(splitWhen(base.start).date, splitWhen(next.start).date) ?? 0), time) : current
  }
  if (endIs === 'day') {
    if (next.end === base.end) return current
    if (next.allDay) return joinWhen(next.end, time)
    if (next.end.endsWith(`T${DAY_END}`)) return splitWhen(next.end).date
  }
  return asRead
}

/**
 * Apply what changed between `base` (the event as the device had it) and `next` (as it sends it
 * back). `user`: whose calendar it is; that they are the organiser in the file means nothing.
 */
function applyChanges(doc: Y.Doc, user: string, id: string, mails: Mails, base: { data?: EventData; read?: ReadEvent }, next: ReadEvent) {
  const t = getThing(doc, id)!
  const was = base.read?.event, now = next.event, data = base.data
  doc.transact(() => {
    if (now.title !== (was?.title ?? '')) {
      const end = suffix(data?.main ?? '')
      setVal(doc, user, t, 'title', (end && now.title.endsWith(end) ? now.title.slice(0, -end.length) : now.title).trim())
    }
    if (!was || !data) {
      setDate(doc, user, t, 'start', now.start)
      if (!now.allDay || now.end !== now.start) setDate(doc, user, t, 'end', now.end)
    } else if (now.start !== was.start || now.end !== was.end) {
      const { start, end } = eventOf(id, t)
      if (now.start !== was.start) setDate(doc, user, t, 'start', keepOpen(start, now.start))
      const to = keepOpen(end, endAfter(end, data.endIs, was, now))
      if (to !== end) setDate(doc, user, t, 'end', to)
    }
    if (now.rrule !== (was?.rrule ?? '')) {
      if (now.rrule) setVal(doc, user, t, 'rrule', now.rrule)
      else for (const [propId] of propsOf(t, 'rrule')) removeProp(doc, user, t, propId)
    }
    if (now.note.trim() !== (was?.note ?? '').trim()) {
      const first = propsOf(t, 'note').find(([, p]) => !p.get('day'))
      if (first) setProp(doc, user, t, first[0], 'value', now.note)
      else if (now.note.trim()) addProp(doc, user, t, 'note', { value: now.note, text: true })
    }
    if (now.location !== (was?.location ?? '')) setPlace(doc, user, t, next.place, !now.location)
    applyGuests(doc, user, t, mails, data, base.read, next)
  })
}

function setPlace(doc: Y.Doc, user: string, t: YThing, place: Place, removed: boolean) {
  const first = propsOf(t, 'adr')[0]
  if (removed) {
    if (first) removeProp(doc, user, t, first[0])
  } else if (!first) addProp(doc, user, t, 'adr', { value: place.name, extra: place.parts as Record<string, string> })
  else {
    setProp(doc, user, t, first[0], 'value', place.name)
    // another place: nothing of the old one stays true, also not its quarter or a comment on it
    for (const k of ADR_PART_KEYS) {
      setProp(doc, user, t, first[0], k, place.parts[k] ?? '')
      setProp(doc, user, t, first[0], commentKey(k), '')
    }
  }
}

function applyGuests(doc: Y.Doc, user: string, t: YThing, mails: Mails, data: EventData | undefined, base: ReadEvent | undefined, next: ReadEvent) {
  const me = resolveWho(doc, user)
  /** person id or the address itself → the attendee */
  const listOf = (r: ReadEvent | undefined) => {
    const out = new Map<string, Attendee & { id?: string }>()
    for (const a of r?.attendees ?? []) {
      const id = personOf(doc, mails, a.mail)
      // the calendar adds its owner by itself as soon as someone is invited
      if (id === me && (!r!.organizer || a.mail.toLowerCase() === r!.organizer.toLowerCase())) continue
      out.set(id ?? a.mail.toLowerCase(), { ...a, id })
    }
    return out
  }
  const before = listOf(base), after = listOf(next)
  const added = [...after].filter(([k]) => !before.has(k)), removed = [...before].filter(([k]) => !after.has(k))
  if (!added.length && !removed.length) return
  const entries = () => propsOf(t, 'guestEmail')
  const add = (a: Attendee & { id?: string }) => {
    if (a.id) return addToEvent(doc, user, t, 'guest', a.id)
    if (entries().some(([, p]) => propValue(p).trim().toLowerCase() === a.mail.toLowerCase())) return
    addProp(doc, user, t, 'guestEmail', { value: a.mail, label: a.name && a.name.toLowerCase() !== a.mail.toLowerCase() ? a.name : undefined })
  }
  if (data?.guestsFromMain) {
    // so far those of the main event, from now on a list of its own
    if (data.guests.some((g) => g.id === me)) addToEvent(doc, user, t, 'guest', me)
    for (const [, a] of after) add(a)
    return
  }
  for (const [, a] of added) add(a)
  for (const [k, a] of removed) {
    if (a.id) removeFromEvent(doc, user, t, 'guest', a.id)
    else for (const [propId, p] of entries()) if (propValue(p).trim().toLowerCase() === k) removeProp(doc, user, t, propId)
  }
}

/** The extras to keep after a change: as sent, the place's as long as it was not touched in the app meanwhile. */
function extrasAfter(doc: Y.Doc, id: string, base: ReadEvent | undefined, next: ReadEvent, old: Extras): Extras {
  if (base && base.event.location === next.event.location) return { ...next.extras, place: old.place }
  const ours = placeText(getThing(doc, id))
  return { ...next.extras, place: ours ? { ours, location: next.event.location, structured: next.structured } : undefined }
}

/** An event changed on a device; `file` is what it had, `data` what that was made from. */
export function applyEvent(doc: Y.Doc, user: string, id: string, mails: Mails, data: EventData, file: string, next: ReadEvent, old: Extras): Extras {
  const read = readICS(file)
  applyChanges(doc, user, id, mails, { data, read }, next)
  return extrasAfter(doc, id, read, next, old)
}

/** An event entered on a device. Whoever enters it in their calendar was there, too. */
export function createFromICS(doc: Y.Doc, user: string, id: string, mails: Mails, next: ReadEvent): Extras {
  doc.transact(() => {
    createThing(doc, user, KIND.event, [{ key: 'date', label: DATE_LABELS.start, value: next.event.start }], id)
    addToEvent(doc, user, getThing(doc, id)!, 'guest', resolveWho(doc, user))
    applyChanges(doc, user, id, mails, {}, next)
  })
  return extrasAfter(doc, id, undefined, next, {})
}
