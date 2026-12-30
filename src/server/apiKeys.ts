import type { Sql } from './ports'
import type * as Y from 'yjs'
import { apiKeys, isLive, KEY_PREFIX, MAX_DAYS, type ApiKey } from '../model/apiKeys'
import { DAY } from './backups'

/*
 * Who a request with an API key is. The keys themselves come from the address book (src/model/apiKeys.ts),
 * where only their hash is; here is what a device must not decide:
 *
 * - `seen`: when the server first met a key. It ends a quarter after that, whatever the address book says.
 * - `revoked`: once switched off, a key stays off.
 * - how often somebody may try wrong ones.
 */

const TRIES = 20, TRIES_TIME = 10 * 60_000
/** so many requests a minute with one key */
const PER_MINUTE = 240

type Row = { hash: string; id: string; seen: number; used: number; revoked: number }
export type Who = { key: ApiKey; hash: string }

export class KeyRing {
  private sql: Sql
  private wrong = new Map<string, { n: number; until: number }>()
  private rate = new Map<string, { n: number; until: number }>()
  /** the state of the address book an unknown key was last looked for in */
  private looked = ''

  constructor(sql: Sql) {
    this.sql = sql
    sql.exec(`CREATE TABLE IF NOT EXISTS api_keys (hash TEXT PRIMARY KEY, id TEXT NOT NULL, seen INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0, revoked INTEGER NOT NULL DEFAULT 0)`)
  }

  private row = (hash: string) => this.sql.exec<Row>('SELECT * FROM api_keys WHERE hash = ?', hash).toArray()[0]

  private static count(m: Map<string, { n: number; until: number }>, id: string, time: number) {
    const now = Date.now(), e = m.get(id)
    if (m.size > 5000) for (const [k, v] of m) if (v.until < now) m.delete(k)
    if (!e || e.until < now) m.set(id, { n: 1, until: now + time })
    else e.n++
    return m.get(id)!.n
  }
  /** Too many wrong ones from there. */
  blocked(ip: string) {
    const e = this.wrong.get(ip)
    return !!e && e.until > Date.now() && e.n >= TRIES
  }
  failed(ip: string) {
    KeyRing.count(this.wrong, ip, TRIES_TIME)
  }
  tooMany = (hash: string) => KeyRing.count(this.rate, hash, 60_000) > PER_MINUTE

  /** Met before (it may have ended since). */
  known = (hash: string) => !!this.row(hash)
  /** Whether it is worth loading the address book for an unknown key: only if that changed since the last one. */
  worthLooking(state: string) {
    if (this.looked === state) return false
    this.looked = state
    return true
  }

  /** Notes every key of a document: their time runs from the first request the server gets after they were made. */
  meet(doc: Y.Doc, now = Date.now()) {
    const all = apiKeys(doc)
    for (const k of all) {
      this.sql.exec('INSERT OR IGNORE INTO api_keys (hash, id, seen) VALUES (?, ?, ?)', k.hash, k.id, now)
      if (k.revokedAt) this.sql.exec('UPDATE api_keys SET revoked = 1 WHERE hash = ? AND revoked = 0', k.hash)
    }
    return all
  }

  /** The key with this hash if it may be used now. `doc`: what its person sees, so only their keys. */
  find(doc: Y.Doc, hash: string): Who | undefined {
    const now = Date.now(), all = this.meet(doc, now)
    const key = all.find((k) => k.hash === hash), row = this.row(hash)
    if (!key || !row || row.revoked || row.seen + MAX_DAYS * DAY < now || !isLive(doc, key, now)) return undefined
    if (now - row.used > 60_000) this.sql.exec('UPDATE api_keys SET used = ? WHERE hash = ?', now, hash)
    return { key, hash }
  }

  /** When each was last used, for the list in the app. */
  usage = () => Object.fromEntries(this.sql.exec<{ id: string; used: number }>('SELECT id, used FROM api_keys WHERE used > 0').toArray().map((r) => [r.id, r.used]))
}

export const looksLikeKey = (s: string) => s.startsWith(KEY_PREFIX) && s.length >= KEY_PREFIX.length + 40 && s.length < 100
