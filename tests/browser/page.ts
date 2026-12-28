import type { FromServer, ToServer } from '../../src/browser/server.worker'

/** What the test (tests/app/own-browser.spec.ts) calls in the page: the server of this browser. */
export async function startServer(name: string) {
  const worker = new Worker(new URL('../../src/browser/server.worker.ts', import.meta.url), { type: 'module' })
  const waiting = new Map<number, (r: { status: number; text: string }) => void>()
  let n = 0
  await new Promise<void>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<FromServer>) => {
      if ('ready' in data) resolve()
      else if ('failed' in data) reject(new Error(data.failed))
      else waiting.get(data.answer)?.({ status: data.status, text: new TextDecoder().decode(data.body) })
    }
    worker.postMessage({ start: name } satisfies ToServer)
  })
  return {
    ask: (path: string, method = 'GET', body?: string, headers?: Record<string, string>) =>
      new Promise<{ status: number; text: string }>((r) => {
        waiting.set(++n, r)
        worker.postMessage({ ask: n, path, method, body, headers } satisfies ToServer)
      }),
    connect() {
      const { port1, port2 } = new MessageChannel()
      worker.postMessage({ connect: port2 } satisfies ToServer, [port2])
      return port1
    },
  }
}
Object.assign(globalThis, { startServer })
