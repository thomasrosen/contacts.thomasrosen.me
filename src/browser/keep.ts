import { openedAgain, whatGoes, worth, type Opened } from '../server/keep'
import type { Sql } from '../server/ports'
import type { DeviceFiles, Kept } from './files'

/*
 * Which files stay in this browser. What goes is still on another server and comes back when it is
 * looked at.
 *
 * - How much they may take is chosen in the statistics. Without a limit something goes only when the
 *   browser is running out of room.
 * - What was opened most here stays longest, of whatever kind it is (src/server/keep.ts, the same for
 *   every server). Of those never opened the ones shown longest ago go first.
 * - The smallest previews, what no other server has yet and the pictures of laid maps always stay.
 */

/** what was shown so shortly ago is probably still looked at */
const NOW = 10 * 60_000

/** "preview/400/id", "made/full/id/90", "stream/id", "id" */
export const idIn = (key: string) => (/^(?:preview|made)\/[^/]+\/([^/]+)/.exec(key) ?? /^stream\/(.+)/.exec(key) ?? [, key])[1]!

export type Rules = { /** no other server has all of it yet */ waits: (id: string) => boolean; /** the picture of a map that lies on the big one */ laid: (id: string) => boolean }
const staysHere = (key: string, { waits, laid }: Rules) => key.startsWith('preview/64/') || key.startsWith('parts/') || laid(idIn(key)) || waits(idIn(key))

/** What has to go so that all of it takes no more than `goal`. */
export const goingFrom = (all: Kept[], goal: number, now: number, opened: (id: string) => Opened | undefined, rules: Rules) =>
  whatGoes(all, goal, (f) => ({ size: f.size, stays: staysHere(f.key, rules), now: now - f.seen < NOW, worth: worth(opened(idIn(f.key)), now), seen: f.seen }))

export class Room {
  private sql: Sql
  private files: DeviceFiles
  private rules: Rules
  private timer?: ReturnType<typeof setTimeout>
  private laidMaps: Set<string>
  constructor(sql: Sql, files: DeviceFiles, waits: Rules['waits']) {
    this.sql = sql
    this.files = files
    sql.exec('CREATE TABLE IF NOT EXISTS opened (id TEXT PRIMARY KEY, n REAL NOT NULL, at INTEGER NOT NULL) WITHOUT ROWID')
    sql.exec('CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID')
    this.laidMaps = new Set(JSON.parse(this.setting('laid') ?? '[]') as string[])
    this.rules = { waits, laid: this.laid }
  }
  private setting = (key: string) => this.sql.exec<{ value: string }>('SELECT value FROM settings WHERE key = ?', key).toArray()[0]?.value
  private set = (key: string, value: unknown) => void this.sql.exec('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', key, JSON.stringify(value))

  laid = (id: string) => this.laidMaps.has(id)
  setLaid(ids: string[]) {
    this.laidMaps = new Set(ids)
    this.set('laid', ids)
    this.soon()
  }
  /** In bytes; null: as much as wanted. */
  setLimit(bytes: number | null) {
    this.set('limit', bytes)
    return this.tidy()
  }

  /** Somebody opened a file here, of whatever kind. */
  opened(id: string) {
    const known = this.sql.exec<Opened>('SELECT n, at FROM opened WHERE id = ?', id).toArray()[0], { n, at } = openedAgain(known, Date.now())
    this.sql.exec('INSERT OR REPLACE INTO opened (id, n, at) VALUES (?, ?, ?)', id, n, at)
  }

  soon = () =>
    void (this.timer ??= setTimeout(() => {
      this.timer = undefined
      void this.tidy().catch((err) => console.error('tidy', err))
    }, 1000))
  stop = () => clearTimeout(this.timer)

  /** Removes what is over the limit, or what the browser has no room for. */
  async tidy() {
    const { usage = 0, quota = 0 } = (await navigator.storage?.estimate?.().catch(() => undefined)) ?? {}
    // the address book itself needs room too
    const over = quota ? usage - quota * 0.8 : 0, limit = (JSON.parse(this.setting('limit') ?? 'null') as number | null) ?? Infinity
    if (limit === Infinity && over <= 0) return
    const all = this.files.all(), total = all.reduce((n, f) => n + f.size, 0)
    const opened = new Map(this.sql.exec<Opened & { id: string }>('SELECT id, n, at FROM opened').toArray().map((o) => [o.id, o]))
    const goal = Math.max(0, Math.min(limit, over > 0 ? total - over : Infinity))
    await this.files.delete(goingFrom(all, goal, Date.now(), (id) => opened.get(id), this.rules).map((f) => f.key))
  }

  private removable = () => this.files.all().filter((f) => !staysHere(f.key, this.rules))
  /** What `empty` would free. */
  removableBytes = () => this.removable().reduce((n, f) => n + f.size, 0)
  /** Removes everything that comes back when it is looked at. */
  empty = () => this.files.delete(this.removable().map((f) => f.key))
}
