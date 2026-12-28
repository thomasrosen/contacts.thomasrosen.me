import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type RequestListener, type ServerResponse } from 'node:http'
import { createServer as createSecure } from 'node:https'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeStream } from 'node:stream/web'
import { WebSocketServer } from 'ws'
import type { Client } from '../server/book'
import { serve } from '../server/http'
import type { Archive } from './archive'
import { isPassword, type Config } from './config'

/*
 * The door of an archive: the app in a browser may ask it like the cloud, with the password of this
 * server. Only this computer reaches it, unless `network` is on. It answers what the app needs;
 * contacts for the iPhone, AI programs and API keys are left to the cloud.
 */

const BOOK = /^\/parties\/[^/]+\/[^/]+/
/** so many wrong passwords in a minute, then everybody has to wait */
const WRONG = 10

export function openDoor(config: Config, archive: Archive) {
  /** the right one, once it was said: the slow comparison is for guessing */
  let right: string | undefined, wrong: number[] = []
  const allowed = (origin: string | undefined) => !origin || config.apps.includes(origin) || /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)
  /** 0: may come in */
  const refused = (url: URL, header: string | undefined) => {
    const key = url.searchParams.get('key') ?? header ?? ''
    if (right !== undefined && key === right) return 0
    wrong = wrong.filter((at) => Date.now() - at < 60_000)
    if (wrong.length >= WRONG) return 429
    if (isPassword(key, config.password)) return (right = key), 0
    if (key) wrong.push(Date.now())
    return 401
  }
  const urlOf = (req: IncomingMessage) => new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)

  const answer = async (req: IncomingMessage): Promise<Response> => {
    const url = urlOf(req), path = url.pathname
    if (path === '/') return new Response('Contacts', { headers: { 'content-type': 'text/plain; charset=utf-8' } })
    const no = refused(url, req.headers['x-access-key'] as string | undefined)
    if (no) return new Response(null, { status: no })
    // what lets devices in with other passwords, or gives them out, is only in the cloud
    if (!/^\/(api\/(check|geo|place-link|snapchat-photo|ai)|parties)(\/|$)/.test(path)) return new Response('Not found', { status: 404 })
    if (path === '/api/check') return new Response(JSON.stringify({ id: config.id, name: config.name, kind: 'archive' }), { headers: { 'content-type': 'application/json' } })
    url.searchParams.delete('key')
    const body = ['GET', 'HEAD'].includes(req.method!) ? undefined : (Readable.toWeb(req) as unknown as ReadableStream)
    const headers = new Headers(Object.entries(req.headers).flatMap(([k, v]) => (typeof v === 'string' ? [[k, v] as [string, string]] : [])))
    const request = new Request(url, { method: req.method, headers, body, ...(body ? { duplex: 'half' } : {}) } as RequestInit)
    return serve(request, {
      toBook: (r) => {
        const at = new URL(r.url)
        at.pathname = at.pathname.replace(BOOK, '') || '/'
        const inner = new Request(at, { method: r.method, headers: r.headers, body: r.body, ...(r.body ? { duplex: 'half' } : {}) } as RequestInit)
        return archive.peers.request(inner)
      },
      later: (work) => void work.catch((err) => console.error('later', err)),
      ai: { files: { get: async () => null } as never },
    })
  }
  const onRequest: RequestListener = (req: IncomingMessage, res: ServerResponse) => {
    const { origin } = req.headers
    res.setHeader('vary', 'origin')
    if (!allowed(origin)) return void res.writeHead(403).end()
    if (origin) {
      res.setHeader('access-control-allow-origin', origin)
      res.setHeader('access-control-expose-headers', '*')
    }
    if (req.method === 'OPTIONS') {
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

  const server = config.https ? createSecure({ cert: readFileSync(config.https.cert), key: readFileSync(config.https.key) }, onRequest) : createServer(onRequest)
  const lines = new WebSocketServer({ noServer: true, maxPayload: 200_000_000 })
  server.on('upgrade', (req, socket, head) => {
    const url = urlOf(req)
    const no = !allowed(req.headers.origin) ? 403 : !BOOK.test(url.pathname) ? 404 : refused(url, req.headers['x-access-key'] as string | undefined)
    if (no) return void socket.end(`HTTP/1.1 ${no} No\r\nconnection: close\r\n\r\n`)
    lines.handleUpgrade(req, socket, head, (ws) => {
      const { book, clients, peers } = archive
      const client: Client = { state: null, setState: (s) => void (client.state = s), send: (data) => ws.readyState === ws.OPEN && ws.send(data) }
      clients.add(client)
      ws.on('message', (data, binary) => {
        const m = binary ? new Uint8Array(data as Buffer) : String(data)
        book.message(client, m)
        // a change, not only what it has
        if (typeof m !== 'string' && m[0] === 0 && m[1] > 0) peers.moved()
      })
      ws.on('error', () => ws.terminate())
      ws.on('close', () => clients.delete(client) && book.disconnected(client))
      book.connected(client)
    })
  })
  return {
    listen: () =>
      new Promise<void>((done, no) => {
        server.once('error', no)
        server.listen(config.port, config.network ? undefined : 'localhost', done)
      }),
    close() {
      lines.clients.forEach((ws) => ws.terminate())
      server.closeAllConnections()
      server.close()
    },
  }
}
