import type { FromWorker, LocalFile, ToWorker } from './aiLocalFiles'

/*
 * What the workers of both models on this device have in common: their files are downloaded once
 * and stay in the browser's cache storage, then each text gets an answer.
 */

const post = (m: FromWorker<unknown>) => self.postMessage(m)
const store = () => caches.open('ai-local')
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** Downloads what is not there yet. A file that is not exactly the expected one is refused. */
async function download(files: LocalFile[]) {
  const cache = await store()
  const total = files.reduce((sum, f) => sum + f.size, 0)
  let before = 0, told = 0
  for (const f of files) {
    if (!(await cache.match(f.url))) {
      const res = await fetch(f.url, { credentials: 'omit', referrerPolicy: 'no-referrer' })
      if (!res.ok || !res.body) throw new Error(`Download: ${res.status}`)
      const data = new Uint8Array(f.size)
      let at = 0
      for (const reader = res.body.getReader(); ; ) {
        const { done, value } = await reader.read()
        if (done) break
        if (at + value.length > f.size) throw new Error('Download: wrong size')
        data.set(value, at)
        at += value.length
        if (performance.now() - told > 200) {
          told = performance.now()
          post({ part: (before + at) / total })
        }
      }
      if (hex(await crypto.subtle.digest('SHA-256', data)) !== f.sha256) throw new Error('Download: wrong content')
      await cache.put(f.url, new Response(data))
    }
    before += f.size
    post({ part: before / total })
  }
}

export async function file(f: LocalFile): Promise<ArrayBuffer> {
  const res = await (await store()).match(f.url)
  if (!res) throw new Error('missing')
  return res.arrayBuffer()
}

/** Answers aiLocal.ts. `drop`: something went wrong, the model is loaded anew next time. */
export function serve(files: Record<string, LocalFile>, answer: (text: string) => Promise<unknown>, drop: () => void) {
  self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
    try {
      if ('download' in data) {
        await download(Object.values(files))
        return post({ done: true })
      }
      const answers: unknown[] = []
      for (const text of data.texts) answers.push(await answer(text))
      post({ id: data.id, answers })
    } catch (err) {
      drop()
      post({ id: 'id' in data ? data.id : undefined, error: String((err as Error)?.message ?? err) })
    }
  }
}
