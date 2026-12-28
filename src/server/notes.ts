import * as Y from 'yjs'
import { isId } from '../model/ids'
import { getThing, isDeleted, liveThings, propsOf, propValue, removeProp, setProp } from '../model/ops'
import { type HistoryItem, type YProp, type YThing } from '../model/schema'
import type { Media } from '../model/media'
import type { Sql } from './ports'

/*
 * Notes are documents: each note of a person, event, connection ... has a document in the library
 * with the same id (props.noteOf says on what it is), and that is what people write in.
 *
 * The address book keeps the note too, always saying the same. So everything that only knows the
 * address book goes on as before: the iPhone (CardDAV, CalDAV), imports, the search, older versions
 * of the app, its backups. Whichever of the two was changed is carried over to the other here, on
 * the server and one after the other. `media_notes` knows what both said last; if both changed, the
 * document wins and the other stays among its versions.
 */

/** Who wrote something first and last, and what it said before. */
export type Origin = { by: string; at: number; changedBy: string; changedAt: number; before: HistoryItem[] }
export type NoteHost = {
  sql: Sql
  /** all documents of notes, also those in the trash */
  all: () => Media[]
  /** number of the last change of its text */
  seqOf: (id: string) => number
  read: (id: string) => string
  create: (id: string, on: string, text: string, n: Origin) => void
  write: (id: string, text: string, by: string) => void
  /** keeps a text among the versions */
  remember: (id: string, text: string, by: string, at: number) => void
  change: (id: string, f: (m: Media) => Media) => void
}
type Known = { id: string; thing: string; text: string; seq: number; live: number }

/** A note nobody wrote anything into is not kept longer. */
const EMPTY_TIME = 24 * 3600_000

export const notesTable = (sql: Sql) => void sql.exec('CREATE TABLE IF NOT EXISTS media_notes (id TEXT PRIMARY KEY, thing TEXT NOT NULL, text TEXT NOT NULL, seq INTEGER NOT NULL, live INTEGER NOT NULL)')

export function matchNotes(doc: Y.Doc, host: NoteHost) {
  const { sql } = host
  const known = new Map(sql.exec<Known>('SELECT * FROM media_notes').toArray().map((k) => [k.id, k]))
  const media = new Map(host.all().map((m) => [m.id, m]))
  const keep = (id: string, thing: string, text: string, live: boolean) => {
    const seq = host.seqOf(id), k = known.get(id)
    if (k && k.thing === thing && k.text === text && k.seq === seq && !!k.live === live) return
    sql.exec('INSERT OR REPLACE INTO media_notes (id, thing, text, seq, live) VALUES (?, ?, ?, ?, ?)', id, thing, text, seq, live ? 1 : 0)
  }
  /** Both say the same now; here without the signs of mentions (`@{ID}`), which only the document has. */
  const same = (id: string, on: string, t: YThing, by: string) => {
    const text = host.read(id), p = propsOf(t, 'note').find(([x]) => x === id)?.[1]
    if (p && propValue(p) !== text) setProp(doc, by, t, id, 'value', text)
    keep(id, on, text, true)
  }
  const found = new Map<string, { on: string; t: YThing; p: YProp }>()
  for (const [on, t] of liveThings(doc)) for (const [id, p] of propsOf(t, 'note')) if (isId(id)) found.set(id, { on, t, p })

  for (const [id, { on, t, p }] of found) {
    const k = known.get(id), said = propValue(p), by = str(p.get('updatedBy')) || str(p.get('createdBy')), at = Number(p.get('updatedAt')) || Date.now()
    let m = media.get(id)
    if (!m) {
      if (!said.trim()) continue
      host.create(id, on, said, { by: str(p.get('createdBy')), at: Number(p.get('createdAt')) || at, changedBy: by, changedAt: at, before: (p.get('history') as Y.Array<HistoryItem> | undefined)?.toArray() ?? [] })
      same(id, on, t, by)
      continue
    }
    if (m.deletedAt) {
      if (k?.live) {
        // the document was put into the trash
        removeProp(doc, m.updatedBy, t, id)
        keep(id, on, said, false)
        continue
      }
      // the note was brought back
      host.change(id, (x) => ({ ...x, deletedAt: undefined, updatedAt: Date.now(), updatedBy: by }))
    }
    if (m.props.noteOf !== on) host.change(id, (x) => ({ ...x, props: { ...x.props, noteOf: on } }))
    if (k && k.text === said && k.seq === host.seqOf(id)) {
      keep(id, on, said, true)
      if (!said.trim() && Date.now() - Math.max(m.updatedAt, at) > EMPTY_TIME) {
        removeProp(doc, by, t, id)
        host.change(id, (x) => ({ ...x, deletedAt: Date.now() }))
        keep(id, on, said, false)
      }
      continue
    }
    const text = host.read(id)
    if (text !== said) {
      if (k ? text === k.text || k.seq === host.seqOf(id) : !text) host.write(id, said, by)
      else {
        if (said.trim() && k && said !== k.text) host.remember(id, said, by, at)
        m = host.all().find((x) => x.id === id) ?? m
        setProp(doc, m.updatedBy || by, t, id, 'value', text)
      }
    }
    same(id, on, t, by)
  }

  for (const k of known.values()) {
    if (found.has(k.id)) continue
    const t = getThing(doc, k.thing), m = media.get(k.id)
    // with a person in the trash everything stays as it is, for when they come back
    if (!t || isDeleted(t) || !m) continue
    const p = (t.get('props') as Y.Map<YProp> | undefined)?.get(k.id)
    if (k.live) {
      if (!m.deletedAt) host.change(k.id, (x) => ({ ...x, deletedAt: Date.now(), updatedAt: Date.now(), updatedBy: str(p?.get('deletedBy')) || x.updatedBy }))
      keep(k.id, k.thing, k.text, false)
    } else if (!m.deletedAt && p?.get('deletedAt')) {
      // the document was taken out of the trash
      const text = host.read(k.id)
      doc.transact(() => {
        p.delete('deletedAt')
        p.delete('deletedBy')
      })
      setProp(doc, m.updatedBy, t, k.id, 'value', text)
      keep(k.id, k.thing, text, true)
    }
  }
}
const str = (x: unknown) => (typeof x === 'string' ? x : '')
