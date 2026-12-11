import { routePartykitRequest } from 'partyserver'
import { YServer } from 'y-partyserver'
import * as Y from 'yjs'

interface Env {
  AddressBook: DurableObjectNamespace<AddressBook>
  /** Optional shared password. If unset, access is open (local dev). */
  ACCESS_KEY?: string
}

/**
 * One Durable Object per address book ("room").
 *
 * Storage (SQLite inside the Durable Object):
 * - `snapshot`: compacted full Yjs state, rewritten periodically (onSave)
 * - `updates`:  every incoming Yjs update, appended immediately, so nothing is lost
 *               if the object is evicted before the next compaction
 */
export class AddressBook extends YServer<Env> {
  static options = { hibernate: true }
  static callbackOptions = { debounceWait: 5000, debounceMaxWait: 30000 }

  private db() {
    return this.ctx.storage.sql
  }

  async onLoad() {
    const sql = this.db()
    sql.exec(`CREATE TABLE IF NOT EXISTS snapshot (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      state BLOB NOT NULL,
      updated_at INTEGER NOT NULL
    )`)
    sql.exec(`CREATE TABLE IF NOT EXISTS updates (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      created_at INTEGER NOT NULL,
      data BLOB NOT NULL
    )`)

    const snap = sql.exec<{ state: ArrayBuffer }>('SELECT state FROM snapshot WHERE id = 1').toArray()[0]
    if (snap) Y.applyUpdate(this.document, new Uint8Array(snap.state))
    for (const row of sql.exec<{ data: ArrayBuffer }>('SELECT data FROM updates ORDER BY seq')) {
      Y.applyUpdate(this.document, new Uint8Array(row.data))
    }
  }

  async onStart() {
    await super.onStart()
    // Registered after loading, so stored updates are not written twice.
    this.document.on('update', (update: Uint8Array) => {
      this.db().exec('INSERT INTO updates (created_at, data) VALUES (?, ?)', Date.now(), update)
    })
  }

  /** Compaction: fold the update log into one snapshot. */
  async onSave() {
    const state = Y.encodeStateAsUpdate(this.document)
    this.ctx.storage.transactionSync(() => {
      const sql = this.db()
      sql.exec(
        'INSERT INTO snapshot (id, state, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at',
        state,
        Date.now(),
      )
      sql.exec('DELETE FROM updates')
    })
  }

  /** GET /parties/address-book/<room>/backup → full Yjs state as binary download. */
  async onRequest(request: Request) {
    if (new URL(request.url).pathname.endsWith('/backup')) {
      return new Response(Y.encodeStateAsUpdate(this.document), {
        headers: {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename="${this.name}-${new Date().toISOString().slice(0, 10)}.yjs"`,
        },
      })
    }
    return new Response('Not found', { status: 404 })
  }
}

function authorized(request: Request, env: Env) {
  if (!env.ACCESS_KEY) return true
  const url = new URL(request.url)
  const key = url.searchParams.get('key') ?? request.headers.get('x-access-key')
  return key === env.ACCESS_KEY
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    if (url.pathname === '/api/check') {
      return new Response(null, { status: authorized(request, env) ? 204 : 401 })
    }

    const guard = (req: Request) => (authorized(req, env) ? undefined : new Response('Unauthorized', { status: 401 }))
    const res = await routePartykitRequest(request, env, { onBeforeConnect: guard, onBeforeRequest: guard })
    return res ?? new Response('Not found', { status: 404 })
  },
} satisfies ExportedHandler<Env>
