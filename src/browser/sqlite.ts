import sqlite3InitModule, { type BindingSpec, type PreparedStatement, type SqlValue as Value } from '@sqlite.org/sqlite-wasm'
import type { Sql, SqlValue } from '../server/ports'

/*
 * SQLite in the browser, for the same server code as everywhere (src/server/ports.ts). It is the
 * official one, compiled to WebAssembly (415 KB as it is sent), with its file in the origin's private
 * file system: no other page can read it. That only works in a worker, and only for one at a time
 * (page.ts takes care of it). Needs Safari 16.4 or newer and no special headers.
 */

/** a pool of files SQLite uses under names of its own */
const POOL = 'contacts-server'
/** another tab, just closed, may need this long to let go of the files */
const PATIENCE = 8000

export type Database = {
  sql: Sql
  transaction: <T>(f: () => T) => T
  bytes: () => number
  /** nothing is kept: a private window */
  temporary: boolean
  close: () => void
  /** all of it is gone, and closed */
  wipe: () => Promise<void>
}

export async function openDatabase(name: string): Promise<Database> {
  const sqlite3 = await sqlite3InitModule()
  const openPool = async () => {
    // a private window has no such files, or refuses them
    if (!navigator.storage?.getDirectory || !(await navigator.storage.getDirectory().catch(() => null))) return null
    for (const until = Date.now() + PATIENCE; ; ) {
      try {
        // without preserveOnInitFailure it DELETES all files if it can't have them right away, which is so after every reload
        return await sqlite3.installOpfsSAHPoolVfs({ name: POOL, forceReinitIfPreviouslyFailed: true, preserveOnInitFailure: true } as { name: string })
      } catch (err) {
        const { name: why } = err as Error
        // not there at all, or somebody else has it
        if (!['NoModificationAllowedError', 'InvalidStateError'].includes(why)) return console.error('no files for the database', err), null
        if (Date.now() > until) throw err
        await new Promise((r) => setTimeout(r, 200))
      }
    }
  }
  const pool = await openPool(), file = `/${name}.db`
  const open = () => {
    if (!pool) return new sqlite3.oo1.DB(':memory:')
    const db = new pool.OpfsSAHPoolDb(file)
    // only one worker has the file anyway; without waiting for the disk after every single change (a crash of the computer may take the last seconds, never the whole)
    db.exec('PRAGMA locking_mode = exclusive; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL')
    db.exec('SELECT COUNT(*) FROM sqlite_master')
    return db
  }
  let db: ReturnType<typeof open>
  try {
    db = open()
  } catch (err) {
    // damaged: everything is loaded again from the other servers
    if (!pool || !/CORRUPT|NOTADB/.test(String(err))) throw err
    console.error('the database was damaged', err)
    await pool.wipeFiles()
    db = open()
  }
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
  const end = () => {
    for (const s of known.values()) s.finalize()
    known.clear()
    db.close()
  }
  return {
    sql,
    transaction: (f) => db.savepoint(f),
    bytes: () => one('PRAGMA page_count') * one('PRAGMA page_size'),
    temporary: !pool,
    close() {
      end()
      pool?.pauseVfs()
    },
    async wipe() {
      end()
      await pool?.removeVfs()
    },
  }
}
