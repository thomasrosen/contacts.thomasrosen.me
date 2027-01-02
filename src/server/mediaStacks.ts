import { labelIds } from '../model/mediaLabels'
import { stays, type Likes, type Similar, type Stacks } from '../model/mediaFar'
import { hasPicture, sortTime, type Media } from '../model/media'
import { NO_PRINT } from '../model/photoPrint'
import { ones, wordsOf } from '../model/bits'
import { bond, byRank, canStack, dateHint, edgesOfTwo, FAR, infoOf, lookOf, NEAR, SERIES, stacksOf, type Look, type Pictured, type Rank } from '../model/stacks'
import { likeOf, similarIn, WORDS, type Like } from '../model/photoAlike'
import type { Seen, Sql } from './ports'

/*
 * Which photos belong together, for a whole library (what decides: src/model/stacks.ts), and which are
 * similar to one (src/model/photoAlike.ts). Two tables that can be made again at any time:
 *
 * - find_look:  of each photo what is needed to find those that may belong to it, and what decides whether
 *               it lies on top. `todo`: it still has to be compared with the others
 * - find_alike: two photos that belong together, and how surely; below 0: somebody said they don't
 *
 * With 200,000 photos comparing one with all others takes a few milliseconds. It is done a part at a
 * time, so that others are answered in between; what is known by then can be asked for all the time. What
 * is compared is held in memory only while it is needed.
 */

type Host = { sql: Sql; transaction: <T>(f: () => T) => T; entries: (ids: string[]) => Media[] }
type LookRow = { id: string; at: number; dhash: string; print: string }

/** so long is worked before others get their turn */
const TURN = 40
/** what is compared leaves the memory after this */
const IDLE = 60_000
const D = 8

/** What all photos are compared by, side by side. */
type Memory = { ids: string[]; of: Map<string, number>; at: Float64Array; dhash: Uint32Array; prints: Uint32Array; /** compared with all others */ done: Uint8Array }

export class MediaStacks {
  private host: Host
  private memory?: Memory
  private idle?: ReturnType<typeof setTimeout>
  private looks = new Map<string, Look>()
  /** counts up with every change of what `stacks` says */
  private changes = 1
  private start = Math.random().toString(36).slice(2, 8)
  private kept?: { of: number; stacks: Rank[][] }
  constructor(host: Host) {
    this.host = host
  }

  drop() {
    for (const t of ['find_look', 'find_alike']) this.host.sql.exec(`DROP TABLE IF EXISTS ${t}`)
  }
  make() {
    const { sql } = this.host
    sql.exec('CREATE TABLE IF NOT EXISTS find_look (id TEXT PRIMARY KEY, at INTEGER NOT NULL, dhash TEXT NOT NULL, print TEXT NOT NULL, burst TEXT, hash TEXT NOT NULL, other TEXT NOT NULL, info INTEGER NOT NULL, labels TEXT NOT NULL, stack INTEGER NOT NULL, todo INTEGER NOT NULL) WITHOUT ROWID')
    sql.exec('CREATE INDEX IF NOT EXISTS find_look_at ON find_look (at)')
    sql.exec('CREATE INDEX IF NOT EXISTS find_look_burst ON find_look (burst) WHERE burst IS NOT NULL')
    sql.exec('CREATE INDEX IF NOT EXISTS find_look_hash ON find_look (hash)')
    sql.exec('CREATE INDEX IF NOT EXISTS find_look_todo ON find_look (todo) WHERE todo = 1')
    sql.exec('CREATE TABLE IF NOT EXISTS find_alike (a TEXT NOT NULL, b TEXT NOT NULL, much REAL NOT NULL, PRIMARY KEY (a, b)) WITHOUT ROWID')
    sql.exec('CREATE INDEX IF NOT EXISTS find_alike_b ON find_alike (b)')
  }

  private forget(id: string) {
    const { sql } = this.host
    if (sql.exec('SELECT 1 FROM find_alike WHERE a = ? OR b = ? LIMIT 1', id, id).toArray().length) {
      sql.exec('DELETE FROM find_alike WHERE a = ? OR b = ?', id, id)
      this.changes++
    }
  }
  /** An entry changed. */
  put(m: Media) {
    const { sql } = this.host, before = sql.exec<{ at: number; dhash: string; print: string; other: string; info: number; labels: string }>('SELECT at, dhash, print, other, info, labels FROM find_look WHERE id = ?', m.id).toArray()[0]
    this.looks.delete(m.id)
    if (m.purged || m.deletedAt || stays(m) || !hasPicture(m)) {
      if (!before) return
      this.forget(m.id)
      sql.exec('DELETE FROM find_look WHERE id = ?', m.id)
      this.memory = undefined
      return
    }
    const { dhash = '', burst, seen, with: w = [], apart = [], dates, piece } = m.props
    const now = { at: sortTime(m), dhash: dhash === NO_PRINT ? '' : dhash, print: seen?.print ?? '', other: JSON.stringify([burst, m.hash, w, apart, dates?.length ?? 0, m.w, m.h, labelIds(m).has('org-category-document'), labelIds(m).has('org-category-receipt'), ...(piece ? [piece.all] : [])]), info: infoOf(m), labels: [...labelIds(m).keys()].join(' ') }
    const same = before && before.at === now.at && before.dhash === now.dhash && before.print === now.print && before.other === now.other
    if (same && before.info === now.info && before.labels === now.labels) return
    const stack = canStack(m)
    if (same) {
      sql.exec('UPDATE find_look SET info = ?, labels = ? WHERE id = ?', now.info, now.labels, m.id)
      if (sql.exec('SELECT 1 FROM find_alike WHERE a = ? OR b = ? LIMIT 1', m.id, m.id).toArray().length) this.changes++
      return
    }
    this.forget(m.id)
    sql.exec('INSERT OR REPLACE INTO find_look (id, at, dhash, print, burst, hash, other, info, labels, stack, todo) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', m.id, now.at, now.dhash, now.print, burst ?? null, m.hash, now.other, now.info, now.labels, stack ? 1 : 0, stack ? 1 : 0)
    if (this.memory) this.keep(this.memory, { id: m.id, ...now }, false)
  }

  // ---------------------------------------------------------------- in memory

  private keep(all: Memory, r: LookRow, done: boolean) {
    let i = all.of.get(r.id)
    if (i === undefined) {
      i = all.ids.length
      if (i >= all.at.length) {
        const more = Math.ceil(i * 1.2) + 100, grown = <T extends Float64Array | Uint32Array | Uint8Array>(old: T, next: T) => (next.set(old), next)
        all.at = grown(all.at, new Float64Array(more))
        all.dhash = grown(all.dhash, new Uint32Array(more * D))
        all.prints = grown(all.prints, new Uint32Array(more * WORDS))
        all.done = grown(all.done, new Uint8Array(more))
      }
      all.ids.push(r.id)
      all.of.set(r.id, i)
    }
    const put = (to: Uint32Array, n: number, print: string) => {
      const words = print ? wordsOf(print) : undefined
      if (words?.length === n) to.set(words, i * n)
      else to.fill(0, i * n, (i + 1) * n)
    }
    all.at[i] = r.at
    put(all.dhash, D, r.dhash)
    put(all.prints, WORDS, r.print)
    all.done[i] = done ? 1 : 0
  }
  private all(): Memory {
    clearTimeout(this.idle)
    this.idle = setTimeout(() => (this.memory = undefined), IDLE)
    // a server that only runs on its own for this can end
    ;(this.idle as { unref?: () => void }).unref?.()
    if (this.memory) return this.memory
    const n = this.host.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM find_look').toArray()[0].n
    const all: Memory = { ids: [], of: new Map(), at: new Float64Array(n), dhash: new Uint32Array(n * D), prints: new Uint32Array(n * WORDS), done: new Uint8Array(n) }
    for (const r of this.host.sql.exec<LookRow & { todo: number }>('SELECT id, at, dhash, print, todo FROM find_look')) this.keep(all, r, !r.todo)
    return (this.memory = all)
  }

  // ---------------------------------------------------------------- comparing

  /** Those that may belong to it; whether they do, `bond` says. */
  private near(look: Look, taken: number, all: Memory): string[] {
    const { sql } = this.host, out = new Set([...look.with, ...look.apart, ...look.piece]), { dhash, at, done } = all, mine = look.dhash
    if (mine)
      for (let k = 0, w = 0; k < all.ids.length; k++, w += D) {
        // the later one of two finds both
        if (!done[k]) continue
        let bits = ones(dhash[w] ^ mine[0]) + ones(dhash[w + 1] ^ mine[1]) + ones(dhash[w + 2] ^ mine[2])
        if (bits > NEAR.bits) continue
        for (let x = 3; x < D; x++) bits += ones(dhash[w + x] ^ mine[x])
        if (bits <= FAR.bits || (bits <= NEAR.bits && Math.abs(at[k] - taken) < 3_600_000)) out.add(all.ids[k])
      }
    const more = [...sql.exec<{ id: string }>('SELECT id FROM find_look WHERE at BETWEEN ? AND ?', taken - SERIES * 60_000, taken + SERIES * 60_000), ...sql.exec<{ id: string }>('SELECT id FROM find_look WHERE hash = ?', look.hash), ...(look.burst ? sql.exec<{ id: string }>('SELECT id FROM find_look WHERE burst = ?', look.burst) : [])]
    for (const r of more) out.add(r.id)
    out.delete(look.id)
    return [...out]
  }
  private lookAt(ids: string[]): Look[] {
    if (this.looks.size > 3000) this.looks.clear()
    for (const m of this.host.entries(ids.filter((id) => !this.looks.has(id)))) if (canStack(m)) this.looks.set(m.id, lookOf(m))
    return ids.flatMap((id) => this.looks.get(id) ?? [])
  }
  private compare(id: string, all: Memory) {
    const { sql } = this.host, [look] = this.lookAt([id])
    if (look) {
      let some = false
      for (const other of this.lookAt(this.near(look, all.at[all.of.get(id)!], all))) for (const [a, b, much] of edgesOfTwo(look, other)) {
        sql.exec('INSERT OR REPLACE INTO find_alike (a, b, much) VALUES (?, ?, ?)', a, b, much)
        some = true
      }
      if (some) this.changes++
    }
    sql.exec('UPDATE find_look SET todo = 0 WHERE id = ?', id)
    const i = all.of.get(id)
    if (i !== undefined) all.done[i] = 1
  }

  private working?: Promise<void>
  left = () => this.host.sql.exec<{ n: number }>('SELECT COUNT(*) AS n FROM find_look WHERE todo = 1').toArray()[0].n
  /** Compares what is new, until nothing is left. */
  work(): Promise<void> {
    return (this.working ??= (async () => {
      for (;;) {
        const todo = this.host.sql.exec<{ id: string }>('SELECT id FROM find_look WHERE todo = 1 LIMIT 200').toArray().map((r) => r.id)
        if (!todo.length) return
        while (todo.length) {
          const until = Date.now() + TURN
          this.host.transaction(() => {
            const all = this.all()
            while (todo.length && Date.now() < until) {
              const id = todo.pop()!
              if (all.of.has(id)) this.compare(id, all)
              else this.host.sql.exec('UPDATE find_look SET todo = 0 WHERE id = ?', id)
            }
          })
          await new Promise((r) => setTimeout(r, 2))
        }
      }
    })().finally(() => (this.working = undefined)))
  }

  // ---------------------------------------------------------------- answers

  private ranked(): Rank[][] {
    if (this.kept?.of !== this.changes) {
      const { sql } = this.host, edges = sql.exec<{ a: string; b: string; much: number }>('SELECT a, b, much FROM find_alike').toArray()
      const rank = new Map(sql.exec<{ id: string; at: number; info: number; labels: string }>('SELECT id, at, info, labels FROM find_look WHERE id IN (SELECT a FROM find_alike UNION SELECT b FROM find_alike)').toArray().map((r): [string, Rank] => [r.id, { ...r, labels: r.labels ? r.labels.split(' ') : [] }]))
      this.kept = { of: this.changes, stacks: stacksOf(edges.map((e) => [e.a, e.b, e.much])).map((s) => s.flatMap((id) => rank.get(id) ?? [])).filter((s) => s.length > 1) }
    }
    return this.kept!.stacks
  }
  /** All stacks, in each the one that lies on top first. `front`: the labels that count for it. `known`: what is asked for is only sent if it is something else. */
  stacks(front: string[], known?: string, seen?: Seen): Stacks {
    void this.work().catch((err) => console.error('stacks', err))
    const of = `${this.start} ${this.changes} ${front.join(' ')}${seen ? ` ${seen.key}` : ''}`, left = this.left()
    if (known === of) return { of, left }
    const by = byRank(new Set(front))
    // a stack of which somebody sees only one is none for them
    return { of, left, stacks: this.ranked().map((s) => [...s].sort(by).map((r) => r.id).filter((id) => !seen || seen.has(id))).filter((s) => s.length > 1) }
  }
  /** Changes whenever `series` does. */
  state = () => `${this.start} ${this.changes}`
  series = () => this.ranked().map((s) => s.map((r) => r.id))
  /** Which of any two photos lies on top, as within a stack. */
  better(front: string[]): (a: string, b: string) => number {
    const rank = new Map(this.host.sql.exec<{ id: string; at: number; info: number; labels: string }>('SELECT id, at, info, labels FROM find_look').toArray().map((r): [string, Rank] => [r.id, { ...r, labels: front.length && r.labels ? r.labels.split(' ') : [] }]))
    const by = byRank(new Set(front)), none = (id: string): Rank => ({ id, labels: [], info: 0, at: 0 })
    return (a, b) => by(rank.get(a) ?? none(a), rank.get(b) ?? none(b))
  }
  private hinted?: { of: number; ids: string[][] }
  /** Photos of which another one in the stack knows the date better, and which one (`dateHint`). */
  async dated(seen?: Seen): Promise<[string, string][]> {
    const hints = (stack: string[]) => {
      const all = this.host.entries(seen ? stack.filter((id) => seen.has(id)) : stack)
      return all.flatMap((m): [string, string][] => {
        const hint = dateHint(m, all)
        return hint ? [[m.id, hint.photo.id]] : []
      })
    }
    const of = this.changes
    if (this.hinted?.of !== of) {
      const ids: string[][] = []
      let until = Date.now() + TURN
      for (const s of this.ranked().map((s) => s.map((r) => r.id))) {
        if (hints(s).length) ids.push(s)
        if (Date.now() < until) continue
        await new Promise((r) => setTimeout(r, 2))
        until = Date.now() + TURN
      }
      this.hinted = { of, ids }
    }
    return this.hinted.ids.flatMap(hints)
  }
  /** Those a file would be in one stack with. */
  private stackOf(file: Pictured): string[] {
    const look = lookOf(file), found = new Set(this.lookAt(this.near(look, look.at === undefined ? 0 : sortTime(file as Media), this.all())).flatMap((x) => (bond(look, x) ? [x.id] : [])))
    if (found.size) for (const s of this.ranked()) if (s.some((r) => found.has(r.id))) for (const r of s) found.add(r.id)
    return [...found]
  }
  /** All that are similar to a photo or to what is known of a picture; without itself. */
  similar(q: Similar, seen?: Seen): Likes {
    if (seen && q.id && !seen.has(q.id)) return { stack: [], similar: [] }
    const only = (ids: string[]) => (seen ? ids.filter((id) => seen.has(id)) : ids), stack = q.file ? this.stackOf(q.file) : []
    return { stack: only(stack), similar: only(this.alike(q, stack)) }
  }
  private alike({ id, like }: Similar, stack: string[]): string[] {
    const [m] = id ? this.host.entries([id]) : [], what: Like | undefined = like ?? (m && likeOf(m)), all = this.all(), n = all.ids.length
    if (!what) return []
    const spots = new Map(this.host.sql.exec<{ id: string; lng: number; lat: number }>('SELECT id, lng, lat FROM find_media WHERE lng IS NOT NULL').toArray().map((r) => [r.id, r]))
    const at = (key: 'lng' | 'lat') => (what.spot ? Float64Array.from({ length: n }, (_, i) => spots.get(all.ids[i])?.[key] ?? NaN) : [])
    const tagged = (tag: string) => this.host.sql.exec<{ id: string }>('SELECT id FROM find_tags WHERE tag = ?', tag).toArray().flatMap((r) => all.of.get(r.id) ?? [])
    return similarIn(what, { ids: all.ids, at: all.at, lng: at('lng'), lat: at('lat'), prints: all.prints, tagged }, new Set(id ? [id] : stack)).map(([i]) => all.ids[i])
  }
}
