import 'fake-indexeddb/auto'
import { FILES } from './files'
import picture from './example.webp'

/*
 * This page needs no password and is under the same address as the app. So that it never touches the
 * address book that is on this device or on the server, everything the app keeps or asks is replaced
 * before any part of the app is loaded: what is kept lives in memory until the page is closed, and
 * the server is played here, with one picture for all photos.
 */

/** The language and dates of the app on this device hold here too; the made-up person who uses the example has no say. */
const OF_PERSON = 'languageOfPerson'
const LANGUAGE = ['language', 'dateStyle', OF_PERSON].flatMap((key): [string, string][] => {
  const value = localStorage.getItem(key)
  return value ? [[key, value]] : []
})

function memory(start: [string, string][] = []): Storage {
  const kept = new Map(start)
  return {
    get length() {
      return kept.size
    },
    key: (i) => [...kept.keys()][i] ?? null,
    getItem: (key) => kept.get(key) ?? null,
    setItem: (key, value) => {
      // refused as when the memory is full: else the page would load again and again to follow them
      if (key === OF_PERSON) throw new DOMException(key, 'QuotaExceededError')
      kept.set(key, String(value))
    },
    removeItem: (key) => void kept.delete(key),
    clear: () => kept.clear(),
  }
}

/** Cache Storage, in memory. */
function cacheMemory() {
  const all = new Map<string, Map<string, Response>>()
  const keyOf = (x: RequestInfo | URL) => new URL(typeof x === 'string' ? x : x instanceof URL ? x.href : x.url, location.href).href
  const open = async (name: string) => {
    let kept = all.get(name)
    if (!kept) all.set(name, (kept = new Map()))
    const now = kept
    return {
      match: async (x: RequestInfo | URL) => now.get(keyOf(x))?.clone(),
      matchAll: async () => [...now.values()].map((r) => r.clone()),
      put: async (x: RequestInfo | URL, r: Response) => void now.set(keyOf(x), r),
      delete: async (x: RequestInfo | URL) => now.delete(keyOf(x)),
      keys: async () => [...now.keys()].map((url) => new Request(url)),
    }
  }
  return {
    open,
    has: async (name: string) => all.has(name),
    delete: async (name: string) => all.delete(name),
    keys: async () => [...all.keys()],
    match: async (x: RequestInfo | URL) => [...all.values()].map((c) => c.get(keyOf(x))).find(Boolean)?.clone(),
  }
}

/** A connection that never does anything. */
class Silent extends EventTarget {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  readyState = 0
  binaryType = 'blob'
  send() {}
  close() {}
  postMessage() {}
  terminate() {}
}

const put = (on: object, name: string, value: unknown) => Object.defineProperty(on, name, { value, configurable: true, writable: true })
put(window, 'localStorage', memory(LANGUAGE))
put(window, 'sessionStorage', memory())
put(window, 'caches', cacheMemory())
put(window, 'WebSocket', Silent)
put(window, 'BroadcastChannel', Silent)
put(navigator, 'serviceWorker', Object.assign(new EventTarget(), { controller: null, ready: new Promise(() => {}), register: () => new Promise(() => {}), getRegistrations: async () => [], getRegistration: async () => undefined }))

// what looks for faces, maps and words would load models and work for minutes
const RealWorker = Worker
put(
  window,
  'Worker',
  class {
    constructor(url: string | URL, options?: WorkerOptions) {
      return (/faces|seeing|sheet|[aA]iLocal|factLocal/.test(String(url)) ? new Silent() : new RealWorker(url, options)) as Worker
    }
  },
)

// ---------------------------------------------------------------- the server

const realFetch = window.fetch.bind(window)
const isServer = (url: URL) => url.origin === location.origin && /^\/(parties|api|dav|caldav)\//.test(url.pathname)
let photo: Promise<Blob> | undefined

async function answer(url: URL, method: string): Promise<Response> {
  const path = url.pathname.replace(/^\/parties\/[^/]+\/[^/]+/, '')
  if (path === '/api/check') return new Response('ok')
  if (path.startsWith('/api/')) return new Response(null, { status: 404 })
  if (method !== 'GET') return Response.json({})
  if (path === '/media') return Response.json({ entries: [], until: 0, more: false })
  if (path === '/backups') return Response.json([0, 1, 7].map((d) => ({ id: d + 1, createdAt: Date.now() - d * 86_400_000, size: 120_000 })))
  if (path === '/storage') return Response.json({ databaseBytes: 41_000_000, document: 310_000, photos: { n: 14, bytes: 520_000 }, media: { n: 16, pictures: 12, bytes: 96_000_000, limitBytes: 10_000_000_000 }, backups: { n: 3, bytes: 360_000 }, geo: { n: 8, bytes: 12_000 }, limitBytes: 1_000_000_000 })
  const [, id, what] = /^\/media\/([^/]+)\/([^/]+)/.exec(path) ?? []
  const file = FILES[id]
  if (file && what === 'original') return new Response(file())
  if (path.startsWith('/photos/') || (id && !file && !url.pathname.endsWith('/stream'))) return new Response(await (photo ??= realFetch(picture).then((r) => r.blob())), { headers: { 'content-type': 'image/webp' } })
  return new Response(null, { status: 404 })
}
window.fetch = (input, init) => {
  const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url, location.href)
  return isServer(url) ? answer(url, init?.method ?? 'GET') : realFetch(input, init)
}
const openRequest = XMLHttpRequest.prototype.open
XMLHttpRequest.prototype.open = function (this: XMLHttpRequest, method: string, url: string | URL, ...rest: unknown[]) {
  if (isServer(new URL(url, location.href))) throw new Error('offline')
  return (openRequest as (...a: unknown[]) => void).call(this, method, url, ...rest)
} as typeof openRequest

// better nothing than the real thing
localStorage.setItem('sandbox', '1')
if (localStorage.getItem('sandbox') !== '1' || Object.getOwnPropertyDescriptor(window, 'localStorage')?.get || /native code/.test(indexedDB.open.toString())) {
  document.body.textContent = 'Dieser Browser kann die Beispiele nicht getrennt vom Adressbuch zeigen.'
  throw new Error('no sandbox')
}
localStorage.removeItem('sandbox')
