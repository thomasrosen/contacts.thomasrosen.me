import { uid } from '../model/ids'
import { importPublic, SESSION_DAYS, signedText, TOKEN, verify, type Opened, type Renewal, type ServerIs, type SignIn } from '../model/session'
import { DAY } from './backups'
import { netOf, type Guesses, type Password } from './password'
import type { Sql } from './ports'
import type { Signer } from './signed'

/*
 * Who may come in: every browser and every archive has a session of its own. The password is said
 * once, to open it, and kept nowhere.
 *
 * - The one who signs in makes a pair of keys and says the public one. What it shows from then on is a
 *   token that is good for half an hour; for a new one it signs a request with its key.
 * - With every new token the keys change, too. Whoever copied the old ones has nothing after that. And
 *   if keys that were replaced are used once more, somebody else has a copy: the session ends for both.
 * - It ends 4 weeks after it was used last, and all of them when the password is changed.
 *
 * What the app does for it is in src/model/session.ts.
 */

/** a clock may be wrong by so much; else it is told the time and asks again */
const CLOCK = 5 * 60_000

type Row = { id: string; name: string; kind: string; key: string; prev: string | null; at: number; used: number }
export type SessionInfo = { id: string; name: string; kind: string; at: number; used: number; /** the one that asks */ own?: boolean }
type Token = { s: string; until: number }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const none = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })
/** What somebody shows to come in: a token, or the password (versions from before there were sessions, and scripts). */
export const shownBy = (request: Request) => new URL(request.url).searchParams.get('key') ?? request.headers.get('x-access-key') ?? ''

type SessionsHost = {
  sql: Sql
  signer: Signer
  password?: Password
  guesses: Guesses
  server: () => ServerIs
  /** its connections end */
  ended: (id: string) => void
}

export class Sessions {
  private host: SessionsHost
  constructor(host: SessionsHost) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, prev TEXT, at INTEGER NOT NULL, used INTEGER NOT NULL)')
  }

  private row = (id: string) => {
    const r = this.host.sql.exec<Row>('SELECT * FROM sessions WHERE id = ?', id).toArray()[0]
    return r && r.used + SESSION_DAYS * DAY > Date.now() ? r : undefined
  }
  private end(id: string) {
    this.host.sql.exec('DELETE FROM sessions WHERE id = ?', id)
    this.host.ended(id)
  }
  /** Those nobody used for long go; all of them if the password is another one now. */
  daily() {
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions WHERE used < ?', Date.now() - SESSION_DAYS * DAY).toArray()) this.end(id)
  }
  endAll() {
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions').toArray()) this.end(id)
  }

  private async tokenFor(id: string): Promise<Opened> {
    const until = Date.now() + TOKEN
    return { session: id, token: await this.host.signer.sign('session', { s: id, until } satisfies Token), until, server: this.host.server() }
  }
  /** The session behind a token that is still good. */
  async of(shown: string): Promise<string | undefined> {
    const t = shown.includes('.') ? await this.host.signer.read<Token>('session', shown) : undefined
    return t && t.until > Date.now() && this.row(t.s) ? t.s : undefined
  }

  /** 200: may come in. Only wrong passwords are counted, not tokens that are over. */
  private async mayEnter(password: string, ip: string): Promise<200 | 401 | 429> {
    const { password: right, guesses } = this.host, from = `app ${netOf(ip)}`
    if (!right) return 200
    if (!password) return 401
    if (guesses.blocked(from)) return 429
    if (await right.is(password)) {
      guesses.passed(from)
      return 200
    }
    // what looks like a token was one
    if (!/^[\w-]{20,}\.[\w-]{43}$/.test(password)) await guesses.failed(from, password)
    return 401
  }

  async request(request: Request, path: string, ip: string): Promise<Response | undefined> {
    const { method } = request, { sql } = this.host
    const body = method === 'POST' && path !== '/api/session/check' ? ((await request.json().catch(() => undefined)) as object | undefined) : {}
    if (!body || typeof body !== 'object') return none(400)
    // for the door (http.ts)
    if (path === '/api/session/check' && method === 'POST') {
      const shown = shownBy(request)
      if (await this.of(shown)) return none(204)
      const may = await this.mayEnter(shown, ip)
      return none(may === 200 ? 204 : may)
    }
    if (path === '/api/session' && method === 'POST') {
      const { password = '', name = '', kind = 'device', key } = body as SignIn, may = await this.mayEnter(String(password), ip)
      if (may !== 200) return none(may)
      if (!(await importPublic(key))) return none(400)
      const id = uid((x) => !!this.row(x)), now = Date.now()
      sql.exec('INSERT INTO sessions (id, name, kind, key, prev, at, used) VALUES (?, ?, ?, ?, NULL, ?, ?)', id, String(name).slice(0, 100), kind === 'archive' ? kind : 'device', key, now, now)
      return json(await this.tokenFor(id))
    }
    if (path === '/api/session/renew' && method === 'POST') return this.renew(body as Renewal)
    // from here on for those that are in
    if (path === '/api/session/server' && method === 'GET') return json(this.host.server())
    if (path === '/api/sessions' && method === 'GET') {
      const own = await this.of(shownBy(request))
      return json(sql.exec<{ id: string; name: string; kind: string; at: number; used: number }>('SELECT id, name, kind, at, used FROM sessions WHERE used > ? ORDER BY used DESC', Date.now() - SESSION_DAYS * DAY).toArray().map((s): SessionInfo => ({ ...s, ...(s.id === own ? { own: true } : {}) })))
    }
    if (path === '/api/session/end' && method === 'POST') {
      const { id = await this.of(shownBy(request)) } = body as { id?: string }
      if (id) this.end(id)
      return none(204)
    }
    return undefined
  }

  private async renew({ session, next, at, sig }: Renewal): Promise<Response> {
    const row = this.row(String(session)), text = signedText(String(session), String(next), Number(at))
    if (!row) return none(401)
    const by = (await verify(row.key, text, sig)) ? 'key' : row.prev && (await verify(row.prev, text, sig)) ? 'prev' : undefined
    if (!by) return none(401)
    if (!(Math.abs(Date.now() - at) < CLOCK)) return json({ now: Date.now() }, 409)
    if (by === 'prev' && next !== row.key) {
      // keys that were replaced: there is a copy, and nobody knows which of the two is the right one
      this.end(row.id)
      return none(401)
    }
    if (by === 'key' && (next === row.key || !(await importPublic(next)))) return none(400)
    // else it asks once more because the answer got lost
    if (by === 'key') this.host.sql.exec('UPDATE sessions SET key = ?, prev = ?, used = ? WHERE id = ? AND key = ?', next, row.key, Date.now(), row.id, row.key)
    return json(await this.tokenFor(row.id))
  }
}
