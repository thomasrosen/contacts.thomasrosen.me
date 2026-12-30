import type { Media } from '../model/media'
import type { SendError } from '../model/sendError'
import type { AddressBook } from './book'
import type { Client } from './bookHost'
import type { Frees, Used } from './homes'
import type { ServerKind } from './kinds'
import type { Sql, FileStore } from './ports'

export type Line = { send(data: Uint8Array): void; close(): void }
/** How another server is reached; paths begin after the name of the address book. Throws a `SendError`. */
export type Transport = {
  request(path: string, init?: RequestInit): Promise<Response>
  put(path: string, body: Blob, type: string, onProgress?: (sent: number) => void): Promise<string>
  /** `version`: that of the server, as soon as it is known. If it does not fit, no connection is made. */
  open(on: { version?: (v: string) => void; open: () => void; message: (data: string | Uint8Array) => void; close: () => void }): Line
  /** false: this server does not take the password any more; undefined: not reached */
  welcome(): Promise<boolean | undefined>
}
export type PeersHost = {
  sql: Sql
  transaction: <T>(f: () => T) => T
  book: AddressBook
  files: FileStore & { blob(key: string): Promise<Blob | null>; keep(key: string, blob: Blob, type: string): Promise<void>; /** the file of this entry belongs to that one from now on */ became?(id: string, known: string): void }
  clients: Set<Client>
  transport: (url: string) => Transport
  online: () => boolean
  /** something in `state` is different now */
  changed: () => void
  /** how much of a file is sent, 0 to 1 */
  progress: (id: string, part: number) => void
  /** the original of a file stays here, whoever else has it */
  stays: (id: string) => boolean
  /**
   * An archive says who it is and which files it has (homes.ts). It never sends originals: what was
   * put here directly is said to be here, and the others only get its entry and its previews.
   */
  archive?: { id: string; name: string; /** that server may delete originals that are here */ frees: (url: string) => Frees; used: () => Used; /** where it can be reached */ at?: () => string[] }
  /** This server had an address book before it knew the others, and passes on what it hears. `before`: keeps a copy of everything. */
  merge?: { /** how it says who it is when it asks whether it may bring something (allowed.ts) */ me: { id: string; name: string; kind: ServerKind }; before(): void }
  /** servers that are only asked for files nobody else has; nothing else is exchanged with them */
  sources?: () => Source[]
}
export type Source = { id: string; name: string; server: Transport }
/** One server of the list, as it is written down. */
export type Peer = { id: string; name: string; url: string; kind: ServerKind; /** the address book here is a copy of the one there: nobody has to be asked */ same?: boolean }

export type Fault = { status?: number; kind?: string }
export type Waiting = { id: string; size: number; stage: 'waiting' | 'sending'; fault?: Fault; tries: number }
/** What else waits for a server, one of each kind per thing. */
export type WaitingChange = { id: string; what: 'entry' | 'text' | 'found' | 'stream' | 'photo'; fault?: Fault }
export type PeerState = Peer & {
  /** which one it runs, once it was reached */
  version?: string
  connected: boolean
  /** has everything of the address book that is here, and the other way round */
  synced: boolean
  /** everything was brought here once */
  loaded: boolean
  /** how much of that, 0 to 1 */
  part: number
  lastSyncAt: number
  /** the password is not the right one any more */
  rejected: boolean
  /** which changes of the address book it has, as Yjs says it */
  has?: Uint8Array
  files: Waiting[]
  changes: WaitingChange[]
}

export type Kind = 'sync' | 'counts' | 'create' | 'patch' | 'text' | 'parts' | 'photo' | 'geo' | 'usage' | 'preview' | 'file' | 'stream' | 'held' | 'gone'
export type Out = { n: number; peer: string; kind: Kind; id: string; detail: string; data: string | ArrayBuffer | null; at: number; tries: number; fault: string | null }
/** sent on their own, several at once */
const BIG: Kind[] = ['preview', 'file', 'stream']
export const isBig = (r: Out) => BIG.includes(r.kind)

/** `met`: 0 not yet, 1 the address books are one here, 2 everything else was fetched once, too */
export type Row = Omit<Peer, 'same'> & { met: number; /** 0: things are only fetched until somebody there says yes; 1: may bring something; 2: everything from here was put on its way */ ok: number; /** the areas the account saw there the last time, as JSON; 'null': everything; null: it never said */ sees: string | null; media: number; texts: number; geo: number; usage: number; has: ArrayBuffer | null; synced_at: number; loaded: number }
export const SINCE = ['media', 'texts', 'geo', 'usage'] as const
export type What = (typeof SINCE)[number]

export const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })
export const JSON_TYPE = { 'content-type': 'application/json' }
export const entryOf = async (res: Response) => ((await res.json()) as { entry: Media }).entry
/** The answer for a device when another server was needed and did not help. */
export const answerOf = (err: unknown) => {
  const { status, kind } = err as SendError
  return new Response(null, { status: status ?? 503, headers: { ...(kind ? { 'x-kind': kind } : {}) } })
}
