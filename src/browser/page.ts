import { failed, refused } from '../model/transfer'
import { ROOM } from '../model/room'
import { mainServer, onServers, sources } from '../model/servers'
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

let since = '', pending = false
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
/** Its program did not even load. What is stored here is not touched by that. */
export const NOT_LOADED = 'worker'
/** Why there is no server, '' if nothing is wrong. */
export const serverTrouble = () => trouble

const post = (m: ToServer) => (worker ? worker.postMessage(m satisfies ToWorker) : shared?.postMessage(m))
const hello = () => post({ from: id, hello: PROTOCOL, since, pending, others: sources().map(({ url, name, id }) => ({ url, name, id })) })

let heard = 0
function take(m: FromServer) {
  heard = Date.now()
  if ('ready' in m) {
    if (!m.ready) return
    ready = true
    trouble = ''
    emit('ready')
    for (const [n, sync] of unheard) post({ from: id, sync, n })
    for (const { ask } of waiting.values()) post({ from: id, ...ask })
    void sayWhatWasLeft().catch((err) => console.error('left', err))
  } else if ('sync' in m) emit('sync', m.sync)
  else if ('got' in m) unheard.delete(m.got)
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
      emit('failed', (trouble = e.message || NOT_LOADED))
      end()
    }
    worker = w
    ready = false
    w.postMessage({ start: { name: ROOM, main: mainServer() } } satisfies ToWorker)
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
/** Starts it, or finds the one that runs. `now`: when somebody signed in; `old`: with a password that is still kept here. */
export function startServer(now: string, old = false) {
  pending = old
  if (started) {
    if (now !== since) {
      since = now
      hello()
    }
    return
  }
  since = now
  started = true
  shared = new BroadcastChannel(CHANNEL)
  onServers(hello)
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

// ---------------------------------------------------------------- what is still on its way when the page closes

/*
 * The server ends with the page it runs in, and may not have heard the last thing that was said to
 * it. When a page closes, that is written down (there is no time for more than localStorage) and
 * said by the next one. Hearing something twice does no harm.
 */

const LEFT = 'unsaid '
type Left = { /** when the page closed; missing in what older versions wrote down */ at?: number; asks: { path: string; method?: string; headers?: Record<string, string>; text?: string; bytes?: string }[]; changes: string[] }
const base64 = (b: Uint8Array) => btoa(Array.from(b, (x) => String.fromCharCode(x)).join(''))
const bytesOf = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))

/** changes of the address book the server did not confirm yet */
const unheard = new Map<number, Uint8Array>()
const more = new Set<() => { path: string; init: Init }[]>()
/** `f` says what else has to be asked, which so far waits for its turn. */
export const beforeLeaving = (f: () => { path: string; init: Init }[]) => void more.add(f)

let gone = false
/** Everything here was deleted: nothing of it is written down any more. */
export function forgetAll() {
  gone = true
  for (const key of Object.keys(localStorage)) if (key.startsWith(LEFT)) localStorage.removeItem(key)
}

function leave() {
  if (gone) return
  const all = [...[...waiting.values()].map(({ ask: { path, ...init } }) => ({ path, init: init as Init })), ...[...more].flatMap((f) => f())]
  const asks = all.flatMap(({ path, init: { method = 'GET', headers, body } }): Left['asks'] => {
    // files are too big for it
    if (method === 'GET' || path.startsWith('/device/') || body === undefined || body instanceof Blob || (typeof body !== 'string' && body.byteLength > 1_000_000)) return []
    return [{ path, method, headers, ...(typeof body === 'string' ? { text: body } : { bytes: base64(new Uint8Array(body as ArrayBuffer)) }) }]
  })
  if (!asks.length && !unheard.size) return
  try {
    localStorage.setItem(LEFT + id, JSON.stringify({ at: Date.now(), asks, changes: [...unheard.values()].map(base64) } satisfies Left))
  } catch (err) {
    console.error('leave', err)
  }
}
globalThis.addEventListener?.('pagehide', leave)
// it was only put aside
globalThis.addEventListener?.('pageshow', () => localStorage.removeItem(LEFT + id))

let saying = false
async function sayWhatWasLeft() {
  // the server can say more than once that it is there
  if (saying) return
  saying = true
  try {
    // the oldest first: a page closed before it said what the one before it had left leaves two of them, and the keys have no order
    const all = Object.keys(localStorage).filter((key) => key.startsWith(LEFT)).map((key) => ({ key, left: JSON.parse(localStorage.getItem(key)!) as Left }))
    for (const { key, left } of all.sort((a, b) => (a.left.at ?? 0) - (b.left.at ?? 0))) await sayLeft(key, left)
  } finally {
    saying = false
  }
}
async function sayLeft(key: string, { asks, changes }: Left) {
  for (const c of changes) {
    const sync = bytesOf(c)
    // the server does not send it back to whom it comes from
    emit('sync', sync)
    change(sync)
  }
  for (const { path, method, headers, text, bytes } of asks) await ask(path, { method, headers, body: text ?? bytesOf(bytes!) })
  localStorage.removeItem(key)
}

/** Tells the server of a change of the address book (a sync message). */
export function change(sync: Uint8Array) {
  const n = ++count
  unheard.set(n, sync)
  if (ready) post({ from: id, sync, n })
}
export const jsonBody = (data: unknown): Init => ({ method: 'POST', body: JSON.stringify(data), headers: { 'content-type': 'application/json' } })
