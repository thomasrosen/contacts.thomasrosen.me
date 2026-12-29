import type { ServerKind } from '../server/kinds'
import type { PeerState } from '../server/peerTypes'

/*
 * What the pages and the server of this browser say to each other (server.worker.ts, page.ts).
 *
 * The server runs in a worker of one tab. That tab writes to it directly; the others over
 * BroadcastChannels: `CHANNEL` for what they say, one of their own for what they are told.
 */

/** counted up when an older tab could not understand this any more */
export const PROTOCOL = 2
export const CHANNEL = 'contacts-server'
export const channelOf = (client: string) => `${CHANNEL} ${client}`
/** held by the tab whose worker is the server */
export const LOCK = 'contacts-server'
/** held by each tab as long as it is open */
export const lockOf = (client: string) => `${LOCK} ${client}`

export type Other = { url: string; name: string; id?: string }
/** Where a server is at the moment, and what lets in there. */
export type Way = { url: string; token: string; until: number }
export type Ask = { ask: number; path: string; method?: string; headers?: Record<string, string>; body?: Blob | ArrayBuffer | string }
export type ToServer = { from: string } & ({ hello: number; /** when somebody signed in; another one: the session is a new one */ since: string; /** an older version kept the password: it is still to become a session (door.ts) */ pending?: boolean; /** servers that are only asked for files */ others?: Other[] } | { sync: Uint8Array; /** a change: `got` says that it is stored */ n?: number } | Ask)
/** only from the tab the server runs in */
export type ToWorker = ToServer | { start: { name: string; /** the one everything is kept the same with */ main: { url: string; name: string; kind: ServerKind } } } | { hidden: true } | { stop: true }

export type ServerState = {
  peers: PeerState[]
  /** nothing is kept in this browser: a private window, or no room */
  temporary: boolean
  /** the sign-in this is about (`hello`) */
  since?: string
  /** the server of this browser, */
  own?: string
  /** and the one that is signed in to: they stay the same wherever a server is */
  main?: string
}
export type Answer = { answer: number; status: number; headers: Record<string, string>; body: Blob | ArrayBuffer }
export type FromServer =
  /** it takes requests now; before that: it is starting */
  | { ready: boolean }
  | { sync: Uint8Array | string }
  | { got: number }
  | { state: ServerState }
  /** how much of a file is sent */
  | { progress: [id: string, part: number] }
  | Answer
/** only to the tab the server runs in */
export type FromWorker = FromServer | { failed: string } | { stopped: true }
/** said on `CHANNEL` by the server */
export type Serving = { serving: true }

/** How many bytes what takes; `removable`: files that would come back when they are looked at. */
export type DeviceStorage = { document: number; files: number; removable: number; entries: number; texts: number; geo: number }
