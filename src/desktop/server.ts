import { spawn, type ChildProcess } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { appendFileSync, createWriteStream, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join, sep } from 'node:path'
import { createInterface } from 'node:readline'
import { tr } from '../i18n'
import type { Change, Report } from '../archive/main'

/*
 * The server on this computer: a program of its own (src/archive/main.ts), so that nothing it does can
 * hold up the window, and a disk that is pulled out can't take the app with it. It runs with the Node
 * that Electron brings along, says how it stands in lines of JSON, and is told what to do the same way.
 * When the app ends its input ends, and with that the server.
 */

type Said = { state?: string; n?: number; error?: string }

export class LocalServer {
  /** lets the window of this app in without a password; another one with every start */
  readonly ticket = randomBytes(32).toString('base64url')
  report?: Report
  private lang: string
  private file: string
  private helper?: string
  private config: string
  private log: string
  private changed: () => void
  private child?: ChildProcess
  private disks?: ChildProcess
  private wanted = false
  private count = 0
  private answers = new Map<number, (error: string) => void>()
  private watchers = new Set<() => void>()

  /** `helper`: makes previews, asks Apple's model and says when a disk goes (desktop/mac). */
  constructor(o: { lang: string; file: string; helper?: string; config: string; log: string; changed: () => void }) {
    this.lang = o.lang
    this.file = o.file
    this.helper = o.helper
    this.config = o.config
    this.log = o.log
    this.changed = o.changed
  }

  start() {
    if (this.wanted) return
    this.wanted = true
    this.run()
    this.watchDisks()
  }
  private run() {
    mkdirSync(dirname(this.log), { recursive: true })
    const long = existsSync(this.log) && statSync(this.log).size > 5_000_000
    const log = createWriteStream(this.log, { flags: long ? 'w' : 'a' })
    log.on('error', () => {})
    const c = (this.child = spawn(process.execPath, [this.file, 'start', '--app'], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', NODE_NO_WARNINGS: '1', CONTACTS_LANG: this.lang, CONTACTS_TICKET: this.ticket, CONTACTS_ARCHIVE: this.config, ...(this.helper ? { CONTACTS_PICTURES: JSON.stringify([this.helper, '--pictures']), CONTACTS_MODEL: JSON.stringify([this.helper, '--model']) } : {}) },
      stdio: ['pipe', 'pipe', 'pipe'],
    }))
    c.stderr!.pipe(log)
    c.stdin!.on('error', () => {})
    c.on('error', (err) => console.error('server', err))
    createInterface({ input: c.stdout! }).on('line', (line) => this.heard(line))
    c.on('close', () => {
      if (this.child !== c) return
      this.child = this.report = undefined
      for (const f of this.answers.values()) f(tr('archive.state-failed'))
      this.answers.clear()
      this.changed()
      if (this.wanted) setTimeout(() => this.wanted && !this.child && this.run(), 3000)
    })
  }
  private heard(line: string) {
    let m: Said
    try {
      m = JSON.parse(line) as Said
    } catch {
      return
    }
    if (m.n !== undefined) {
      this.answers.get(m.n)?.(m.error ?? '')
      this.answers.delete(m.n)
    } else if (m.state) {
      this.report = m as Report
      this.watchers.forEach((f) => f())
      this.changed()
    }
  }

  tell(what: string, set?: Change): Promise<string> {
    const n = ++this.count
    return new Promise((done) => {
      if (!this.child) return done(tr('archive.state-failed'))
      if (what === 'set') this.answers.set(n, done)
      else done('')
      this.child.stdin!.write(`${JSON.stringify({ do: what, n, ...(set ? { set } : {}) })}\n`)
    })
  }

  /** Everything is closed first. */
  async stop() {
    this.wanted = false
    this.disks?.kill()
    this.disks = undefined
    const c = this.child
    if (!c || c.exitCode !== null) return
    const gone = new Promise<void>((r) => c.once('exit', () => r()))
    c.stdin!.end()
    await Promise.race([gone, new Promise((r) => setTimeout(r, 6000))])
    if (c.exitCode === null) c.kill('SIGKILL')
  }

  /** A disk is about to go: the Mac waits for the answer, and until then everything on it is closed. */
  private watchDisks() {
    if (!this.helper) return
    const d = (this.disks = spawn(this.helper, ['--disks'], { stdio: ['pipe', 'pipe', 'ignore'] }))
    d.on('error', (err) => console.error('disks', err))
    d.stdin!.on('error', () => {})
    createInterface({ input: d.stdout! }).on('line', async (volume) => {
      const from = Date.now()
      await this.release(volume)
      d.stdin!.write('ok\n')
      appendFileSync(this.log, `${new Date(from).toISOString()} ${volume} goes, closed after ${Date.now() - from} ms\n`)
    })
    d.on('close', () => this.disks === d && setTimeout(() => this.wanted && this.disks === d && this.watchDisks(), 3000))
  }
  private async release(volume: string) {
    const folder = this.report?.folder, away = () => !['running', 'starting'].includes(this.report?.state ?? '')
    if (!folder || away() || !(folder + sep).startsWith(volume === sep ? sep : join(volume, sep))) return
    await new Promise<void>((done) => {
      const look = () => {
        if (!away()) return
        this.watchers.delete(look)
        clearTimeout(late)
        done()
      }
      const late = setTimeout(() => (this.watchers.delete(look), done()), 6000)
      this.watchers.add(look)
      void this.tell('release')
    })
  }
}
