/*
 * What the server needs from the machine it runs on. Everything in this folder only knows these:
 * nothing of Cloudflare, of a browser or of a Mac. Each place has its own small start script that
 * brings them (at Cloudflare: worker/index.ts with worker/files.ts).
 */

import type { HomeModel, Word } from '../model/aiTasks'

export type SqlValue = string | number | null | ArrayBuffer
/** SQLite, asked at once and without waiting. */
export type Sql = { exec<T extends Record<string, SqlValue>>(query: string, ...values: (SqlValue | Uint8Array)[]): Iterable<T> & { toArray(): T[] } }

export type StoredFile = { /** of the whole file, also if only a part was asked for */ size: number; type?: string; etag: string; body: ReadableStream; arrayBuffer(): Promise<ArrayBuffer> }
/** Which bytes: from `offset` on, or the last `suffix`. */
export type Range = { offset: number; length?: number } | { suffix: number }
export type Part = { partNumber: number; etag: string }

/** Files by name: a bucket, a folder on a disk. */
export type FileStore = {
  get(key: string, range?: Range): Promise<StoredFile | null>
  put(key: string, data: ArrayBuffer | Uint8Array, type?: string): Promise<void>
  /** A file while it arrives. `sha256`: what it has to be; if it is something else, nothing is kept and it throws a `WrongFile`. */
  receive(key: string, body: ReadableStream, length: number, type: string, sha256?: string): Promise<{ size: number }>
  delete(keys: string[]): Promise<void>
  list(prefix: string): Promise<string[]>
  /** One that arrives in parts, over days if it has to. */
  startParts(key: string, type: string): Promise<string>
  putPart(key: string, upload: string, n: number, body: ReadableStream, length: number): Promise<Part>
  endParts(key: string, upload: string, parts: Part[]): Promise<{ size: number }>
}

/**
 * A model of the computer the server runs on (a Mac: Apple's, src/archive/apple.ts). It costs nothing and
 * nothing leaves the computer, so it is asked before any other.
 */
export type OwnModelState = 'ready' | 'off' | 'none'
export type OwnModel = {
  /** Whether it can be asked right now. off: it is turned off in the settings of that computer. */
  state(): Promise<OwnModelState>
  /** What it says. Throws when it says nothing. */
  say(ask: { system: string; prompt: string }, signal?: AbortSignal): Promise<string>
}

/** What arrived is not what was sent. */
export class WrongFile extends Error {}

/** What a `Range` header asks for; undefined: all of it. */
export function rangeOf(header: string | null): Range | undefined {
  const [, from, to] = /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? []
  if (from) return to && Number(to) < Number(from) ? undefined : { offset: Number(from), ...(to ? { length: Number(to) - Number(from) + 1 } : {}) }
  return Number(to) ? { suffix: Number(to) } : undefined
}

/** What a model on the computer of this server heard: every word, and when it was said. */
export type Heard = { by: string; language?: string; words: Word[] }
/** A model of this computer that writes down what is said (src/archive/speech.ts). Free, and nothing leaves the computer. */
export type OwnSpeech = { ready(): boolean; /** 16-bit sound, one channel, 16,000 numbers a second */ hear(sound: ArrayBuffer, language?: string): Promise<Heard> }
/**
 * The models that can be loaded onto the computer of this server. Only a start script whose computer can run them
 * brings this: at Cloudflare there is none, so the server says no, and the app offers nothing.
 */
export type OwnModels = { list(): HomeModel[]; /** loads it, instead of the one for the same job; done as soon as it has begun */ load(id: string): Promise<void>; remove(id: string): Promise<void> }

/** What an account that does not see everything sees of the library (src/server/media.ts): a condition on the table `media` for the database, and a question about one entry. */
export type Seen = { sql: string; args: SqlValue[]; /** the same for everybody who sees the same */ key: string; has: (id: string) => boolean }
