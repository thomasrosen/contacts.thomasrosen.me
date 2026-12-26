/*
 * Sending something to the server without ever waiting forever: a phone that was put away can leave
 * a request open that never ends, and everything behind it would wait too.
 */

/** nothing went through for so long: given up, to be tried again */
const STALLED = 60_000
/** everything is sent, but the server still works on it (it makes the previews of a picture) */
const ANSWER = 120_000

type Kind = 'offline' | 'timeout' | 'unreadable'
/** `status`: what the server answered; `kind`: it never did, or there is nothing to send. */
export type SendError = Error & { status?: number; kind?: Kind }
export const refused = (status: number): SendError => Object.assign(new Error(String(status)), { status })
export const failed = (kind: Kind): SendError => Object.assign(new Error(kind), { kind })

/** It may work later: no connection, the server is down or busy, signed out. Else it would never work as it is. */
export const isTemporary = ({ status }: SendError) => !status || status >= 500 || [401, 408, 409, 425, 429].includes(status)

/** Why it did not work, for people. */
export function reasonOf(err: unknown): string {
  const { status, kind } = err as SendError
  if (kind === 'timeout') return 'Zeitüberschreitung, der Server antwortet nicht'
  if (kind === 'unreadable') return 'Dieses Gerät kann die Datei nicht mehr lesen'
  if (status === undefined) return kind === 'offline' ? 'Keine Verbindung zum Server' : 'Unerwarteter Fehler'
  if (status === 401) return 'Der Server nimmt das Passwort nicht an'
  if (status === 404) return 'Der Server kennt die Datei nicht'
  if (status === 413) return 'Zu groß für den Server'
  if (status === 429) return 'Zu viele Anfragen, es geht gleich weiter'
  return status >= 500 ? `Fehler auf dem Server (${status})` : `Vom Server abgelehnt (${status})`
}

const running = new Set<{ last: number; stop: () => void }>()
/** Gives up what has been waiting without a sign for a while, so that it is tried again now. */
export function stopStalled(ms = 15_000) {
  for (const r of running) if (Date.now() - r.last > ms) r.stop()
}

/** Calls `stop` when nothing happened for too long; `alive` says that something did. */
function watch(stop: () => void) {
  let timer: ReturnType<typeof setTimeout>
  const mine = { last: 0, stop }
  const alive = (ms = STALLED) => {
    clearTimeout(timer)
    mine.last = Date.now()
    timer = setTimeout(stop, ms)
  }
  alive()
  running.add(mine)
  return {
    alive,
    end: () => {
      clearTimeout(timer)
      running.delete(mine)
    },
  }
}

/** `fetch` that ends: throws a `SendError` when it did not work. With a `method` the whole answer has to come in time, else only its beginning (a big file takes long). */
export async function request(url: string, init?: RequestInit): Promise<Response> {
  const control = new AbortController(), w = watch(() => control.abort())
  w.alive(ANSWER)
  try {
    const res = await fetch(url, { ...init, signal: control.signal })
    if (!res.ok) throw refused(res.status)
    return init?.method && res.status !== 204 ? new Response(await res.arrayBuffer(), res) : res
  } catch (err) {
    if ((err as SendError).status) throw err
    throw failed(control.signal.aborted ? 'timeout' : 'offline')
  } finally {
    w.end()
  }
}

/** Sends a body and tells how far it is (fetch can't). */
export const putBody = (url: string, body: Blob, type: string, onProgress: (sent: number) => void = () => {}) =>
  new Promise<string>((resolve, reject) => {
    const x = new XMLHttpRequest()
    const w = watch(() => {
      over(() => reject(failed('timeout')))
      x.abort()
    })
    let ended = false
    const over = (f: () => void) => {
      if (ended) return
      ended = true
      w.end()
      f()
    }
    x.open('PUT', url)
    x.setRequestHeader('content-type', type || 'application/octet-stream')
    x.upload.onprogress = (e) => {
      if (ended) return
      w.alive(e.loaded >= body.size ? ANSWER : STALLED)
      onProgress(e.loaded)
    }
    x.upload.onload = () => ended || w.alive(ANSWER)
    x.onload = () => over(() => (x.status >= 200 && x.status < 300 ? resolve(x.responseText) : reject(refused(x.status))))
    x.onerror = x.onabort = () => over(() => reject(failed('offline')))
    x.send(body)
  })

/** The result, or `otherwise` when it takes too long. */
export const atMost = <T, O>(ms: number, work: Promise<T>, otherwise: O): Promise<T | O> => {
  let timer: ReturnType<typeof setTimeout>
  return Promise.race([work, new Promise<O>((resolve) => (timer = setTimeout(() => resolve(otherwise), ms)))]).finally(() => clearTimeout(timer))
}

/** False: the file is listed, but its content is gone (Safari can lose it). */
export const isReadable = (file: Blob) =>
  atMost(10_000, Promise.all([file.slice(0, 1024).arrayBuffer(), file.slice(-1024).arrayBuffer()]).then(() => true, () => false), false)
