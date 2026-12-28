import WebSocket from 'ws'
import { request as send, type SendError } from '../model/transfer'
import type { Line, Transport } from '../server/peers'

/** How the cloud is reached from Node. `base`: up to the name of the address book. */
export function reach(base: string, key: string): Transport {
  const headers = (init?: RequestInit) => ({ ...(init?.headers as Record<string, string>), 'x-access-key': key })
  const request = (path: string, init?: RequestInit) => send(base + path, { ...init, headers: headers(init) })
  return {
    request,
    put: async (path, body, type) => (await request(path, { method: 'PUT', body, headers: { 'content-type': type || 'application/octet-stream' } })).text(),
    open(on): Line {
      const ws = new WebSocket(base.replace(/^http/, 'ws'), { headers: headers(), handshakeTimeout: 15_000 })
      ws.binaryType = 'arraybuffer'
      let over = false
      const close = () => {
        if (over) return
        over = true
        on.close()
      }
      ws.on('open', () => over || on.open())
      ws.on('message', (data, binary) => over || on.message(binary ? new Uint8Array(data as ArrayBuffer) : Buffer.from(data as ArrayBuffer).toString('utf8')))
      ws.on('close', close)
      ws.on('error', close)
      return {
        send: (data) => ws.readyState === WebSocket.OPEN && ws.send(data),
        close: () => {
          over = true
          ws.terminate()
        },
      }
    },
    async welcome() {
      try {
        await send(new URL('/api/check', base).href, { headers: headers() })
        return true
      } catch (err) {
        return (err as SendError).status === 401 ? false : undefined
      }
    },
  }
}
