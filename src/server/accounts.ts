import { MIN_PASSWORD, type Account, type Accounts as List, type Invited } from '../model/account'
import { DAY } from './backups'
import { hashPassword, isHashed, passwordOf, type Password } from './password'
import type { Sql } from './ports'
import { fromUrl64, randomText, toUrl64 } from './signed'

/*
 * Own accounts: somebody of the address book with a password of their own. They are on the server that
 * leads and never in the address book itself, where every signed-in device could read and change them.
 *
 * - The first one is made when the server is set up (`First`), and is the super admin. From then on nobody
 *   gets in without an account. A server set up before there were accounts has a shared password for that.
 * - The super admin invites others with a link. It is good once and for a week, and whoever opens it
 *   chooses a password. The same link for somebody who has an account gives a new password.
 * - What is kept: a hash of the password, and one of the link.
 *
 * A server at home that is kept the same with a cloud has none of its own: it asks that one. Whoever got in
 * once is remembered here (`origin`), so that it also works while the cloud is out of reach. What changes there
 * is heard of every few minutes (`follow`).
 *
 * Signing in with one opens a session as always (sessions.ts), which then knows whose it is.
 */

/** a link is good for so long */
export const INVITED = 7 * DAY

type Row = { person: string; name: string; mail: string; password: string | null; admin: number; invite: string | null; until: number | null; changed: number; /** the server it is from; null: this one */ origin: string | null }
/** Somebody whose password was right. */
export type Entered = { person: string; name: string; changed: number }

/**
 * The account a server is set up with: e-mail address and a hash of the password (`npm run account`). It is good once. Set
 * anew it is good once more: so whoever forgot the password of the only super admin gets in again.
 */
export type First = { mail: string; password: string; /** who that is, if it is known already */ person?: string; name?: string }
/** "anna@example.org pbkdf2:…", as `npm run account` writes it. */
export function firstOf(text: string | undefined): First | undefined {
  const [, mail, password] = /^\s*(\S+@\S+)\s+(pbkdf2:\S+)\s*$/.exec(text ?? '') ?? []
  return mail && isHashed(password) ? { mail, password } : undefined
}

const text = (x: unknown, most = 200) => (typeof x === 'string' ? x.trim().slice(0, most) : '')
export const mailOf = (x: unknown) => text(x).toLowerCase()
const isMail = (s: string) => /^[^\s@]+@[^\s@]+$/.test(s)
const digest = async (s: string) => toUrl64(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
/** as long as a real one takes, so that nobody can tell which addresses have an account */
let nobody: Promise<string> | undefined

type AccountsHost = {
  sql: Sql
  /** the e-mail addresses in the address book → [person, name] */
  mails: () => Promise<Record<string, [string, string]>>
  /** all sessions of somebody end, but this one */
  end: (person: string, but?: string) => void
}
export type Why = 'password' | 'mail' | 'taken' | 'wrong' | 'gone' | 'last' | /** this person has one */ 'has'
export class Refused extends Error {
  readonly why: Why
  constructor(why: Why) {
    super(why)
    this.why = why
  }
}

export class Accounts {
  private host: AccountsHost
  /** what tells whether a password is right, by its hash: an iPhone says it with every request, and only the first time is slow */
  private ways = new Map<string, Password>()
  constructor(host: AccountsHost) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS accounts (person TEXT PRIMARY KEY, name TEXT NOT NULL, mail TEXT NOT NULL, password TEXT, admin INTEGER NOT NULL DEFAULT 0, invite TEXT, until INTEGER, changed INTEGER NOT NULL DEFAULT 0, origin TEXT)')
    const has = new Set(host.sql.exec<{ name: string }>('PRAGMA table_info(accounts)').toArray().map((c) => c.name))
    if (!has.has('changed')) host.sql.exec('ALTER TABLE accounts ADD COLUMN changed INTEGER NOT NULL DEFAULT 0')
    if (!has.has('origin')) host.sql.exec('ALTER TABLE accounts ADD COLUMN origin TEXT')
  }
  private wayOf(hash: string) {
    const known = this.ways.get(hash) ?? passwordOf(hash)!
    if (this.ways.size > 100) this.ways.clear()
    this.ways.set(hash, known)
    return known
  }
  private rows = () => this.host.sql.exec<Row>('SELECT * FROM accounts ORDER BY admin DESC, name').toArray()
  private row = (person: string) => this.host.sql.exec<Row>('SELECT * FROM accounts WHERE person = ?', person).toArray()[0]
  /** Somebody can sign in and look after the others. */
  get any() {
    return this.admins.length > 0
  }
  /** The one who looks after the others: what came in before there were accounts is theirs. */
  get admin() {
    return this.admins[0]?.person
  }
  has = (person: string) => !!this.row(person)?.password
  private get admins() {
    return this.rows().filter((r) => r.admin && r.password)
  }
  isAdmin = (person: string | undefined) => !!person && this.admins.some((r) => r.person === person)

  list(own: string | undefined): List {
    const now = Date.now()
    return {
      ...(own ? { own } : {}),
      admin: this.isAdmin(own),
      first: !this.admins.length,
      accounts: this.rows().map((r): Account => ({ person: r.person, name: r.name, ...(r.mail ? { mail: r.mail } : {}), ...(r.admin ? { admin: true } : {}), ...(r.password ? { ready: true, changed: r.changed } : {}), ...(r.until && r.until > now ? { invited: r.until } : {}) })),
    }
  }

  /** Whose e-mail address that is, whether they have an account or not. */
  async whose(mail: string): Promise<{ person: string; name: string } | undefined> {
    const at = mailOf(mail), row = this.rows().find((r) => r.mail === at)
    if (row) return row
    const [person, name] = (await this.host.mails())[at] ?? []
    return person ? { person, name: name ?? '' } : undefined
  }
  /** Whose e-mail address and password that is: the one the account was made with, or another one on the same card. */
  async enter(mail: string, password: string): Promise<Entered | undefined> {
    const all = this.rows().filter((r) => r.password), at = mailOf(mail), [person] = (await this.host.mails())[at] ?? []
    const found = all.find((r) => r.mail === at) ?? all.find((r) => r.person === person)
    const right = await this.wayOf(found?.password ?? (await (nobody ??= hashPassword(randomText())))).is(password)
    return found && right ? { person: found.person, name: found.name, changed: found.changed } : undefined
  }

  /** Another server said yes to somebody. */
  async remember({ person, name, changed }: Entered, mail: string, password: string, origin: string, admin: boolean) {
    const before = this.row(person)
    this.put(person, name, mailOf(mail), await hashPassword(password), admin, changed, origin)
    if (before && before.changed !== changed) this.host.end(person)
  }
  /** What the other server says of its accounts: whoever has none there any more, or another password, has to sign in again. There is only one place for accounts, so those from before go. */
  follow(all: Account[]) {
    for (const { person, origin, changed } of this.rows()) {
      const there = all.find((a) => a.person === person && a.ready)
      if (origin !== null && there?.changed === changed) this.host.sql.exec('UPDATE accounts SET admin = ? WHERE person = ?', there.admin ? 1 : 0, person)
      else this.drop(person)
    }
  }
  /** There is no other server any more: those that got in here stay. */
  settle = () => void this.host.sql.exec('UPDATE accounts SET origin = NULL WHERE origin IS NOT NULL')
  private drop(person: string) {
    this.host.sql.exec('DELETE FROM accounts WHERE person = ?', person)
    this.host.end(person)
  }

  /** The one the server was set up with. */
  setUp({ mail, password }: First, person: string, name: string) {
    this.put(person, name, mailOf(mail), password, true)
    this.host.end(person)
  }
  /** Somebody who is still in with the shared password there was before. */
  claim = (person: string, name: string, mail: string, password: string) =>
    this.save({ person, name, mail, password, admin: false }, () => {
      if (this.has(person)) throw new Refused('has')
    })
  /** The very first one. */
  first = (person: string, name: string, mail: string, password: string) =>
    this.save({ person, name, mail, password, admin: true }, () => {
      if (this.admins.length) throw new Refused('taken')
    })
  /** `still`: whether it may be, asked again once the slow part is over: somebody else may have been faster. */
  private async save({ person, name, mail, password, admin }: { person: string; name: string; mail: string; password: string; admin: boolean }, still = () => {}) {
    const at = mailOf(mail)
    if (!isMail(at)) throw new Refused('mail')
    if (password.length < MIN_PASSWORD || password.length > 1000) throw new Refused('password')
    const may = () => {
      still()
      if (this.rows().some((r) => r.mail === at && r.person !== person)) throw new Refused('taken')
    }
    may()
    const hash = await hashPassword(password)
    may()
    this.put(person, name, at, hash, admin)
  }
  // never the same number twice, however fast it goes
  private put(person: string, name: string, mail: string, hash: string, admin: boolean, changed = Math.max(Date.now(), (this.row(person)?.changed ?? 0) + 1), origin: string | null = null) {
    this.host.sql.exec(
      `INSERT INTO accounts (person, name, mail, password, admin, changed, origin) VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(person) DO UPDATE SET mail = excluded.mail, password = excluded.password, admin = excluded.admin, changed = excluded.changed, origin = excluded.origin, invite = NULL, until = NULL`,
      person, text(name) || mail, mail, hash, admin ? 1 : 0, changed, origin,
    )
  }

  /** A link for somebody, new or because the password is forgotten. An older one is worth nothing then. The old password stays until the link is used. */
  async invite(person: string, name: string) {
    const token = randomText(), until = Date.now() + INVITED
    this.host.sql.exec(
      `INSERT INTO accounts (person, name, mail, invite, until) VALUES (?, ?, '', ?, ?)
       ON CONFLICT(person) DO UPDATE SET name = excluded.name, invite = excluded.invite, until = excluded.until`,
      person, text(name), await digest(token), until,
    )
    return { token, until }
  }
  private async invited(token: string): Promise<Row> {
    // only a text that can be a link is looked for
    const sum = token.length < 100 && isKey(token) ? await digest(token) : undefined
    const row = sum && this.host.sql.exec<Row>('SELECT * FROM accounts WHERE invite = ? AND until > ?', sum, Date.now()).toArray()[0]
    if (!row) throw new Refused('gone')
    return row
  }
  /** What the page behind a link greets with. */
  async look(token: string): Promise<Invited> {
    const { person, name, mail } = await this.invited(token)
    const known = mail || Object.entries(await this.host.mails()).find(([, [id]]) => id === person)?.[0]
    return { name, ...(known ? { mail: known } : {}) }
  }
  /** Somebody opened the link and chose a password. */
  async accept(token: string, mail: string, password: string): Promise<string> {
    const row = await this.invited(token)
    await this.save({ person: row.person, name: row.name, mail, password, admin: !!row.admin }, () => {
      // good once
      if (this.row(row.person)?.invite !== row.invite) throw new Refused('gone')
    })
    this.host.end(row.person)
    return row.person
  }

  async change(person: string, old: string, next: string, session?: string) {
    const row = this.row(person)
    if (!row?.password || !(await this.wayOf(row.password).is(old))) throw new Refused('wrong')
    await this.save({ person, name: row.name, mail: row.mail, password: next, admin: !!row.admin }, () => {
      if (!this.row(person)) throw new Refused('gone')
    })
    this.host.end(person, session)
  }
  remove(person: string) {
    if (this.isAdmin(person) && this.admins.length === 1) throw new Refused('last')
    this.drop(person)
  }
}
function isKey(s: string) {
  try {
    return fromUrl64(s).length === 32
  } catch {
    return false
  }
}
