import type { Sql } from './ports'

/** one place's map data (a big city with its surroundings is a few hundred KB) */
const MAX_GEO_BYTES = 2_000_000

/** Map data of the places in the address book: a cache all devices share, not part of the document (src/model/geoData.ts). */
export class MapData {
  private has: { sql: Sql; transaction: <T>(f: () => T) => T; tell: (data: unknown) => void }

  constructor(has: MapData['has']) {
    this.has = has
  }

  /** From another server; what is newer here stays. Gives what is new. */
  take(entries: { key: string; at?: number }[]): string[] {
    const sql = this.has.sql, news: string[] = []
    let at = Math.max(Date.now(), sql.exec<{ n: number }>('SELECT COALESCE(MAX(updated_at), 0) AS n FROM geo').toArray()[0].n)
    this.has.transaction(() => {
      for (const e of entries) {
        const own = sql.exec<{ data: string }>('SELECT data FROM geo WHERE key = ?', e.key).toArray()[0]?.data, data = JSON.stringify(e)
        if (own === data || (own && ((JSON.parse(own) as { at?: number }).at ?? 0) > (e.at ?? 0))) continue
        news.push(e.key)
        sql.exec('INSERT INTO geo (key, data, size, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data, size = excluded.size, updated_at = excluded.updated_at', e.key, data, data.length, ++at)
      }
    })
    if (news.length) this.has.tell({ geo: true })
    return news
  }

  /** Everything changed since a time, or one entry to store. */
  async request(request: Request, path: string): Promise<Response | undefined> {
    const { sql } = this.has
    if (path === '/geo' && request.method === 'GET') {
      const since = Number(new URL(request.url).searchParams.get('since') ?? 0) || 0
      const rows = sql.exec<{ data: string; updated_at: number }>('SELECT data, updated_at FROM geo WHERE updated_at > ? ORDER BY updated_at LIMIT 300', since).toArray()
      const until = rows.length ? rows[rows.length - 1].updated_at : since
      return new Response(`{"until":${until},"more":${rows.length === 300},"entries":[${rows.map((r) => r.data).join(',')}]}`, { headers: { 'content-type': 'application/json' } })
    }
    const geoEntry = path.match(/^\/geo\/(.+)$/)
    if (geoEntry && request.method === 'PUT') {
      const key = decodeURIComponent(geoEntry[1])
      const data = await request.text()
      if (key.length > 400 || data.length > MAX_GEO_BYTES) return new Response('Too large', { status: 413 })
      try {
        const e = JSON.parse(data) as { key?: string; v?: number }
        if (e.key !== key || typeof e.v !== 'number') return new Response('Bad entry', { status: 400 })
      } catch {
        return new Response('Bad entry', { status: 400 })
      }
      if (sql.exec('SELECT 1 FROM geo WHERE key = ? AND data = ?', key, data).toArray().length) return new Response(null, { status: 204 })
      const last = sql.exec<{ n: number }>('SELECT COALESCE(MAX(updated_at), 0) AS n FROM geo').toArray()[0].n
      sql.exec(
        'INSERT INTO geo (key, data, size, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET data = excluded.data, size = excluded.size, updated_at = excluded.updated_at',
        key,
        data,
        data.length,
        Math.max(Date.now(), last + 1),
      )
      return new Response(null, { status: 204 })
    }
  }
}
