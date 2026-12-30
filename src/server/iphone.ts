import type * as Y from 'yjs'
import { applyEvent, createFromICS, eventData, matchGuestEmails, readICS, standIn, toICS, type EventData, type Extras, type Mails, type ReadEvent, type Viewer } from '../model/caldav'
import { applyCard, createFromCard, modelOf, parseVCard, toVCard, withPhoto, type CardModel } from '../model/carddav'
import { currentPhoto, displayName, liveThings, propEnded, propsOf, propValue, softDeleteThing } from '../model/ops'
import { getRoots, KIND } from '../model/schema'
import { handleCalDav, type CalPerson, type CalStore } from './caldav'
import { handleDav, hash, unauthorized, type DavStore } from './carddav'
import type { Sql } from './ports'

/**
 * Deleting a contact on the iPhone: off for now (decided 2026-12). The contact stays in the app and
 * comes back to the iPhone with the next sync. true = soft delete in the app (restorable there).
 */
const CARDDAV_DELETES: boolean = false
/** an event as the calendar app sends it (attachments are not kept in it) */
const MAX_ICS = 500_000
/** Whoever only reads the first area changes nothing from the iPhone either. */
const readOnly = () => new Response('Read only', { status: 403 })

/** What it needs of the address book (book.ts). */
type Book = {
  sql: Sql
  transaction: <T>(f: () => T) => T
  getMeta: (key: string) => string | undefined
  setMeta: (key: string, value: string) => void
  /** on what is in the first area; `as`: in whose name it changes something */
  withDocument: (f: (doc: Y.Doc) => void | Promise<void>, as?: string) => Promise<void>
  /** whether somebody may change what is there */
  writes: (person: string) => boolean
  /** brings cards and events up to date if the document changed */
  refreshDav: () => Promise<void>
  /** as of which change they are */
  davState: () => string
  photoOf: (id: string | null | undefined) => CardModel['photo']
  storePhoto: (data: Uint8Array, mime: string) => string | null
  /** e-mail address → [person id, name] */
  mailUsers: () => Record<string, [string, string]>
  signIn: (request: Request) => Promise<Viewer | null>
}

/**
 * Contacts and calendar on the iPhone (how it asks: carddav.ts and caldav.ts). The tables cards and
 * events hold what it gets: every person and organisation as a vCard (without the photo, which is
 * added when sent) and every event. They are brought up to date from the document only when a request
 * comes and the document changed since; a card or event whose content changed gets the next sequence
 * number (= ctag / sync token).
 */
export class ForIphone {
  private book: Book

  constructor(book: Book) {
    this.book = book
  }

  writeDav(doc: Y.Doc) {
    this.writeCards(doc)
    this.writeEvents(doc)
    this.book.setMeta('davState', this.book.davState())
  }

  private writeCards(doc: Y.Doc) {
    const sql = this.book.sql
    let seq = Number(this.book.getMeta('cardSeq') ?? 0)
    const old = new Map(sql.exec<{ id: string; etag: string; deleted: number }>('SELECT id, etag, deleted FROM cards').toArray().map((r) => [r.id, r]))
    /** e-mail address → [person id, name]: who signs in with which address */
    const users: Record<string, [string, string]> = {}
    // an old address still signs in, but never instead of whom it belongs to now
    for (const old of [false, true])
      for (const [id, t] of liveThings(doc, KIND.person))
        for (const [, p] of propsOf(t, 'email')) if (propEnded(p) === old && propValue(p).trim()) users[propValue(p).trim().toLowerCase()] ??= [id, displayName(t)]
    const now = Date.now()
    this.book.transaction(() => {
      for (const [id, t] of getRoots(doc).things) {
        const kind = t.get('kind')
        if ((kind !== KIND.person && kind !== KIND.org) || t.get('deletedAt')) continue
        const model = modelOf(doc, id, t)
        const photoId = currentPhoto(t) ?? null
        const vcard = toVCard(id, model)
        const etag = hash(`${vcard}|${photoId ?? ''}`)
        const prev = old.get(id)
        old.delete(id)
        if (prev && prev.etag === etag && !prev.deleted) continue
        seq++
        sql.exec(
          `INSERT INTO cards (id, etag, vcard, photo_id, seq, deleted) VALUES (?, ?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET etag = excluded.etag, vcard = excluded.vcard, photo_id = excluded.photo_id, seq = excluded.seq, deleted = 0`,
          id, etag, vcard, photoId, seq,
        )
        sql.exec('INSERT OR IGNORE INTO card_versions (id, etag, vcard, photo_id, created_at) VALUES (?, ?, ?, ?, ?)', id, etag, vcard, photoId, now)
      }
      for (const [id, r] of old) {
        if (r.deleted) continue
        seq++
        sql.exec('UPDATE cards SET deleted = 1, seq = ? WHERE id = ?', seq, id)
      }
      this.book.setMeta('cardSeq', String(seq))
      this.book.setMeta('cardUsers', JSON.stringify(users))
    })
  }

  async dav(request: Request): Promise<Response> {
    const who = await this.book.signIn(request)
    if (!who) return unauthorized()
    const { id: userId, name: userName } = who
    const sql = this.book.sql
    const store: DavStore = {
      userName,
      seq: () => Number(this.book.getMeta('cardSeq') ?? 0),
      cards: () => sql.exec<{ id: string; etag: string }>('SELECT id, etag FROM cards WHERE deleted = 0').toArray(),
      changes: (since) =>
        sql
          .exec<{ id: string; etag: string; deleted: number }>('SELECT id, etag, deleted FROM cards WHERE seq > ? ORDER BY seq', since)
          .toArray()
          .map((r) => ({ id: r.id, etag: r.etag, deleted: !!r.deleted })),
      card: (id) => {
        const row = sql.exec<{ etag: string; vcard: string; photo_id: string | null }>('SELECT etag, vcard, photo_id FROM cards WHERE id = ? AND deleted = 0', id).toArray()[0]
        return row ? { id, etag: row.etag, vcard: withPhoto(row.vcard, this.book.photoOf(row.photo_id)) } : undefined
      },
      put: (id, body, ifMatch, ifNoneMatch) => this.davPut(userId, id, body, ifMatch, ifNoneMatch),
      remove: (id) => this.davDelete(userId, id),
    }
    return handleDav(request, store)
  }

  /**
   * A card changed or created on the iPhone. Only the difference to the card the iPhone had
   * (If-Match → that version) is applied, so changes made in the app meanwhile are kept.
   * No ETag in the answer: the server stores its own version, which the iPhone then fetches.
   */
  private async davPut(user: string, id: string, body: string, ifMatch: string | null, ifNoneMatch: string | null) {
    if (!this.book.writes(user)) return readOnly()
    const sql = this.book.sql
    const row = sql.exec<{ etag: string; vcard: string; photo_id: string | null; deleted: number }>('SELECT etag, vcard, photo_id, deleted FROM cards WHERE id = ?', id).toArray()[0]
    if (row?.deleted) return new Response('Deleted in the app', { status: 412 })
    if (row && ifNoneMatch?.trim() === '*') return new Response('Exists', { status: 412 })
    if (!row && ifMatch) return new Response('Not found', { status: 412 })
    let next: CardModel
    try {
      next = parseVCard(body)
    } catch {
      return new Response('Invalid vCard', { status: 400 })
    }
    if (row) {
      const version = ifMatch ? sql.exec<{ vcard: string; photo_id: string | null }>('SELECT vcard, photo_id FROM card_versions WHERE id = ? AND etag = ?', id, ifMatch).toArray()[0] : row
      if (!version) return new Response('Unknown version', { status: 412 })
      const base = parseVCard(version.vcard)
      base.photo = this.book.photoOf(version.photo_id)
      await this.book.withDocument((doc) => applyCard(doc, user, id, base, next, this.book.storePhoto), user)
    } else {
      if (!/^[A-Za-z0-9_.-]{1,128}$/.test(id)) return new Response('Invalid name', { status: 400 })
      let exists = false
      await this.book.withDocument((doc) => {
        exists = getRoots(doc).things.has(id)
        if (!exists) createFromCard(doc, user, id, next, this.book.storePhoto)
      }, user)
      if (exists) return new Response('Exists', { status: 412 })
    }
    await this.book.refreshDav()
    return new Response(null, { status: row ? 204 : 201 })
  }

  private async davDelete(user: string, id: string) {
    const row = this.book.sql.exec<{ deleted: number }>('SELECT deleted FROM cards WHERE id = ?', id).toArray()[0]
    if (!row || row.deleted) return new Response('Not found', { status: 404 })
    if (CARDDAV_DELETES) {
      if (!this.book.writes(user)) return readOnly()
      await this.book.withDocument((doc) => softDeleteThing(doc, user, id), user)
      await this.book.refreshDav()
      return new Response(null, { status: 204 })
    }
    // ignored: the card counts as changed, so the iPhone downloads it again with the next sync
    const seq = Number(this.book.getMeta('cardSeq') ?? 0) + 1
    this.book.sql.exec('UPDATE cards SET seq = ? WHERE id = ?', seq, id)
    this.book.setMeta('cardSeq', String(seq))
    return new Response(null, { status: 204 })
  }

  // ---------------------------------------------------------------- CalDAV (events in the iPhone's calendar, see caldav.ts)

  /** Addresses as of the last writeCards. */
  private mails(): Mails {
    const users = this.book.mailUsers()
    const first = new Map<string, string>()
    for (const [mail, [id]] of Object.entries(users)) if (!first.has(id)) first.set(id, mail)
    return { idOf: (mail) => users[mail]?.[0], mailOf: (id) => first.get(id) }
  }

  /** Changes with everything any device gets of an event, also with someone's alarms. */
  private eventTag(id: string, data: string, bump: number) {
    const extras = this.book.sql.exec<{ data: string }>(`SELECT owner || data AS data FROM event_extras WHERE id = ? AND owner != '' ORDER BY owner`, id).toArray()
    return hash([data, ...extras.map((r) => r.data), bump].join('|'))
  }

  private writeEvents(doc: Y.Doc) {
    const sql = this.book.sql
    const mails = this.mails()
    matchGuestEmails(doc, mails)
    let seq = Number(this.book.getMeta('eventSeq') ?? 0)
    const old = new Map(sql.exec<{ id: string; etag: string; deleted: number; bump: number }>('SELECT id, etag, deleted, bump FROM events').toArray().map((r) => [r.id, r]))
    const shared = new Map(sql.exec<{ id: string; data: string }>(`SELECT id, data FROM event_extras WHERE owner = ''`).toArray().map((r) => [r.id, JSON.parse(r.data) as Extras]))
    const people: CalPerson[] = []
    const now = Date.now()
    this.book.transaction(() => {
      for (const [id, t] of getRoots(doc).things) {
        if (t.get('deletedAt')) continue
        if (t.get('kind') === KIND.person) {
          const name = displayName(t)
          const more = [...propsOf(t, 'nickname'), ...propsOf(t, 'email')].map(([, p]) => propValue(p).trim()).join(' ')
          people.push({ id, name, mail: mails.mailOf(id) ?? standIn(id, name), more })
        }
        if (t.get('kind') !== KIND.event) continue
        const prev = old.get(id)
        let event: EventData | null
        try {
          event = eventData(doc, id, t, mails, shared.get(id) ?? {})
        } catch (err) {
          // one odd event must not stop the others, or the contacts: it stays as it was
          console.error('event', id, err)
          old.delete(id)
          continue
        }
        if (!event) continue // no known day: not in the calendar
        old.delete(id)
        const data = JSON.stringify(event)
        const etag = this.eventTag(id, data, prev?.bump ?? 0)
        if (prev && prev.etag === etag && !prev.deleted) continue
        seq++
        sql.exec(
          `INSERT INTO events (id, etag, data, seq, deleted) VALUES (?, ?, ?, ?, 0)
           ON CONFLICT(id) DO UPDATE SET etag = excluded.etag, data = excluded.data, seq = excluded.seq, deleted = 0`,
          id, etag, data, seq,
        )
        sql.exec('INSERT OR IGNORE INTO event_versions (id, etag, data, created_at) VALUES (?, ?, ?, ?)', id, etag, data, now)
      }
      for (const [id, r] of old) {
        if (r.deleted) continue
        seq++
        sql.exec('UPDATE events SET deleted = 1, seq = ? WHERE id = ?', seq, id)
      }
      this.book.setMeta('eventSeq', String(seq))
      this.book.setMeta('eventPeople', JSON.stringify(people))
    })
  }

  async caldav(request: Request): Promise<Response> {
    const user = await this.book.signIn(request)
    if (!user) return unauthorized()
    const sql = this.book.sql
    type Ref = { id: string; etag: string; deleted: number }
    const store: CalStore = {
      user,
      seq: () => Number(this.book.getMeta('eventSeq') ?? 0),
      events: (since) =>
        (since === undefined ? sql.exec<Ref>('SELECT id, etag, deleted FROM events WHERE deleted = 0') : sql.exec<Ref>('SELECT id, etag, deleted FROM events WHERE seq > ? ORDER BY seq', since))
          .toArray()
          .map((r) => ({ ...r, deleted: !!r.deleted })),
      event: (id) => {
        const row = sql.exec<{ etag: string; data: string }>('SELECT etag, data FROM events WHERE id = ? AND deleted = 0', id).toArray()[0]
        if (!row) return undefined
        const own = sql.exec<{ data: string }>('SELECT data FROM event_extras WHERE id = ? AND owner = ?', id, user.id).toArray()[0]
        return { id, etag: row.etag, deleted: false, ics: toICS(id, JSON.parse(row.data) as EventData, user, own ? (JSON.parse(own.data) as string[]) : []) }
      },
      put: (id, body, ifMatch, ifNoneMatch) => this.calPut(user, id, body, ifMatch, ifNoneMatch),
      remove: async (id) => this.calDelete(id),
      people: () => JSON.parse(this.book.getMeta('eventPeople') ?? '[]') as CalPerson[],
      color: { get: () => this.book.getMeta(`calendarColor ${user.id}`), set: (v) => this.book.setMeta(`calendarColor ${user.id}`, v) },
    }
    return handleCalDav(request, store)
  }

  /**
   * An event changed or entered on the iPhone. As for contacts only the difference to the version it
   * had is applied, and there is no ETag in the answer: the iPhone then fetches what became of it.
   */
  private async calPut(user: Viewer, id: string, body: string, ifMatch: string | null, ifNoneMatch: string | null) {
    if (!this.book.writes(user.id)) return readOnly()
    const sql = this.book.sql
    const row = sql.exec<{ etag: string; data: string; deleted: number }>('SELECT etag, data, deleted FROM events WHERE id = ?', id).toArray()[0]
    if (row?.deleted) return new Response('Deleted in the app', { status: 412 })
    if (row && ifNoneMatch?.trim() === '*') return new Response('Exists', { status: 412 })
    if (!row && ifMatch) return new Response('Not found', { status: 412 })
    if (body.length > MAX_ICS) return new Response('Too large', { status: 413 })
    let next: ReadEvent
    try {
      next = readICS(body)
    } catch {
      return new Response('Invalid calendar', { status: 400 })
    }
    const version = !row || !ifMatch ? row : sql.exec<{ data: string }>('SELECT data FROM event_versions WHERE id = ? AND etag = ?', id, ifMatch).toArray()[0]
    if (row && !version) return new Response('Unknown version', { status: 412 })
    if (!row && !/^[\w.@+-]{1,200}$/.test(id)) return new Response('Invalid name', { status: 400 })
    let exists = false
    await this.book.withDocument((doc) => {
      const old = sql.exec<{ data: string }>(`SELECT data FROM event_extras WHERE id = ? AND owner = ''`, id).toArray()[0]
      let extras: Extras
      if (version) {
        const data = JSON.parse(version.data) as EventData
        extras = applyEvent(doc, user.id, id, this.mails(), data, toICS(id, data, user), next, old ? (JSON.parse(old.data) as Extras) : {})
      } else {
        exists = getRoots(doc).things.has(id)
        if (exists) return
        extras = createFromICS(doc, user.id, id, this.mails(), next)
      }
      const keep = (owner: string, data: unknown) =>
        sql.exec('INSERT INTO event_extras (id, owner, data) VALUES (?, ?, ?) ON CONFLICT(id, owner) DO UPDATE SET data = excluded.data', id, owner, JSON.stringify(data))
      keep('', extras)
      keep(user.id, next.own)
      this.writeDav(doc)
    }, user.id)
    if (exists) return new Response('Exists', { status: 412 })
    return new Response(null, { status: row ? 204 : 201 })
  }

  /** Deleting on the iPhone is off for now (as for contacts, decided 2026-12): the event comes back with the next sync. */
  private calDelete(id: string) {
    const row = this.book.sql.exec<{ data: string; deleted: number; bump: number }>('SELECT data, deleted, bump FROM events WHERE id = ?', id).toArray()[0]
    if (!row || row.deleted) return new Response('Not found', { status: 404 })
    const seq = Number(this.book.getMeta('eventSeq') ?? 0) + 1
    const etag = this.eventTag(id, row.data, row.bump + 1)
    this.book.transaction(() => {
      this.book.sql.exec('UPDATE events SET seq = ?, etag = ?, bump = bump + 1 WHERE id = ?', seq, etag, id)
      this.book.sql.exec('INSERT OR IGNORE INTO event_versions (id, etag, data, created_at) VALUES (?, ?, ?, ?)', id, etag, row.data, Date.now())
      this.book.setMeta('eventSeq', String(seq))
    })
    return new Response(null, { status: 204 })
  }
}
