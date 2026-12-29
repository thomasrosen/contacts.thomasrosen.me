import { uid } from '../model/ids'
import { importPublic, SESSION_DAYS, signedText, TOKEN, verify, type Opened, type Renewal, type ServerIs, type SignIn } from '../model/session'
import { Accounts, Refused } from './accounts'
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
 * - It ends 4 weeks after it was used last, and all that came in with the shared password when that is changed.
 * - Whoever has an account of their own (accounts.ts) says that password instead, and the session knows whose it is.
 *
 * What the app does for it is in src/model/session.ts.
 */

/** a clock may be wrong by so much; else it is told the time and asks again */
const CLOCK = 5 * 60_000

type Row = { id: string; name: string; kind: string; key: string; prev: string | null; at: number; used: number; person: string | null }
export type SessionInfo = { id: string; name: string; kind: string; /** whose account it is; without one it came in with the shared password */ person?: string; at: number; used: number; /** the one that asks */ own?: boolean }
type Token = { s: string; until: number }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const none = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })
/** What somebody shows to come in: the token of a session. Never the password: that is said once, to open one (`POST /api/session`), and stands in no address. */
export const shownBy = (request: Request) => new URL(request.url).searchParams.get('key') ?? request.headers.get('x-access-key') ?? ''

type SessionsHost = {
  sql: Sql
  signer: Signer
  password?: Password
  guesses: Guesses
  server: () => ServerIs
  /** who has which e-mail address in the address book; undefined: this server has no accounts */
  mails?: () => Promise<Record<string, [string, string]>>
  /** its connections end */
  ended: (id: string) => void
}

export class Sessions {
  private host: SessionsHost
  private accounts?: Accounts
  constructor(host: SessionsHost) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, prev TEXT, at INTEGER NOT NULL, used INTEGER NOT NULL, person TEXT)')
    if (!host.sql.exec<{ name: string }>('PRAGMA table_info(sessions)').toArray().some((c) => c.name === 'person')) host.sql.exec('ALTER TABLE sessions ADD COLUMN person TEXT')
    if (host.mails && host.password) this.accounts = new Accounts({ sql: host.sql, mails: host.mails, end: (person, but) => this.endOf(person, but) })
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
  /** All that came in with the shared password. */
  endShared() {
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions WHERE person IS NULL').toArray()) this.end(id)
  }
  private endOf(person: string, but = '') {
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions WHERE person = ? AND id <> ?', person, but).toArray()) this.end(id)
  }

  private async tokenFor(id: string): Promise<Opened> {
    const until = Date.now() + TOKEN, person = this.row(id)?.person
    return { session: id, token: await this.host.signer.sign('session', { s: id, until } satisfies Token), until, server: this.host.server(), ...(person ? { person } : {}) }
  }
  /** The session behind a token that is still good. */
  async of(shown: string): Promise<string | undefined> {
    const t = shown.includes('.') ? await this.host.signer.read<Token>('session', shown) : undefined
    return t && t.until > Date.now() && this.row(t.s) ? t.s : undefined
  }

  /** 200: the password is right, or there is none. `is`: whether it is, if it is not about the shared one. */
  private async mayEnter(password: string, ip: string, is?: () => Promise<boolean>, count = password): Promise<200 | 401 | 429> {
    const { password: right, guesses } = this.host, from = `app ${netOf(ip)}`
    if (!right) return 200
    if (!password) return 401
    if (guesses.blocked(from)) return 429
    if (await (is ? is() : right.is(password))) {
      guesses.passed(from)
      return 200
    }
    await guesses.failed(from, count)
    return 401
  }

  private async open({ name = '', kind = 'device', key }: SignIn, person?: string): Promise<Response> {
    if (!(await importPublic(key))) return none(400)
    const id = uid((x) => !!this.row(x)), now = Date.now()
    this.host.sql.exec('INSERT INTO sessions (id, name, kind, key, prev, at, used, person) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)', id, String(name).slice(0, 100), kind === 'archive' ? kind : 'device', key, now, now, person ?? null)
    return json(await this.tokenFor(id))
  }

  /** Whoever has a link is not signed in yet: the link is what lets them in, once. */
  private async invited(path: string, body: SignIn & { token?: string }, ip: string): Promise<Response> {
    const { accounts } = this, { guesses } = this.host, from = `app ${netOf(ip)}`, token = String(body.token ?? '')
    if (!accounts) return none(404)
    if (guesses.blocked(from)) return none(429)
    try {
      if (path === '/api/invite') return json(await accounts.look(token))
      if (!(await importPublic(body.key))) return none(400)
      return await this.open(body, await accounts.accept(token, String(body.mail ?? ''), String(body.password ?? '')))
    } catch (err) {
      if (!(err instanceof Refused)) throw err
      if (err.why !== 'gone') return json({ why: err.why }, 422)
      await guesses.failed(from, token)
      return none(401)
    }
  }

  /** For those that are signed in: who has an account, and for the super admin to change it. */
  private async manage(request: Request, path: string, body: { person?: string; name?: string; mail?: string; password?: string; old?: string }): Promise<Response> {
    const { accounts } = this, session = await this.of(shownBy(request)), own = session && (this.row(session)?.person ?? undefined)
    if (!accounts || !session) return none(404)
    const { person = '', name = '', mail = '', password = '', old = '' } = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)])) as typeof body
    try {
      if (path === '/api/accounts' && request.method === 'GET') return json(accounts.list(own))
      if (request.method !== 'POST') return none(405)
      if (path === '/api/accounts/first') {
        if (own || !person) return none(403)
        await accounts.first(person, name, mail, password)
        this.host.sql.exec('UPDATE sessions SET person = ? WHERE id = ?', person, session)
        return json(accounts.list(person))
      }
      if (path === '/api/accounts/password') {
        const from = `account ${own}`
        if (!own) return none(403)
        if (this.host.guesses.blocked(from)) return none(429)
        await accounts.change(own, old, password, session).catch(async (err: unknown) => {
          if (err instanceof Refused && err.why === 'wrong') await this.host.guesses.failed(from, old)
          throw err
        })
        return none(204)
      }
      if (!accounts.isAdmin(own)) return none(403)
      if (path === '/api/accounts/invite' && person) return json(await accounts.invite(person, name))
      if (path === '/api/accounts/remove' && person) {
        accounts.remove(person)
        return json(accounts.list(own))
      }
      return none(404)
    } catch (err) {
      if (err instanceof Refused) return json({ why: err.why }, 422)
      throw err
    }
  }

  async request(request: Request, path: string, ip: string): Promise<Response | undefined> {
    const { method } = request, { sql } = this.host
    const body = method === 'POST' && path !== '/api/session/check' ? ((await request.json().catch(() => undefined)) as object | undefined) : {}
    if (!body || typeof body !== 'object') return none(400)
    // for the door (http.ts): a token that is good, and nothing else
    if (path === '/api/session/check' && method === 'POST') return none(!this.host.password || (await this.of(shownBy(request))) ? 204 : 401)
    if (path === '/api/session' && method === 'POST') {
      const { password = '', mail = '' } = body as SignIn
      let person: string | undefined
      const may = await (mail && this.accounts
        ? this.mayEnter(String(password), ip, async () => !!(person = await this.accounts!.enter(String(mail), String(password))), `${mail} ${password}`)
        : this.mayEnter(String(password), ip))
      return may === 200 ? this.open(body as SignIn, person) : none(may)
    }
    if (path === '/api/invite' || path === '/api/invite/accept') return this.invited(path, body as SignIn & { token?: string }, ip)
    if (path === '/api/session/renew' && method === 'POST') return this.renew(body as Renewal)
    // from here on for those that are in
    if (path === '/api/accounts' || path.startsWith('/api/accounts/')) return this.manage(request, path, body)
    if (path === '/api/session/server' && method === 'GET') return json(this.host.server())
    if (path === '/api/sessions' && method === 'GET') {
      const own = await this.of(shownBy(request))
      return json(sql.exec<{ id: string; name: string; kind: string; at: number; used: number; person: string | null }>('SELECT id, name, kind, at, used, person FROM sessions WHERE used > ? ORDER BY used DESC', Date.now() - SESSION_DAYS * DAY).toArray().map(({ person, ...s }): SessionInfo => ({ ...s, ...(person ? { person } : {}), ...(s.id === own ? { own: true } : {}) })))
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
