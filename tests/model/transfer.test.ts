import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { reasonOf } from '@/model/sendReason'
import { isTemporary, putBody, refused, stopStalled } from '@/model/transfer'

type Fake = { upload: { onprogress?: (e: { loaded: number }) => void }; onload?: () => void; status: number; responseText: string; aborted: boolean }
let sent: Fake[] = []
beforeEach(() => {
  sent = []
  vi.useFakeTimers()
  vi.stubGlobal('XMLHttpRequest', class {
    upload = {}
    status = 200
    responseText = 'ok'
    aborted = false
    constructor() { sent.push(this as unknown as Fake) }
    open() {}
    setRequestHeader() {}
    send() {}
    abort() { this.aborted = true }
  })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})
const start = () => {
  const result = putBody('/x', new Blob(['12345']), 'text/plain').then((x) => x, reasonOf)
  return { result, x: sent[sent.length - 1] }
}

test('Ein Upload, bei dem nichts mehr ankommt, wird abgebrochen statt ewig zu warten', async () => {
  const { result, x } = start()
  await vi.advanceTimersByTimeAsync(50_000)
  x.upload.onprogress!({ loaded: 2 })
  await vi.advanceTimersByTimeAsync(50_000)
  expect(x.aborted).toBe(false) // slow, but it goes on
  await vi.advanceTimersByTimeAsync(11_000)
  expect(x.aborted).toBe(true)
  expect(await result).toContain('Zeitüberschreitung')
})

test('„Nochmal versuchen“ beendet nur, was wirklich steht', async () => {
  const stuck = start(), busy = start()
  await vi.advanceTimersByTimeAsync(20_000)
  busy.x.upload.onprogress!({ loaded: 1 })
  stopStalled()
  expect([stuck.x.aborted, busy.x.aborted]).toEqual([true, false])
  busy.x.onload!()
  expect(await busy.result).toBe('ok')
  expect(await stuck.result).toContain('Zeitüberschreitung')
})

test('Was der Server ablehnt, ist etwas anderes als eine schlechte Verbindung', () => {
  expect([500, 503, 401, 429].every((n) => isTemporary(refused(n)))).toBe(true)
  expect([400, 404, 411, 413].some((n) => isTemporary(refused(n)))).toBe(false)
})
