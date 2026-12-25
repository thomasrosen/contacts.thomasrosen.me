import { Tokenizer } from '@huggingface/tokenizers'
import * as ort from 'onnxruntime-web/webgpu'
import { unitVector } from './aiTasks'
import { FILES, type FromWorker, type LocalFile, type ToWorker } from './aiLocalFiles'

/*
 * EmbeddingGemma 2 on this device, beside the page (aiLocal.ts asks). Its files are downloaded once
 * and stay in the browser's cache storage.
 */

const post = (m: FromWorker) => self.postMessage(m)
const store = () => caches.open('ai-local')
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('')

/** Downloads what is not there yet. A file that is not exactly the expected one is refused. */
async function download() {
  const cache = await store()
  const total = Object.values(FILES).reduce((sum, f) => sum + f.size, 0)
  let before = 0, told = 0
  for (const f of Object.values(FILES)) {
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

async function file(f: LocalFile): Promise<ArrayBuffer> {
  const res = await (await store()).match(f.url)
  if (!res) throw new Error('missing')
  return res.arrayBuffer()
}

let model: Promise<{ tokenizer: Tokenizer; session: ort.InferenceSession }> | null = null
const load = () =>
  (model ??= (async () => {
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmBinary = await file(FILES.runtime)
    ort.env.logLevel = 'error'
    const tokenizer = new Tokenizer(JSON.parse(new TextDecoder().decode(await file(FILES.tokenizer))), {})
    const session = await ort.InferenceSession.create(new Uint8Array(await file(FILES.model)), {
      executionProviders: ['webgpu'],
      externalData: [{ path: 'model_q4.onnx_data', data: new Uint8Array(await file(FILES.weights)) }],
      logSeverityLevel: 3,
    })
    return { tokenizer, session }
  })())

const none = () => new ort.Tensor('float32', new Float32Array(0), [0, 512])
async function vector(text: string): Promise<Float32Array> {
  const { tokenizer, session } = await load()
  const ids = tokenizer.encode(text).ids, shape = [1, ids.length]
  const out = await session.run(
    {
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), shape),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape),
      image_features: none(),
      video_features: none(),
      audio_features: none(),
    },
    ['sentence_embedding'],
  )
  return unitVector(out.sentence_embedding.data as Float32Array)
}

self.onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if ('download' in data) {
      await download()
      return post({ done: true })
    }
    const vectors: Float32Array[] = []
    for (const text of data.texts) vectors.push(await vector(text))
    post({ id: data.id, vectors })
  } catch (err) {
    model = null
    post({ id: 'id' in data ? data.id : undefined, error: String((err as Error)?.message ?? err) })
  }
}
