import WebSocket from 'ws'
import type { Access } from '../model/session'
import { request as send } from '../model/transfer'
import type { Line, Transport } from '../server/peerTypes'
import { welcome, withToken } from './sessions'
import { compare, SAYS, versionAt } from '../version'

/** How the cloud is reached from Node. `base`: up to the name of the address book. */
export function reach(base: string, access: Access): Transport {
  const request = (path: string, init?: RequestInit) => withToken(access, (headers) => send(base + path, { ...init, headers: { ...(init?.headers as Record<string, string>), ...headers } }))
  return {
    request,
    put: async (path, body, type) => (await request(path, { method: 'PUT', body, headers: { 'content-type': type || 'application/octet-stream' } })).text(),
    open(on): Line {
      let ws: WebSocket | undefined, over = false
      const close = () => {
        if (over) return
        over = true
        on.close()
      }
      const start = async () => {
        // first: with another version there may be no token
        const version = await versionAt(new URL(base).origin)
        if (over) return
        if (version) on.version?.(version)
        if (version && compare(version) !== 'fits') return close()
        const token = await access.token()
        if (over) return
        ws = new WebSocket(base.replace(/^http/, 'ws'), { headers: { ...SAYS, ...(token ? { 'x-access-key': token } : {}) }, handshakeTimeout: 15_000 })
        ws.binaryType = 'arraybuffer'
        ws.on('open', () => over || on.open())
        ws.on('message', (data, binary) => over || on.message(binary ? new Uint8Array(data as ArrayBuffer) : Buffer.from(data as ArrayBuffer).toString('utf8')))
        ws.on('close', close)
        ws.on('error', close)
      }
      start().catch(close)
      return {
        send: (data) => ws?.readyState === WebSocket.OPEN && ws.send(data),
        close: () => {
          over = true
          ws?.terminate()
        },
      }
    },
    welcome: () => welcome(access, new URL(base).origin),
  }
}
