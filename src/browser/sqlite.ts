import sqlite3InitModule, { type BindingSpec, type PreparedStatement, type SqlValue as Value } from '@sqlite.org/sqlite-wasm'
import type { Sql, SqlValue } from '../server/ports'

/*
 * SQLite in the browser, for the same server code as everywhere (src/server/ports.ts). It is the
 * official one, compiled to WebAssembly (415 KB as it is sent), with its file in the origin's private
 * file system: no other page can read it. That only works in a worker, and only for one at a time
 * (server.worker.ts takes care of it). Needs Safari 16.4 or newer and no special headers.
 */

/** a pool of files SQLite uses under names of its own */
const POOL = 'contacts-server'

export type Database = { sql: Sql; transaction: <T>(f: () => T) => T; bytes: () => number; close: () => void }

export async function openDatabase(name: string): Promise<Database> {
  const sqlite3 = await sqlite3InitModule(), pool = await sqlite3.installOpfsSAHPoolVfs({ name: POOL })
  const db = new pool.OpfsSAHPoolDb(`/${name}.db`)
  // only one worker has the file anyway; without waiting for the disk after every single change (a crash of the computer may take the last seconds, never the whole)
  db.exec('PRAGMA locking_mode = exclusive; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL')
  /** the same questions come again and again: each is only prepared once */
  const known = new Map<string, PreparedStatement>()
  const asStored = (v: Value) => (v instanceof Uint8Array ? (v.byteLength === v.buffer.byteLength ? v.buffer : v.slice().buffer) : typeof v === 'bigint' ? Number(v) : v) as SqlValue
  const sql: Sql = {
    exec<T extends Record<string, SqlValue>>(query: string, ...values: (SqlValue | Uint8Array)[]) {
      let s = known.get(query)
      if (!s) known.set(query, (s = db.prepare(query)))
      const rows: T[] = []
      try {
        if (values.length) s.bind(values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v)) as BindingSpec)
        const names = s.columnCount ? s.getColumnNames([]) : []
        while (s.step()) rows.push(Object.fromEntries(names.map((n, i) => [n, asStored(s.get(i) as Value)])) as T)
      } finally {
        s.reset(true)
      }
      return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  }
  const one = (q: string) => Number(db.selectValue(q))
  return {
    sql,
    transaction: (f) => db.savepoint(f),
    bytes: () => one('PRAGMA page_count') * one('PRAGMA page_size'),
    close() {
      for (const s of known.values()) s.finalize()
      db.close()
    },
  }
}
