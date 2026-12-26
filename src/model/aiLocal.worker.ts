import { Tokenizer } from '@huggingface/tokenizers'
import * as ort from 'onnxruntime-web/webgpu'
import { unitVector } from './aiTasks'
import { FILES } from './aiLocalFiles'
import { file, serve } from './aiLocalServe'

/* EmbeddingGemma 2 on this device, beside the page (aiLocal.ts asks). */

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

serve(FILES, vector, () => (model = null))
