import { uid } from '../model/ids'
import { importPublic, SESSION_DAYS, signedText, TOKEN, verify, type Opened, type Renewal, type ServerIs, type SignIn } from '../model/session'
import type { Accounts as List, LastSeen } from '../model/account'
import { Accounts, mailOf, Refused, type Entered, type First } from './accounts'
import { DAY } from './backups'
import { openWithout } from './openWithout'
import { hashPassword, netOf, passwordOf, type Guesses, type Password } from './password'
import type { Sql } from './ports'
import type { Sender } from './scopes'
import { toUrl64, type Signer } from './signed'

/*
 * Who may come in: every browser and every archive has a session of its own. E-mail address and password of
 * an account (accounts.ts) are said once, to open it, and kept nowhere.
 *
 * - The one who signs in makes a pair of keys and says the public one. What it shows from then on is a
 *   token that is good for half an hour; for a new one it signs a request with its key.
 * - With every new token the keys change, too. Whoever copied the old ones has nothing after that. And
 *   if keys that were replaced are used once more, somebody else has a copy: the session ends for both.
 * - It ends 4 weeks after it was used last.
 *
 * Until there is an account a server may have a password for setting it up: whoever is in with it makes the
 * first account, and from then on it opens nothing: whoever else is in with it is signed out, and iPhones need
 * the password of an account. Up to 1.38 it was the shared password of everybody.
 *
 * What the app does for it is in src/model/session.ts.
 */

/** a clock may be wrong by so much; else it is told the time and asks again */
const CLOCK = 5 * 60_000

/** the window of the app for the computer, on the server of that computer: it looks after everything there */
const HERE = 'here'

type Row = { id: string; name: string; kind: string; key: string; prev: string | null; at: number; used: number; person: string | null }
export type SessionInfo = { id: string; name: string; kind: string; /** whose account it is; without one it is the app on this computer, or came in before there were accounts */ person?: string; at: number; used: number; /** the one that asks */ own?: boolean }
type Token = { s: string; until: number }

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } })
const none = (status: number) => new Response(null, { status, headers: { 'cache-control': 'no-store' } })
/** What somebody shows to come in: the token of a session. Never the password: that is said once, to open one (`POST /api/session`), and stands in no address. */
export const shownBy = (request: Request) => new URL(request.url).searchParams.get('key') ?? request.headers.get('x-access-key') ?? ''

type SessionsHost = {
  sql: Sql
  signer: Signer
  getMeta: (key: string) => string | undefined
  setMeta: (key: string, value: string) => void
  /** good only until there is an account */
  password?: Password
  first?: First
  /** What the app on this computer says instead of a password (desktop/). */
  ticket?: (given: string) => boolean
  /** nobody gets in as long as nothing is set, also not on this computer */
  closed?: boolean
  /** Asks the server whose accounts are good here, too. undefined: not reached. Without one this server has its own. */
  leader?: (path: string, body?: object) => Promise<{ name: string; res: Response } | undefined>
  guesses: Guesses
  server: () => ServerIs
  /** who has which e-mail address in the address book, as far as this server knows */
  mails: () => Promise<Record<string, [string, string]>>
  /** its connections end */
  ended: (id: string) => void
}

export class Sessions {
  private host: SessionsHost
  private accounts: Accounts
  constructor(host: SessionsHost) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, prev TEXT, at INTEGER NOT NULL, used INTEGER NOT NULL, person TEXT)')
    if (!host.sql.exec<{ name: string }>('PRAGMA table_info(sessions)').toArray().some((c) => c.name === 'person')) host.sql.exec('ALTER TABLE sessions ADD COLUMN person TEXT')
    this.accounts = new Accounts({ sql: host.sql, mails: host.mails, end: (person, but) => this.endOf(person, but) })
  }

  /** Before anything else. */
  async start() {
    const { getMeta, setMeta, password, first, leader } = this.host
    // another password for setting up: whoever came in with the old one has to sign in again
    const before = getMeta('password'), now = password?.stored ?? ''
    if (!this.any && (before === undefined || !(now ? await passwordOf(before)?.is(now) : before === ''))) {
      this.endShared()
      setMeta('password', now && (await hashPassword(now)))
    }
    if (!leader) {
      this.accounts.settle()
      setMeta('leader', '')
    }
    // on one's own computer it is known who that is
    if (first?.person && (await this.isNew(first))) await this.setUp(first, { person: first.person, name: first.name ?? '' })
    this.adopt()
  }
  /** What the server said whose accounts are good here. */
  private get led() {
    const text = this.host.leader && this.host.getMeta('leader')
    return text ? (JSON.parse(text) as Pick<List, 'accounts'> & { name: string }) : undefined
  }
  /** Somebody has an account: nothing else opens anything any more. */
  get any() {
    return this.accounts.any || !!this.led
  }
  /** Whoever came in before there were accounts: servers belong to the super admin, devices sign in anew. */
  private adopt() {
    if (!this.any) return
    const admin = this.accounts.admin ?? this.led?.accounts.find((a) => a.admin)?.person
    if (admin) this.host.sql.exec(`UPDATE sessions SET person = ? WHERE person IS NULL AND kind = 'archive'`, admin)
    this.endShared()
  }
  /** Asks what became of the accounts there; every few minutes. */
  async follow() {
    const said = await this.host.leader?.('/api/accounts'), list = said?.res.ok ? ((await said.res.json()) as List) : undefined
    // one before 1.44.0 can't be asked about passwords, and one without accounts has nothing to say
    if (!list?.accounts.some((a) => a.ready && a.changed !== undefined)) return
    this.host.setMeta('leader', JSON.stringify({ name: said!.name, accounts: list.accounts }))
    this.accounts.follow(list.accounts)
    this.adopt()
  }

  private sumOf = async ({ mail, password }: First) => toUrl64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${mailOf(mail)} ${password}`))))
  /** It was not used yet. */
  private isNew = async (first: First) => this.host.getMeta('first') !== (await this.sumOf(first))
  /** `session`: the one that says who it is, which stays. */
  private async setUp(first: First, { person, name }: { person: string; name: string }, session = '') {
    this.host.setMeta('first', await this.sumOf(first))
    this.accounts.setUp(first, person, name)
    if (session) this.host.sql.exec('UPDATE sessions SET person = ? WHERE id = ?', person, session)
    this.adopt()
  }

  /**
   * Whose e-mail address and password that is. `person` is missing for the very first one, of whom only these
   * two are known: who it is they say in the app.
   */
  async enter(mail: string, password: string): Promise<Entered | { person?: undefined } | undefined> {
    const own = await this.accounts.enter(mail, password)
    if (own) return own
    const { first } = this.host
    if (first && !this.led && mailOf(mail) === mailOf(first.mail) && (await this.isNew(first)) && (await passwordOf(first.password)!.is(password))) {
      const admin = this.accounts.admin, who = (await this.accounts.whose(mail)) ?? (admin && { person: admin, name: '' })
      if (!who) return {}
      await this.setUp(first, who)
      return this.accounts.enter(mail, password)
    }
    const said = this.led && (await this.host.leader!('/api/accounts/check', { mail, password }))
    if (!said?.res.ok) return undefined
    const there = (await said.res.json()) as Entered
    await this.accounts.remember(there, mail, password, said.name, !!this.led?.accounts.find((a) => a.person === there.person)?.admin)
    return there
  }
  /** Whether iPhones still get in with the password for setting up: only until there is an account. */
  get mayUseOld() {
    return !this.any
  }
  /** Nothing is set yet, and it is a server on one's own computer, for trying things out: everybody gets in. */
  isOpen = (url: string) => !this.any && !this.host.password && !this.host.first && !this.host.closed && openWithout(new URL(url).hostname)

  private row = (id: string) => {
    const r = this.host.sql.exec<Row>('SELECT * FROM sessions WHERE id = ?', id).toArray()[0]
    return r && r.used + SESSION_DAYS * DAY > Date.now() ? r : undefined
  }
  /** A device is gone: until then it was there. */
  left = (id: string) => void this.host.sql.exec('UPDATE sessions SET used = ? WHERE id = ?', Date.now(), id)
  /** Who has an account and when they were here last, on any of their devices. Only IDs: who that is stands in the address book, for whoever may see it. */
  private async lastSeen(): Promise<LastSeen[]> {
    const said = this.led && (await this.host.leader!('/api/online'))
    if (said?.res.ok) return (await said.res.json()) as LastSeen[]
    const at = new Map(this.host.sql.exec<{ person: string; at: number }>(`SELECT person, MAX(used) AS at FROM sessions WHERE person IS NOT NULL AND kind <> 'archive' GROUP BY person`).toArray().map((r) => [r.person, r.at]))
    return (this.led ?? this.accounts.list(undefined)).accounts.filter((a) => a.ready).map(({ person }) => ({ person, ...(at.has(person) ? { at: at.get(person) } : {}) }))
  }
  private end(id: string) {
    this.host.sql.exec('DELETE FROM sessions WHERE id = ?', id)
    this.host.ended(id)
  }
  /** Those nobody used for long go. */
  daily() {
    this.adopt()
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions WHERE used < ?', Date.now() - SESSION_DAYS * DAY).toArray()) this.end(id)
  }
  /** All that came in with the password for setting up. */
  private endShared() {
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions WHERE person IS NULL AND kind <> ?', HERE).toArray()) this.end(id)
  }
  private endOf(person: string, but = '') {
    for (const { id } of this.host.sql.exec<{ id: string }>('SELECT id FROM sessions WHERE person = ? AND id <> ?', person, but).toArray()) this.end(id)
  }

  private async tokenFor(id: string): Promise<Opened> {
    const until = Date.now() + TOKEN, person = this.row(id)?.person
    return { session: id, token: await this.host.signer.sign('session', { s: id, until } satisfies Token), until, server: this.host.server(), ...(person ? { person } : {}) }
  }
  /**
   * Whose session it is, and whether they are a super admin. undefined: nobody's, which is the app on this
   * computer or a server without accounts: it may everything. null: there is no such session (any more).
   */
  senderOf(session: string | undefined): Sender | undefined | null {
    if (session === undefined) return undefined
    const row = this.row(session)
    if (!row) return null
    const person = row.person ?? undefined
    // without an account a session is only good on this computer, or as long as nobody has one
    if (!person) return row.kind === HERE || !this.any ? undefined : null
    return { person, admin: this.accounts.isAdmin(person) || !!this.led?.accounts.find((a) => a.person === person)?.admin }
  }
  /**
   * Whoever asks. Nothing shown: this server itself, or one everybody may ask (http.ts lets nobody else in
   * from outside without a session).
   */
  async asks(request: Request): Promise<Sender | undefined | null> {
    const shown = shownBy(request)
    return shown ? this.senderOf((await this.of(shown)) ?? '') : undefined
  }
  /** Somebody as they are known here, whatever they came in with: for what is done in their name. */
  sender = (person: string): Sender => ({ person, admin: this.accounts.isAdmin(person) || !!this.led?.accounts.find((a) => a.person === person)?.admin })
  /** All super admins. */
  get admins(): string[] {
    return this.accounts.adminIds.length ? this.accounts.adminIds : (this.led?.accounts.filter((a) => a.admin).map((a) => a.person) ?? [])
  }

  /** The session behind a token that is still good. */
  async of(shown: string): Promise<string | undefined> {
    const t = shown.includes('.') ? await this.host.signer.read<Token>('session', shown) : undefined
    return t && t.until > Date.now() && this.row(t.s) ? t.s : undefined
  }

  /** 200: what was said `is` right. */
  private async guess(from: string, count: string, is: () => Promise<boolean>): Promise<200 | 401 | 429> {
    const { guesses } = this.host
    if (guesses.blocked(from)) return 429
    if (await is()) {
      guesses.passed(from)
      return 200
    }
    await guesses.failed(from, count)
    return 401
  }

  private async open({ name = '', kind = 'device', key }: Omit<SignIn, 'kind'> & { kind?: string }, person?: string): Promise<Response> {
    if (!(await importPublic(key))) return none(400)
    const id = uid((x) => !!this.row(x)), now = Date.now()
    this.host.sql.exec('INSERT INTO sessions (id, name, kind, key, prev, at, used, person) VALUES (?, ?, ?, ?, NULL, ?, ?, ?)', id, String(name).slice(0, 100), kind === 'archive' || kind === HERE ? kind : 'device', key, now, now, person ?? null)
    return json(await this.tokenFor(id))
  }

  /** Whoever has a link is not signed in yet: the link is what lets them in, once. */
  private async invited(path: string, body: SignIn & { token?: string }, ip: string): Promise<Response> {
    const { accounts } = this, { guesses } = this.host, from = `app ${netOf(ip)}`, token = String(body.token ?? '')
    // links are made where the accounts are
    if (this.led) return none(404)
    if (guesses.blocked(from)) return none(429)
    try {
      if (path === '/api/invite') return json(await accounts.look(token))
      if (!(await importPublic(body.key))) return none(400)
      return await this.open({ ...body, kind: 'device' }, await accounts.accept(token, String(body.mail ?? ''), String(body.password ?? '')))
    } catch (err) {
      if (!(err instanceof Refused)) throw err
      if (err.why !== 'gone') return json({ why: err.why }, 422)
      await guesses.failed(from, token)
      return none(401)
    }
  }

  /** What the app shows of the accounts, and what whoever asks has to do first. */
  private async list(own: string | undefined, here: boolean, open = false): Promise<List> {
    const { led, any, host } = this
    if (led) return { ...(own ? { own } : {}), admin: false, first: false, from: led.name, accounts: led.accounts }
    const list = this.accounts.list(own), given = !any && host.first && (await this.isNew(host.first))
    return { ...list, admin: list.admin || (here && any), ...(own || here || open || any ? {} : { todo: 'first' }), ...(given ? { given } : {}) }
  }
  /** For those that are signed in: who has an account, and for the super admin to change it. */
  private async manage(request: Request, path: string, body: { person?: string; name?: string; mail?: string; password?: string; old?: string }): Promise<Response> {
    const { accounts } = this, session = await this.of(shownBy(request)), row = session ? this.row(session) : undefined
    if (!session || !row) return none(404)
    const own = row.person ?? undefined, here = row.kind === HERE
    const { person = '', name = '', mail = '', password = '', old = '' } = Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)])) as typeof body
    try {
      if (path === '/api/accounts' && request.method === 'GET') return json(await this.list(own, here, this.isOpen(request.url)))
      if (request.method !== 'POST') return none(405)
      // they are looked after where they are
      if (this.led) return none(403)
      if (path === '/api/accounts/first') {
        if (own || !person) return none(403)
        const { first } = this.host
        if (!this.any && first && !mail && (await this.isNew(first))) await this.setUp(first, { person, name }, session)
        else await accounts.first(person, name, mail, password)
        return json(await this.isNow(session, person))
      }
      if (path === '/api/accounts/check') {
        // for a server that is kept the same with this one: is that somebody's password?
        const found: { who?: Entered } = {}
        const may = await this.guess(`check ${session}`, `${mail} ${password}`, async () => !!(found.who = await accounts.enter(mail, password)))
        return may === 200 ? json(found.who) : may === 401 ? json({ why: 'wrong' }, 422) : none(may)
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
      if (!accounts.isAdmin(own) && !(here && accounts.any)) return none(403)
      if (path === '/api/accounts/invite' && person) return json(await accounts.invite(person, name))
      if (path === '/api/accounts/remove' && person) {
        accounts.remove(person)
        return json(await this.list(own, here))
      }
      return none(404)
    } catch (err) {
      if (err instanceof Refused) return json({ why: err.why }, 422)
      throw err
    }
  }

  /** This session is of somebody from now on. */
  private isNow(session: string, person: string) {
    this.host.sql.exec('UPDATE sessions SET person = ? WHERE id = ?', person, session)
    this.adopt()
    return this.list(person, false)
  }

  async request(request: Request, path: string, ip: string): Promise<Response | undefined> {
    const { method } = request, { sql } = this.host
    const body = method === 'POST' && path !== '/api/session/check' ? ((await request.json().catch(() => undefined)) as object | undefined) : {}
    if (!body || typeof body !== 'object') return none(400)
    // for the door (http.ts): a token that is good, and nothing else
    if (path === '/api/session/check' && method === 'POST') return none(this.isOpen(request.url) || (await this.of(shownBy(request))) ? 204 : 401)
    if (path === '/api/session' && method === 'POST') {
      const say = body as SignIn, password = String(say.password ?? ''), mail = String(say.mail ?? '')
      if (this.host.ticket?.(password)) return this.open({ ...say, kind: HERE })
      const as = { ...say, kind: say.kind === 'archive' ? 'archive' : 'device' }
      if (!mail && this.isOpen(request.url)) return this.open(as)
      if (!password) return none(401)
      let person: string | undefined
      const may = await this.guess(`app ${netOf(ip)}`, `${mail} ${password}`, async () => {
        if (!mail) return !this.any && !!(await this.host.password?.is(password))
        const who = await this.enter(mail, password)
        person = who?.person
        return !!who
      })
      return may === 200 ? this.open(as, person) : none(may)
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
    if (path === '/api/online' && method === 'GET') return json(await this.lastSeen())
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
