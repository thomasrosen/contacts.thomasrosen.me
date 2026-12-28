import { spawn, type ChildProcess } from 'node:child_process'
import { createInterface } from 'node:readline'

/*
 * Makes the three previews of a picture, a video or a PDF. A program does it that knows what this
 * computer can read: in the Mac app that is the app itself (mac/Pictures.swift), with what the Mac
 * brings along, also for HEIC, RAW and films. It gets a line of JSON for every file and answers
 * with one. Without it the devices make the previews, as they do for everything else.
 */

export type Made = { w: number; h: number }
type Job = { path: string; out: Record<string, string> }
/** a file it chokes on must not hold up all others */
const PATIENCE = 90_000

export class Pictures {
  private command: string[]
  private child?: ChildProcess
  private count = 0
  private waiting = new Map<number, (made: Made | null) => void>()
  constructor(command = process.env.CONTACTS_PICTURES ?? '') {
    this.command = command ? (JSON.parse(command) as string[]) : []
  }
  can = () => this.command.length > 0

  /** null: it can't be read. */
  make(path: string, out: Job['out']): Promise<Made | null> {
    const child = (this.child ??= this.start()), n = ++this.count
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        console.error('pictures', 'no answer', path)
        this.stop()
      }, PATIENCE)
      this.waiting.set(n, (made) => {
        clearTimeout(timer)
        this.waiting.delete(n)
        resolve(made)
      })
      child.stdin!.write(`${JSON.stringify({ n, path, out })}\n`)
    })
  }
  private start() {
    const child = spawn(this.command[0], this.command.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] })
    child.on('error', (err) => console.error('pictures', err))
    child.stdin.on('error', () => {})
    child.on('close', () => {
      if (this.child !== child) return
      this.child = undefined
      for (const f of this.waiting.values()) f(null)
    })
    createInterface({ input: child.stdout }).on('line', (line) => {
      const { n, w, h } = JSON.parse(line) as { n: number; w?: number; h?: number }
      this.waiting.get(n)?.(w && h ? { w, h } : null)
    })
    return child
  }
  stop() {
    this.child?.kill('SIGKILL')
  }
}
