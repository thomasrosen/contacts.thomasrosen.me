import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import type { Sql, SqlValue } from '../server/ports'

/*
 * SQLite of Node, for the same server code as everywhere (src/server/ports.ts). Only one process has
 * it at a time, and the file is safe when a disk is pulled out: at worst the last seconds are missing,
 * which come again from the cloud and from the folder.
 */

export type Database = { sql: Sql; transaction: <T>(f: () => T) => T; bytes: () => number; copyTo: (file: string) => void; close: () => void }

export function openDatabase(file: string): Database {
  const db = new DatabaseSync(file)
  // without a shared memory file, which some disks can't have
  db.exec('PRAGMA locking_mode = exclusive; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA checkpoint_fullfsync = 1; PRAGMA cache_size = -64000')
  db.exec('BEGIN IMMEDIATE; COMMIT')
  /** the same questions come again and again */
  const known = new Map<string, StatementSync>()
  const asStored = (v: unknown) => (v instanceof Uint8Array ? (v.byteLength === v.buffer.byteLength ? v.buffer : v.slice().buffer) : v) as SqlValue
  const sql: Sql = {
    exec<T extends Record<string, SqlValue>>(query: string, ...values: (SqlValue | Uint8Array)[]) {
      let s = known.get(query)
      if (!s) known.set(query, (s = db.prepare(query)))
      const rows = s.all(...values.map((v) => (v instanceof ArrayBuffer ? new Uint8Array(v) : v) as SQLInputValue)).map((r) => {
        for (const k in r) if (typeof r[k] === 'object' && r[k]) (r as Record<string, unknown>)[k] = asStored(r[k])
        return r as T
      })
      return { toArray: () => rows, [Symbol.iterator]: () => rows[Symbol.iterator]() }
    },
  }
  let depth = 0
  const one = (q: string) => Number(Object.values(db.prepare(q).get() ?? {})[0])
  return {
    sql,
    transaction(f) {
      const name = `t${depth++}`
      db.exec(`SAVEPOINT ${name}`)
      try {
        const out = f()
        db.exec(`RELEASE ${name}`)
        return out
      } catch (err) {
        db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`)
        throw err
      } finally {
        depth--
      }
    },
    bytes: () => one('PRAGMA page_count') * one('PRAGMA page_size'),
    copyTo: (to) => void db.prepare('VACUUM INTO ?').run(to),
    close() {
      known.clear()
      db.close()
    },
  }
}
