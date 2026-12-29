import { app } from 'electron'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Update } from './bridge'

/*
 * New versions of what runs here (the server, the menus, the way to the page): three files, made with
 * every version of the website and put beside it (scripts/desktop.ts). They come from the same place as
 * the page in the window, over HTTPS, and are only taken whole: each has to have the checksum that stands
 * in the list. desktop/shell.cjs starts them, and goes back to the one before if they don't get going.
 *
 * The page in the window needs none of this: it renews itself as in every browser.
 */

export type About = { version: string; commit: string; /** when it was made, in seconds: the newest is taken */ built: number; /** what the app itself has to be able to do */ shell: number; /** the app that belongs to it (scripts/appKey.ts): the one for the Mac */ app: string; /** and the ones for other computers, by `process.platform` */ apps?: Record<string, string>; files: Record<string, { url: string; sha256: string }> }
export type Shell = { dir: string; about: About; shell: number; inside: boolean; home: string; versions: string; ok: () => void; isBad: (id: number) => boolean; restart: (quiet?: boolean) => void }

const EVERY = 6 * 60 * 60_000
/** Which app this is; those from before 1.2.0 don't know. */
function ownKey(): string | undefined {
  return (JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8')) as { key?: string }).key
}
/** those before the one that runs, to go back to */
const KEPT = 2

export class Updates {
  state: Update = { phase: 'none' }
  private shell: Shell
  private from: string
  private fetch: typeof fetch
  private changed: () => void
  private running?: Promise<void>
  private next?: About
  private taking?: Promise<boolean>
  private timer?: ReturnType<typeof setInterval>
  constructor(shell: Shell, from: string, fetchIt: typeof fetch, changed: () => void) {
    this.shell = shell
    this.from = from
    this.fetch = fetchIt
    this.changed = changed
  }
  start() {
    void this.look()
    this.timer = setInterval(() => void this.look(), EVERY)
  }
  stop = () => clearInterval(this.timer)
  private newApp = false
  private set(next: Update) {
    this.state = { ...next, newApp: this.newApp }
    this.changed()
  }

  /** Is there a newer one? Nothing of it is loaded before somebody takes it: the app always starts the newest one it has. */
  look = (): Promise<void> => (this.running ??= this.load().finally(() => (this.running = undefined)))
  private async load() {
    // one that is being loaded is not looked past
    if (this.taking) return
    const before = this.state, at = Date.now()
    try {
      const res = await this.fetch(`${this.from}/desktop/latest.json`, { cache: 'no-store', signal: AbortSignal.timeout(20_000) })
      if (!res.ok) throw new Error(`${res.status}`)
      const about = (await res.json()) as About
      this.newApp = (about.apps?.[process.platform] ?? about.app) !== ownKey()
      if (!Number.isInteger(about.built) || about.built <= this.shell.about.built || this.shell.isBad(about.built)) return this.set({ ...before, phase: before.phase === 'ready' ? 'ready' : 'none', at })
      // only the website is a newer one
      if (Object.keys(this.shell.about.files).every((name) => about.files[name]?.sha256 === this.shell.about.files[name].sha256)) return this.set({ phase: 'none', at })
      if (about.shell > this.shell.shell) return this.set({ phase: 'app-too-old', version: about.version, at })
      this.next = about
      this.set({ phase: 'ready', version: about.version, at })
    } catch (err) {
      console.error('update', err)
      this.set(before.phase === 'ready' ? before : { phase: 'failed', at })
    }
  }
  /** Loads the one that was found. True when it is all there, for the next start. */
  take = (): Promise<boolean> => (this.taking ??= this.fetchNext().finally(() => (this.taking = undefined)))
  private async fetchNext() {
    await this.running
    const about = this.next
    if (this.state.phase !== 'ready' || !about) return false
    const dir = join(this.shell.versions, String(about.built)), { version, at } = this.state
    this.set({ phase: 'loading', version, at })
    try {
      if (!existsSync(dir)) await this.get(about, dir)
      return true
    } catch (err) {
      console.error('update', err)
      this.set({ phase: 'failed', at })
      return false
    }
  }
  private async get(about: About, dir: string) {
    const half = `${dir}.half`
    rmSync(half, { recursive: true, force: true })
    mkdirSync(half, { recursive: true })
    for (const name of Object.keys(this.shell.about.files)) {
      const { url, sha256 } = about.files[name], at = new URL(url, this.from)
      if (at.origin !== new URL(this.from).origin) throw new Error(`${name}: from elsewhere`)
      const res = await this.fetch(at.href, { signal: AbortSignal.timeout(5 * 60_000) }), data = Buffer.from(await res.arrayBuffer())
      if (!res.ok || createHash('sha256').update(data).digest('hex') !== sha256) throw new Error(`${name}: not whole`)
      writeFileSync(join(half, name), data)
    }
    writeFileSync(join(half, 'latest.json'), JSON.stringify(about))
    renameSync(half, dir)
    const old = readdirSync(this.shell.versions).filter((d) => /^\d+$/.test(d) && Number(d) < about.built).sort((a, b) => Number(b) - Number(a))
    for (const d of old.slice(KEPT)) if (join(this.shell.versions, d) !== this.shell.dir) rmSync(join(this.shell.versions, d), { recursive: true, force: true })
  }
}
