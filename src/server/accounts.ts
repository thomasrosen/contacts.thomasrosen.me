import { MIN_PASSWORD, type Account, type Accounts as List, type Invited } from '../model/account'
import { DAY } from './backups'
import { hashPassword, passwordOf } from './password'
import type { Sql } from './ports'
import { fromUrl64, randomText, toUrl64 } from './signed'

/*
 * Own accounts: somebody of the address book with a password of their own. They are on the server that
 * leads and never in the address book itself, where every signed-in device could read and change them.
 *
 * - The first one is made by whoever is signed in with the shared password, and is the super admin.
 * - The super admin invites others with a link. It is good once and for a week, and whoever opens it
 *   chooses a password. The same link for somebody who has an account gives a new password.
 * - What is kept: a hash of the password, and one of the link.
 *
 * Signing in with one opens a session as always (sessions.ts), which then knows whose it is.
 */

/** a link is good for so long */
export const INVITED = 7 * DAY

type Row = { person: string; name: string; mail: string; password: string | null; admin: number; invite: string | null; until: number | null }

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
export type Why = 'password' | 'mail' | 'taken' | 'wrong' | 'gone' | 'last'
export class Refused extends Error {
  readonly why: Why
  constructor(why: Why) {
    super(why)
    this.why = why
  }
}

export class Accounts {
  private host: AccountsHost
  constructor(host: AccountsHost) {
    this.host = host
    host.sql.exec('CREATE TABLE IF NOT EXISTS accounts (person TEXT PRIMARY KEY, name TEXT NOT NULL, mail TEXT NOT NULL, password TEXT, admin INTEGER NOT NULL DEFAULT 0, invite TEXT, until INTEGER)')
  }
  private rows = () => this.host.sql.exec<Row>('SELECT * FROM accounts ORDER BY admin DESC, name').toArray()
  private row = (person: string) => this.host.sql.exec<Row>('SELECT * FROM accounts WHERE person = ?', person).toArray()[0]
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
      accounts: this.rows().map((r): Account => ({ person: r.person, name: r.name, ...(r.mail ? { mail: r.mail } : {}), ...(r.admin ? { admin: true } : {}), ...(r.password ? { ready: true } : {}), ...(r.until && r.until > now ? { invited: r.until } : {}) })),
    }
  }

  /** Whose e-mail address and password that is: the one the account was made with, or another one on the same card. */
  async enter(mail: string, password: string): Promise<string | undefined> {
    const all = this.rows().filter((r) => r.password), at = mailOf(mail), [person] = (await this.host.mails())[at] ?? []
    const found = all.find((r) => r.mail === at) ?? all.find((r) => r.person === person)
    const right = await passwordOf(found?.password ?? (await (nobody ??= hashPassword(randomText()))))!.is(password)
    return found && right ? found.person : undefined
  }

  /** The very first one, by somebody who is in with the shared password. */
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
    this.host.sql.exec(
      `INSERT INTO accounts (person, name, mail, password, admin) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(person) DO UPDATE SET mail = excluded.mail, password = excluded.password, admin = excluded.admin, invite = NULL, until = NULL`,
      person, text(name) || at, at, hash, admin ? 1 : 0,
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
    if (!row?.password || !(await passwordOf(row.password)!.is(old))) throw new Refused('wrong')
    await this.save({ person, name: row.name, mail: row.mail, password: next, admin: !!row.admin }, () => {
      if (!this.row(person)) throw new Refused('gone')
    })
    this.host.end(person, session)
  }
  remove(person: string) {
    if (this.isAdmin(person) && this.admins.length === 1) throw new Refused('last')
    this.host.sql.exec('DELETE FROM accounts WHERE person = ?', person)
    this.host.end(person)
  }
}
function isKey(s: string) {
  try {
    return fromUrl64(s).length === 32
  } catch {
    return false
  }
}
