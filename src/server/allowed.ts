import type { ServerKind } from './kinds'
import type { Sql } from './ports'

/*
 * Which other servers may bring something here. Whoever connects two servers says the password at one
 * of them; that one fetches everything from the other. So that things flow the other way, too,
 * somebody who is signed in to the other one says yes there, once.
 *
 * It is a question between servers that get along, so that no address book fills up with another one
 * by mistake. Whoever has the password could change everything anyway, as every device can.
 */

export type Allowed = { id: string; name: string; kind: ServerKind; /** undefined: nobody answered yet */ ok?: boolean; at: number }
type Row = { id: string; name: string; kind: ServerKind; ok: number | null; at: number }

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { 'content-type': 'application/json' } })

export class AllowedServers {
  private host: { sql: Sql; /** before something new flows in */ backup: () => Promise<void>; /** the others hear of the answer */ tell: () => void }
  constructor(host: AllowedServers['host']) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS allowed (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER, at INTEGER NOT NULL)')
  }
  private rows = (): Allowed[] => this.host.sql.exec<Row>('SELECT * FROM allowed ORDER BY at DESC').toArray().map(({ ok, ...r }) => ({ ...r, ...(ok === null ? {} : { ok: !!ok }) }))

  async request(request: Request, path: string): Promise<Response | undefined> {
    const { sql, backup, tell } = this.host
    if (path === '/media/allowed' && request.method === 'GET') return json(this.rows())
    if (request.method !== 'POST' || !/^\/media\/allowed(\/ask)?$/.test(path)) return undefined
    const { id, name = '', kind, ok } = ((await request.json().catch(() => ({}))) ?? {}) as Partial<Allowed>
    if (typeof id !== 'string' || !id || id.length > 60) return new Response('Bad id', { status: 400 })
    const known = this.rows().find((r) => r.id === id)
    if (path.endsWith('/ask')) {
      if (!known || known.name !== name) sql.exec('INSERT INTO allowed (id, name, kind, ok, at) VALUES (?, ?, ?, NULL, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, kind = excluded.kind', id, String(name).slice(0, 100), kind === 'relay' ? kind : 'archive', Date.now())
      if (!known) tell()
      return json({ ok: !!known?.ok })
    }
    if (ok && !known?.ok) await backup()
    sql.exec('INSERT INTO allowed (id, name, kind, ok, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET ok = excluded.ok', id, String(name).slice(0, 100), kind === 'relay' ? kind : 'archive', ok ? 1 : 0, Date.now())
    tell()
    return json(this.rows())
  }
}
