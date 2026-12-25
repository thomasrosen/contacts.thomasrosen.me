import { createHash } from 'node:crypto'

/**
 * Copies everything a Durable Object has stored into another one. Where an object stores its data
 * is decided for good when it is made, so an address book moves by being copied into a new object
 * (2026-12-25: into the EU). The old one stays as it is, closed for changes.
 */

type Row = SqlStorageValue[]
/** where the copy goes on: rows after this one in the table with this index */
export type MoveCursor = { table: number; after: number }
/** closedAt: since when the old object has not changed (0: it still does, for a trial) */
export type MovePlan = { create: string[]; tables: string[]; closedAt: number }
export type MoveBatch = { table: string; rows: Row[]; next: MoveCursor | null }

/** what the old object offers, called as RPC */
export interface MoveSource {
  moveStart(to: string, trial: boolean): Promise<MovePlan>
  moveBatch(tables: string[], cursor: MoveCursor): Promise<MoveBatch>
  moveFingerprint(tables: string[]): Promise<string>
}

/** at most this much in one message (RPC takes 32 MB; one row has at most 2) */
const BATCH_BYTES = 4_000_000
const CURSOR = 'move:cursor'
const DONE = 'move:done'

const quote = (name: string) => `"${name.replaceAll('"', '""')}"`
const sizeOf = (v: SqlStorageValue) => (typeof v === 'string' ? v.length : v instanceof ArrayBuffer ? v.byteLength : 8)

/** Tables and indexes as they were made (not those SQLite and the platform keep for themselves). */
export function plan(sql: SqlStorage): Omit<MovePlan, 'closedAt'> {
  const all = sql
    .exec<{ type: string; name: string; sql: string }>(`SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL AND type IN ('table', 'index') ORDER BY type = 'index', name`)
    .toArray()
    .filter((r) => !/^(_|sqlite_)/.test(r.name))
  return { create: all.map((r) => r.sql), tables: all.filter((r) => r.type === 'table').map((r) => r.name) }
}

export function readBatch(sql: SqlStorage, tables: string[], { table, after }: MoveCursor): MoveBatch {
  const name = tables[table]
  const rows: Row[] = []
  let bytes = 0
  for (const [rowid, ...row] of sql.exec(`SELECT rowid, * FROM ${quote(name)} WHERE rowid > ? ORDER BY rowid`, after).raw()) {
    rows.push(row)
    bytes += row.reduce<number>((n, v) => n + sizeOf(v), 0)
    if (bytes >= BATCH_BYTES) return { table: name, rows, next: { table, after: rowid as number } }
  }
  return { table: name, rows, next: table + 1 < tables.length ? { table: table + 1, after: 0 } : null }
}

/** The same for the same rows in the same order. */
export function fingerprint(sql: SqlStorage, tables: string[]) {
  const sum = createHash('sha256')
  for (const name of tables) {
    sum.update(`table ${name}\n`)
    for (const row of sql.exec(`SELECT * FROM ${quote(name)} ORDER BY rowid`).raw()) {
      for (const v of row) sum.update(v instanceof ArrayBuffer ? new Uint8Array(v) : `${typeof v} ${v}\n`)
    }
  }
  return sum.digest('hex')
}

/** When and how much was copied into this object; undefined if it has not been yet. */
export const movedIn = (storage: DurableObjectStorage) => storage.kv.get<{ at: number; rows: number }>(DONE)

/** Everything copied so far away again. */
export function clear(storage: DurableObjectStorage) {
  storage.transactionSync(() => {
    for (const name of plan(storage.sql).tables) storage.sql.exec(`DROP TABLE ${quote(name)}`)
    storage.kv.delete(CURSOR)
    storage.kv.delete(DONE)
  })
}

/**
 * Copies everything from `source` into this (new) object, once. Goes on where it was if it was
 * interrupted, and counts as done only when both sides hold the same.
 */
export async function moveIn(storage: DurableObjectStorage, source: MoveSource, to: string, trial = false) {
  if (movedIn(storage)) return
  const { sql, kv } = storage
  const { create, tables, closedAt } = await source.moveStart(to, trial)
  type State = { cursor: MoveCursor | null; rows: number; closedAt: number }
  let state = kv.get<State>(CURSOR)
  // begun before the old object was in use again: from the start
  if (state?.closedAt !== closedAt) state = undefined
  if (!state) {
    state = { cursor: tables.length ? { table: 0, after: 0 } : null, rows: 0, closedAt }
    // while a new version is being rolled out, this object may have been started empty by the one before
    clear(storage)
    storage.transactionSync(() => {
      for (const statement of create) sql.exec(statement)
      kv.put(CURSOR, state)
    })
  }
  while (state.cursor) {
    const batch: MoveBatch = await source.moveBatch(tables, state.cursor)
    const next: State = { cursor: batch.next, rows: state.rows + batch.rows.length, closedAt }
    storage.transactionSync(() => {
      for (const row of batch.rows) sql.exec(`INSERT INTO ${quote(batch.table)} VALUES (${row.map(() => '?').join(', ')})`, ...row)
      kv.put(CURSOR, next)
    })
    state = next
  }
  if (fingerprint(sql, tables) !== (await source.moveFingerprint(tables))) {
    // should not happen: start again from nothing with the next try
    clear(storage)
    throw new Error('Moving the address book: the copy differs')
  }
  const { rows } = state
  storage.transactionSync(() => {
    kv.delete(CURSOR)
    kv.put(DONE, { at: Date.now(), rows })
  })
  console.log(`moved ${rows} rows in ${tables.length} tables to ${to}`)
}
