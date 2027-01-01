/*
 * How often who looked at what, and how often who changed a photo or file (changes to everything
 * else are in the document itself). Small counters in a table of their own: in the document every
 * new number would leave the old one behind for good.
 *
 * A device sends what it counted as a batch with an id; a batch that arrives twice counts once.
 * `at` is when that was last, for what is relevant now (src/model/matters.ts); 0 or missing: not known, as from
 * servers and apps before 2.32.
 */

import type { Sql } from './ports'

const PAGE = 5000
const DAY = 24 * 60 * 60 * 1000
const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })

export type UsageRow = [thing: string, who: string, views: number, changes: number, at?: number]

/** A moment somebody else says: never one that is still to come. */
const momentOf = (at: unknown) => (typeof at === 'number' && at > 0 ? Math.min(Math.round(at), Date.now()) : 0)

export class Usage {
  private sql: Sql
  private transaction: <T>(f: () => T) => T
  constructor(sql: Sql, transaction: <T>(f: () => T) => T) {
    this.sql = sql
    this.transaction = transaction
    sql.exec(`CREATE TABLE IF NOT EXISTS usage (thing TEXT NOT NULL, who TEXT NOT NULL, views INTEGER NOT NULL DEFAULT 0, changes INTEGER NOT NULL DEFAULT 0, seq INTEGER NOT NULL, PRIMARY KEY (thing, who))`)
    sql.exec(`CREATE INDEX IF NOT EXISTS usage_seq ON usage (seq)`)
    if (!sql.exec<{ name: string }>('PRAGMA table_info(usage)').toArray().some((c) => c.name === 'at')) sql.exec('ALTER TABLE usage ADD COLUMN at INTEGER NOT NULL DEFAULT 0')
    sql.exec(`CREATE TABLE IF NOT EXISTS usage_batches (id TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`)
  }

  private last() {
    return this.sql.exec<{ n: number }>('SELECT COALESCE(MAX(seq), 0) AS n FROM usage').toArray()[0].n
  }

  add(thing: string, who: string, views: number, changes: number, at = Date.now()) {
    if (!who) return
    this.sql.exec(
      `INSERT INTO usage (thing, who, views, changes, at, seq) VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(thing, who) DO UPDATE SET views = views + excluded.views, changes = changes + excluded.changes, at = MAX(at, excluded.at), seq = excluded.seq`,
      thing, who, views, changes, at, this.last() + 1,
    )
  }

  /** Counts at least so many: those of several servers become one, whatever way they come. Gives what is different now. */
  most(rows: UsageRow[]): UsageRow[] {
    const news: UsageRow[] = []
    this.transaction(() => {
      let seq = this.last()
      for (const row of rows) {
        const [thing, who, views, changes] = row
        if (typeof thing !== 'string' || !who || !Number.isInteger(views) || !Number.isInteger(changes)) continue
        const at = momentOf(row[4])
        const own = this.sql.exec<{ views: number; changes: number; at: number }>('SELECT views, changes, at FROM usage WHERE thing = ? AND who = ?', thing, who).toArray()[0]
        if (own && own.views >= views && own.changes >= changes && own.at >= at) continue
        const next = [Math.max(own?.views ?? 0, views), Math.max(own?.changes ?? 0, changes), Math.max(own?.at ?? 0, at)] as const
        this.sql.exec('INSERT INTO usage (thing, who, views, changes, at, seq) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(thing, who) DO UPDATE SET views = excluded.views, changes = excluded.changes, at = excluded.at, seq = excluded.seq', thing, who, ...next, ++seq)
        news.push([thing, who, ...next])
      }
    })
    return news
  }

  /** The numbers another server has, and on top of them what is only counted here yet. */
  take(rows: UsageRow[], waiting: { who: string; views: Record<string, number> }[]) {
    this.transaction(() => {
      let seq = this.last()
      for (const [thing, who, views, changes, at] of rows) {
        // when it was last is the later of both: the other one may not know yet, or not at all
        this.sql.exec('INSERT INTO usage (thing, who, views, changes, at, seq) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(thing, who) DO UPDATE SET views = excluded.views, changes = excluded.changes, at = MAX(at, excluded.at), seq = excluded.seq', thing, who, views, changes, momentOf(at), ++seq)
        const more = waiting.reduce((n, b) => n + (b.who === who ? (b.views[thing] ?? 0) : 0), 0)
        if (more) this.add(thing, who, more, 0, 0), seq++
      }
    })
  }

  async request(request: Request): Promise<Response> {
    if (request.method === 'GET') {
      const since = Number(new URL(request.url).searchParams.get('since') ?? 0) || 0
      const rows = this.sql.exec<{ thing: string; who: string; views: number; changes: number; at: number; seq: number }>('SELECT thing, who, views, changes, at, seq FROM usage WHERE seq > ? ORDER BY seq LIMIT ?', since, PAGE).toArray()
      return json({ rows: rows.map((r): UsageRow => [r.thing, r.who, r.views, r.changes, r.at]), until: rows.at(-1)?.seq ?? since, more: rows.length === PAGE })
    }
    if (request.method !== 'POST') return new Response('Not allowed', { status: 405 })
    const { id, who, views, at, most } = (await request.json()) as { id?: string; who?: string; views?: Record<string, number>; /** when it was opened: it may arrive much later */ at?: number; most?: UsageRow[] }
    // another server (peers.ts)
    if (Array.isArray(most)) return json({ rows: this.most(most) })
    const list = Object.entries(views ?? {}).filter(([thing, n]) => thing.length <= 200 && Number.isInteger(n) && n > 0 && n < 100_000)
    if (!id || id.length > 60 || !who || who.length > 60 || list.length > 5000) return new Response('Bad batch', { status: 400 })
    this.transaction(() => {
      if (this.sql.exec('SELECT 1 FROM usage_batches WHERE id = ?', id).toArray().length) return
      this.sql.exec('INSERT INTO usage_batches (id, created_at) VALUES (?, ?)', id, Date.now())
      for (const [thing, n] of list) this.add(thing, who, n, 0, momentOf(at) || Date.now())
    })
    return new Response(null, { status: 204 })
  }

  daily() {
    this.sql.exec('DELETE FROM usage_batches WHERE created_at < ?', Date.now() - 90 * DAY)
  }
}
