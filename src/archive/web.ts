import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http'
import { createServer as createSecure } from 'node:https'
import { createServer as createNet, type Server, type Socket } from 'node:net'
import { Readable, type Duplex } from 'node:stream'
import type { ReadableStream as NodeStream } from 'node:stream/web'
import { WebSocketServer } from 'ws'
import type { Client } from '../server/bookHost'
import { Door, IP, serve } from '../server/http'
import { shownBy } from '../server/sessions'
import { tr } from '../i18n'
import { appleModel } from './apple'
import type { Archive } from './archive'
import type { Secure } from './certificate'
import type { Config } from './config'
import type { OwnModels, OwnSpeech } from '../server/ports'
import { OTHER_VERSION, refusal } from '../version'

/*
 * The door of an archive: the app in a browser may ask it like the cloud, with a session of this
 * server (src/server/sessions.ts). Only this computer reaches it, unless `network` is on, and then only
 * over HTTPS. It answers what the app needs. Contacts and calendar for the iPhone and AI programs are
 * left to the cloud, unless there is none (`database: local`): then they are answered here, too.
 */

/** what signs in in its own ways: CardDAV, CalDAV, their profiles, AI programs */
const OUTSIDE = /^\/(dav|caldav|mcp|oauth|principals|calendar|\.well-known|api\/profil)(\/|$)/
const BOOK = /^\/parties\/[^/]+\/[^/]+/

const safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)
/** What a browser shows at its address: how to get in from there. */
const front = (own: string, app = '') =>
  `<!doctype html><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="light dark"><title>Contacts</title><style>body{font:16px/1.5 system-ui;max-width:26rem;margin:20vh auto;padding:0 1rem}code{user-select:all}</style><h1>Contacts</h1><p>${safe(tr('archive.front'))}</p><p><code>${safe(own)}</code></p><p><a href="${safe(app)}">${safe(tr('archive.front-open'))}</a></p>`

export function openDoor(config: Config, archive: Pick<Archive, 'book' | 'peers' | 'clients'>, secure?: Secure, speech?: OwnSpeech & OwnModels) {
  const allowed = (origin: string | undefined) => !origin || config.apps.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  const door = new Door(), outside = (path: string) => config.database === 'local' && OUTSIDE.test(path)
  /** the model of this computer, if it is a Mac that has one */
  const apple = appleModel()
  /** what it is asked for goes to the address book as if there were nothing in between */
  const toBook = (r: Request) => {
    const at = new URL(r.url)
    if (at.pathname.startsWith('/api/') || OUTSIDE.test(at.pathname)) return archive.book.request(r)
    at.pathname = at.pathname.replace(BOOK, '') || '/'
    return archive.peers.request(new Request(at, { method: r.method, headers: r.headers, body: r.body, ...(r.body ? { duplex: 'half' } : {}) } as RequestInit))
  }
  const headersOf = (req: IncomingMessage) => {
    const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])))
    // whoever tries passwords must not say himself where he is
    headers.set(IP, req.socket.remoteAddress ?? '')
    return headers
  }
  const urlOf = (req: IncomingMessage) => new URL(req.url ?? '/', `http${'encrypted' in req.socket ? 's' : ''}://${req.headers.host ?? 'localhost'}`)

  const answer = async (req: IncomingMessage): Promise<Response> => {
    const url = urlOf(req), path = url.pathname
    if (path === '/') return new Response(front(url.origin, config.apps[0]), { headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'" } })
    if (!outside(path) && !/^\/(api\/(check|who|sessions?|accounts|invite|geo|place-link|snapchat-photo|ai)|parties)(\/|$)/.test(path)) return new Response('Not found', { status: 404 })
    const body = ['GET', 'HEAD'].includes(req.method!) ? undefined : (Readable.toWeb(req) as unknown as ReadableStream)
    const request = new Request(url, { method: req.method, headers: headersOf(req), body, ...(body ? { duplex: 'half' } : {}) } as RequestInit)
    return serve(request, { door, toBook, later: (work) => void work.catch((err) => console.error('later', err)), ai: { claudeKey: async () => archive.book.claudeKey(), APPLE: apple, SPEECH: speech, MODELS: speech, files: { get: async () => null } as never } })
  }
  const onRequest: RequestListener = (req: IncomingMessage, res: ServerResponse) => {
    const { origin } = req.headers
    res.setHeader('vary', 'origin')
    const own = urlOf(req)
    // the page where an AI program asks for a key sends it to itself
    if (!allowed(origin) && !(own.pathname.startsWith('/oauth/') && outside(own.pathname) && origin === own.origin)) return void res.writeHead(403).end()
    if (origin) {
      res.setHeader('access-control-allow-origin', origin)
      res.setHeader('access-control-expose-headers', '*')
    }
    // without an origin it is no browser: a calendar asks what this server can do
    if (req.method === 'OPTIONS' && (origin || !outside(own.pathname))) {
      res.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH')
      res.setHeader('access-control-allow-headers', String(req.headers['access-control-request-headers'] ?? ''))
      // a page from the internet asks a computer at home (Chrome)
      res.setHeader('access-control-allow-private-network', 'true')
      res.setHeader('access-control-max-age', '600')
      return void res.writeHead(204).end()
    }
    void answer(req)
      .catch((err) => (console.error('request', req.method, urlOf(req).pathname, err), new Response(null, { status: 500 })))
      .then((r) => {
        r.headers.forEach((v, k) => res.setHeader(k, v))
        res.writeHead(r.status)
        if (!r.body) return void res.end()
        const out = Readable.fromWeb(r.body as unknown as NodeStream)
        out.on('error', () => res.destroy())
        res.on('close', () => out.destroy())
        out.pipe(res)
      })
  }

  // both on the same port: whoever says hello the way TLS does gets that, and from another computer nothing else
  const plain = createServer(onRequest), tls = secure && createSecure(secure, onRequest)
  const open = new Set<Socket>()
  const onSocket = (socket: Socket) => {
    open.add(socket)
    socket.on('close', () => open.delete(socket))
    socket.on('error', () => socket.destroy())
    const late = setTimeout(() => socket.destroy(), 10_000)
    socket.once('data', (first: Buffer) => {
      clearTimeout(late)
      const to = first[0] === 22 ? tls : /^(127\.|::1$|::ffff:127\.)/.test(socket.remoteAddress ?? '') ? plain : undefined
      if (!to) return socket.destroy()
      socket.pause()
      socket.unshift(first)
      to.emit('connection', socket)
      process.nextTick(() => socket.resume())
    })
  }
  const servers: Server[] = []
  const hear = (host: string | undefined) =>
    new Promise<void>((done, no) => {
      const server = createNet(onSocket)
      servers.push(server)
      server.once('error', no)
      server.listen(config.port, host, done)
    })
  const lines = new WebSocketServer({ noServer: true, maxPayload: 200_000_000 })
  const upgrade = async (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const url = urlOf(req), request = new Request(url, { headers: headersOf(req) })
    const no = !allowed(req.headers.origin) ? 403 : !BOOK.test(url.pathname) ? 404 : refusal(request) ? OTHER_VERSION : await door.refuses(request, toBook)
    if (no) return void socket.end(`HTTP/1.1 ${no} No\r\nconnection: close\r\n\r\n`)
    lines.handleUpgrade(req, socket, head, (ws) => {
      const { book, clients, peers } = archive
      const client: Client = { state: null, setState: (s) => void (client.state = s), send: (data) => ws.readyState === ws.OPEN && ws.send(data), close: () => ws.terminate() }
      clients.add(client)
      ws.on('message', (data, binary) => {
        const m = binary ? new Uint8Array(data as Buffer) : String(data)
        book.message(client, m)
        // a change, not only what it has
        if (typeof m !== 'string' && m[0] === 0 && m[1] > 0) peers.moved()
      })
      ws.on('error', () => ws.terminate())
      ws.on('close', () => clients.delete(client) && book.disconnected(client))
      book.connected(client, shownBy(request))
    })
  }
  for (const s of [plain, tls]) s?.on('upgrade', (req, socket, head) => void upgrade(req, socket, head).catch((err) => (console.error('upgrade', err), socket.destroy())))
  return {
    async listen() {
      const { network } = config
      if (network && !config.host) return hear(undefined)
      // this computer always gets in, by either of its own addresses
      await hear('127.0.0.1')
      for (const host of ['::1', ...(network ? [config.host] : [])]) await hear(host).catch((err) => console.error('listen', host, err))
    },
    close() {
      lines.clients.forEach((ws) => ws.terminate())
      for (const s of servers) s.close()
      for (const s of open) s.destroy()
    },
  }
}
