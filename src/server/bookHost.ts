import type { First } from './accounts'
import type { Used } from './homes'
import type { ServerKind } from './kinds'
import type { MediaHost } from './media'
import type { Password } from './password'
import type { Sql, FileStore } from './ports'

/** A connected device. */
export type Client = {
  send(data: string | Uint8Array): void
  /** kept with the connection, also while the server sleeps: which devices are shown as present through it */
  state: Readonly<ClientState> | null
  setState(s: ClientState): unknown
  /** another server (peers.ts): what it says about who is there is not said back to it, or it would go round forever. Not called `server`: connections of Cloudflare have that, with another meaning */
  isServer?: boolean
  close?(): void
}
export type ClientState = { awarenessIds?: number[]; /** the session it came in with (sessions.ts) */ session?: string }

/** What the app gets to know of the key for Claude. `may`: put in another; `end`: its last letters. */
export type ClaudeKeyIs = { set: boolean; may: boolean; end?: string }

/** What an address book needs from where it runs. */
export type BookHost = {
  /** for the names of downloaded backups */
  name: string
  sql: Sql
  /**
   * Whether this server changes the address book by itself: conversions of old data, notes brought
   * together with their documents, profile pictures taken into the library. Of all servers of an
   * address book only one may, or everything would be made twice.
   */
  leads: boolean
  /** one that leads and is new: what an address book begins with is there at once, not from the next start on */
  fresh?: boolean
  /** what this server is (kinds.ts) */
  kind?: ServerKind
  /** on so many archives an original has to be before this one deletes its own */
  copies?: number
  /** all of it or nothing */
  transaction: <T>(f: () => T) => T
  /** A copy of the whole database, kept for good, before something is done to all of it. Only where it is a file. `why`: for its name. */
  aside?: (why: string) => void
  /**
   * Done once everything written so far is safe, also if the server is stopped in the middle of the request. Only
   * where that is not so by itself: Cloudflare keeps what a request writes together until it waits for something.
   */
  saved?: () => Promise<void>
  databaseBytes: () => number
  /** what takes space outside of the database, where this server can't know it */
  used?: () => Partial<Used>
  /** how much there is room for (bytes), for the statistics */
  limits: { database: number; files: number }
  /** the most everything together may take (`Used`) */
  most?: number
  files: FileStore
  cut: MediaHost['cut']
  clients: () => Iterable<Client>
  /** goes on after the answer was sent */
  later: (work: Promise<unknown>) => void
  /** calls `daily` at that time, also if the server was stopped in between; only one is needed */
  wakeAt: { get: () => Promise<number | null>; set: (at: number) => Promise<void> }
  /** where a request comes from: whoever tries too many wrong keys has to wait */
  ipOf: (request: Request) => string
  /** the password contacts and calendar on the iPhone had before there were accounts */
  davPassword?: Password
  /** for setting the server up: good until there is an account (sessions.ts) */
  password?: Password
  /** the account it was set up with */
  first?: First
  /** what the app on this computer says instead of a password */
  ticket?: (given: string) => boolean
  /** Without an account and without a password nobody gets in. Else everybody does on one's own computer (development). */
  closed?: boolean
  /** asks the server whose accounts are good here, too */
  leader?: (path: string, body?: object) => Promise<{ name: string; res: Response } | undefined>
  /** Whether Anthropic knows a key ('': yes). Only where Claude is asked from. */
  tryKey?: (key: string) => Promise<'' | 'wrong' | 'offline'>
  /** which server this is; else it finds an id for itself once */
  id?: string
  label?: string
}
