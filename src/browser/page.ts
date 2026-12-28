import { failed, refused } from '../model/transfer'
import { ROOM } from '../model/room'
import { CHANNEL, channelOf, LOCK, lockOf, PROTOCOL, type Answer, type Ask, type FromServer, type FromWorker, type ServerState, type Serving, type ToServer, type ToWorker } from './messages'

/*
 * How a page reaches the server of this browser (server.worker.ts), which is the only one it asks.
 *
 * There is one for all tabs. Each tab wants the same lock; whoever gets it starts the worker, and the
 * others talk to it over a BroadcastChannel. When that tab is closed the lock goes to the next one,
 * which starts the server again with the same files. Whatever was asked and not answered by then is
 * asked again.
 */

const id = crypto.randomUUID()
/** no sign of a server for so long although this tab is looked at: this tab takes over */
const SILENT = 12_000

let key = ''
let worker: Worker | undefined, shared: BroadcastChannel | undefined
let ready = false
let last: ServerState | undefined
let trouble = ''
let count = 0
const waiting = new Map<number, { ask: Ask; done: (a: Answer) => void }>()

type On = { ready: () => void; sync: (data: Uint8Array | string) => void; state: (s: ServerState) => void; progress: (id: string, part: number) => void; failed: (why: string) => void }
const listeners: { [K in keyof On]: Set<On[K]> } = { ready: new Set(), sync: new Set(), state: new Set(), progress: new Set(), failed: new Set() }
/** Hears of what the server says; gives what ends that. */
export function onServer<K extends keyof On>(what: K, f: On[K]) {
  listeners[what].add(f)
  return () => void listeners[what].delete(f)
}
const emit = <K extends keyof On>(what: K, ...a: Parameters<On[K]>) => listeners[what].forEach((f) => (f as (...a: Parameters<On[K]>) => void)(...a))

export const serverReady = () => ready
export const serverState = () => last
/** Why there is no server, '' if nothing is wrong. */
export const serverTrouble = () => trouble

const post = (m: ToServer) => (worker ? worker.postMessage(m satisfies ToWorker) : shared?.postMessage(m))
const hello = () => post({ from: id, hello: PROTOCOL, key })

let heard = 0
function take(m: FromServer) {
  heard = Date.now()
  if ('ready' in m) {
    if (!m.ready) return
    ready = true
    trouble = ''
    emit('ready')
    for (const { ask } of waiting.values()) post({ from: id, ...ask })
  } else if ('sync' in m) emit('sync', m.sync)
  else if ('state' in m) emit('state', (last = m.state))
  else if ('progress' in m) emit('progress', ...m.progress)
  else {
    const w = waiting.get(m.answer)
    waiting.delete(m.answer)
    w?.done(m)
  }
}

/** This tab runs the server, until it can't or has to make room for another one. */
function serve() {
  return new Promise<void>((over) => {
    const w = new Worker(new URL('./server.worker.ts', import.meta.url), { type: 'module', name: id })
    const end = () => {
      if (worker !== w) return
      worker = undefined
      ready = false
      w.terminate()
      over()
    }
    release = end
    w.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      if ('stopped' in data) end()
      else if ('failed' in data) {
        emit('failed', (trouble = data.failed))
        end()
      } else take(data)
    }
    w.onerror = (e) => {
      // one that did not even load says nothing more
      if (ready) return
      emit('failed', (trouble = e.message || 'worker'))
      end()
    }
    worker = w
    ready = false
    w.postMessage({ start: { name: ROOM, key } } satisfies ToWorker)
    hello()
  })
}
let release: (() => void) | undefined

const visible = () => document.visibilityState === 'visible'
const untilVisible = () => (visible() ? Promise.resolve() : new Promise<void>((r) => document.addEventListener('visibilitychange', () => r(), { once: true })))

/** Waits for its turn, again and again. */
async function takeTurns() {
  for (;;) {
    await navigator.locks.request(LOCK, serve).catch((err) => {
      // another tab took it: this one was asleep
      console.error('server', err)
      release?.()
    })
    hello()
    await new Promise((r) => setTimeout(r, trouble ? 3000 : 300))
    // whoever made room does not want it back at once
    await untilVisible()
  }
}

let started = false
/** Starts it, or finds the one that runs. `now`: the password for the other servers. */
export function startServer(now: string) {
  if (started) {
    if (now !== key) {
      key = now
      hello()
    }
    return
  }
  key = now
  started = true
  shared = new BroadcastChannel(CHANNEL)
  shared.onmessage = ({ data }: MessageEvent<ToServer | Serving>) => {
    if (!('serving' in data) || worker) return
    ready = false
    hello()
  }
  const mine = new BroadcastChannel(channelOf(id))
  mine.onmessage = ({ data }: MessageEvent<FromServer>) => worker ?? take(data)
  // as long as this tab is open; the server waits for it to be free
  void navigator.locks.request(lockOf(id), () => {
    hello()
    void takeTurns()
    return new Promise(() => {})
  })
  document.addEventListener('visibilitychange', () => {
    if (visible()) return void check()
    if (worker && /iphone|ipad/i.test(navigator.userAgent)) worker.postMessage({ hidden: true } satisfies ToWorker)
  })
  heard = Date.now()
  setInterval(() => {
    if (ready || worker || !visible()) return
    hello()
    if (Date.now() - heard < SILENT) return
    heard = Date.now()
    // the tab that has it does not answer: a browser puts tabs to sleep that were not used for long
    void navigator.locks.request(LOCK, { steal: true }, serve).catch(() => release?.()).then(hello)
  }, 1000)
}

/** After a while in the background: whether the server is still there. */
async function check() {
  if (!ready) return hello()
  const answer = ask('/device/wake', { method: 'POST' }).then((r) => r.ok)
  if (await Promise.race([answer, new Promise<boolean>((r) => setTimeout(() => r(false), 8000))])) return
  // the page was asleep itself, as it seems
  if (!visible()) return
  ready = false
  if (worker) release?.()
  else heard = 0
}

type Init = { method?: string; headers?: Record<string, string>; body?: Blob | ArrayBuffer | Uint8Array<ArrayBuffer> | string }
/** Asks the server of this browser; the path begins after the name of the address book. Waits as long as there is none. */
export async function ask(path: string, { method, headers, body }: Init = {}): Promise<Response> {
  const n = ++count
  const a = await new Promise<Answer>((done) => {
    const ask: Ask = { ask: n, path, method, headers, body: body instanceof Uint8Array ? body.slice().buffer : body }
    waiting.set(n, { ask, done })
    if (ready) post({ from: id, ...ask })
  })
  return new Response([204, 205, 304].includes(a.status) ? null : a.body, { status: a.status, headers: a.headers })
}
/** The same, but throws a `SendError` when it did not work. */
export async function request(path: string, init?: Init): Promise<Response> {
  const res = await ask(path, init), kind = res.headers.get('x-kind')
  if (kind) throw failed(kind as 'offline')
  if (!res.ok) throw refused(res.status)
  return res
}
export const say = (sync: Uint8Array) => ready && post({ from: id, sync })
export const jsonBody = (data: unknown): Init => ({ method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' } })
