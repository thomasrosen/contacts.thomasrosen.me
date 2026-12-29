import type { Accounts, Invited } from '@/model/account'
import type { Likes, Piles, Stacks } from '@/model/mediaFar'
import type { Allowed } from '@/server/allowed'
import 'fake-indexeddb/auto'
import type { DeviceStorage, FromServer, ToWorker, Way } from '@/browser/messages'
import { FILES } from './files'
import picture from './example.webp'
import type { Archived, ServerInfo } from '@/server/homes'
import type { SessionInfo } from '@/server/sessions'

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

put(navigator, 'locks', { request: async (_name: string, a: unknown, b?: () => unknown) => ((b ?? a) as () => unknown)(), query: async () => ({ held: [], pending: [] }) })

/** The server of this browser: says that everything is there and sent, and answers like the one below. */
class Played extends Silent {
  onmessage: ((e: { data: FromServer }) => void) | null = null
  private say = (data: FromServer) => setTimeout(() => this.onmessage?.({ data }))
  postMessage(m?: ToWorker) {
    if (!m) return
    if ('hello' in m) {
      this.say({ state: { temporary: false, own: 'h4Tq9wL', main: 'k7Rm2xP', peers: [{ id: 'cloud', name: 'Cloud', url: '', kind: 'relay', connected: true, synced: true, loaded: true, part: 1, lastSyncAt: Date.now(), rejected: false, files: [], changes: [] }] } })
      this.say({ ready: true })
      // the address book is empty (y-protocols: sync, step 2)
    } else if ('sync' in m) m.sync[0] === 0 && m.sync[1] === 0 && this.say({ sync: new Uint8Array([0, 1, 2, 0, 0]) })
    else if ('ask' in m)
      void answer(new URL(m.path, location.href), m.method ?? 'GET').then(async (r) => this.say({ answer: m.ask, status: r.status, headers: Object.fromEntries(r.headers), body: await r.arrayBuffer() }))
  }
}

// what looks for faces, maps and words would load models and work for minutes
const RealWorker = Worker
put(
  window,
  'Worker',
  class {
    constructor(url: string | URL, options?: WorkerOptions) {
      if (/server\.worker/.test(String(url))) return new Played() as unknown as Worker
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
  if (path === '/device/way') return Response.json({ url: '', token: '', until: Date.now() + 3_600_000 } satisfies Way)
  if (path === '/device/sources') return Response.json({})
  if (path === '/api/sessions') return Response.json([
    { id: 'a', name: 'Safari, iPhone', kind: 'device', at: Date.now() - 9e8, used: Date.now(), own: true },
    { id: 'b', name: 'Archiv', kind: 'archive', at: Date.now() - 9e8, used: Date.now() - 600_000 },
    { id: 'c', name: 'Chrome, Mac', kind: 'device', at: Date.now() - 9e8, used: Date.now() - 86_400_000 },
  ] satisfies SessionInfo[])
  if (path === '/api/accounts') return Response.json({
    own: 'mira',
    admin: true,
    first: false,
    accounts: [
      { person: 'mira', name: 'Mira Sommer', mail: 'mira.sommer@example.org', admin: true, ready: true },
      { person: 'jonas', name: 'Jonas', invited: Date.now() + 6 * 86_400_000 },
    ],
  } satisfies Accounts)
  if (path === '/api/invite') return Response.json({ name: 'Jonas Winter', mail: 'jonas@example.org' } satisfies Invited)
  if (path.startsWith('/api/')) return new Response(null, { status: 404 })
  if (path === '/device/missing') return Response.json([])
  if (path === '/device/probe') return Response.json(true)
  if (path === '/device/storage') return Response.json({ document: 310_000, files: 48_000_000, removable: 31_000_000, entries: 42_000, texts: 61_000, geo: 12_000 } satisfies DeviceStorage)
  if (path === '/media/find/dates') return Response.json([])
  if (path === '/media/many') return Response.json({ entries: 0, until: 0, ids: 0 })
  if (path === '/media/find/stacks') return Response.json({ of: 'a', left: 0, stacks: [['photo-3', 'photo-1', 'photo-4']] } satisfies Stacks)
  if (path === '/media/find/piles') return Response.json({ of: 'a', items: ['photo-2', 'photo-3', 'photo-1', 'photo-4', { id: 'trip:photo-10', from: Date.now() - 40 * 86_400_000, to: Date.now() - 34 * 86_400_000, cover: ['photo-6', 'photo-8', 'photo-5'], items: ['photo-5', 'photo-6', { id: 'day:photo-10', from: Date.now() - 40 * 86_400_000, to: Date.now() - 40 * 86_400_000, cover: ['photo-8', 'photo-9', 'photo-10'], items: ['photo-7', 'photo-8', 'photo-9', 'photo-10'] }] }] } satisfies Piles)
  if (path === '/media/find/similar') return Response.json({ stack: [], similar: [2, 5, 6, 7, 8, 9, 10].map((n) => `photo-${n}`) } satisfies Likes)
  if (path === '/media/previews') return new Response(null, { status: 404 })
  if (method !== 'GET') return Response.json({})
  if (['/media', '/media/texts', '/geo', '/usage'].includes(path)) return Response.json({ entries: [], texts: [], rows: [], until: 0, more: false })
  if (path === '/backups') return Response.json([0, 1, 7].map((d) => ({ id: d + 1, createdAt: Date.now() - d * 86_400_000, size: 120_000 })))
  if (path === '/media/servers') return Response.json([{ id: 'p3Vn8sD', name: 'Archiv', kind: 'archive', at: ['https://localhost:4748', 'https://macbook.local:4748', 'https://192.168.1.20:4748'], seenAt: Date.now() - 7_200_000, used: { originals: 1_240_000_000_000, previews: 38_000_000_000, contacts: 310_000, data: 410_000_000, backups: 2_900_000_000, free: 19_800_000_000_000 } } satisfies ServerInfo])
  // not over the whole app of the screens
  if (path === '/media/allowed') return Response.json(new URLSearchParams(location.search).has('screen') ? [] : [{ id: 'k7Rm2xP', name: 'MacBook', kind: 'archive', at: Date.now() - 60_000 } satisfies Allowed])
  if (path === '/media/archived') return Response.json({ all: 16, bytes: 88_000_000, missing: 3, missingBytes: 9_000_000, away: 0 } satisfies Archived)
  if (path === '/storage') return Response.json({ used: { originals: 88_000_000, previews: 8_500_000, contacts: 310_000, data: 39_800_000, backups: 360_000 }, databaseBytes: 41_000_000, document: 310_000, photos: { n: 14, bytes: 520_000 }, media: { n: 16, pictures: 12, bytes: 96_000_000, limitBytes: 10_000_000_000 }, backups: { n: 3, bytes: 360_000 }, geo: { n: 8, bytes: 12_000 }, limitBytes: 1_000_000_000 })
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
