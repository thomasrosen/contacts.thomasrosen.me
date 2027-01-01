import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'

/** What runs the two models of faces.worker.ts that are not MediaPipe's (facePrint.ts, headCheck.ts). */

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
ort.env.logLevel = 'error'

export { ort }

/** A model that starts with the first question; one that failed is tried again with the next. */
export function startOnce(url: string) {
  let session: Promise<ort.InferenceSession> | null = null
  return () =>
    (session ??= ort.InferenceSession.create(url, { executionProviders: ['wasm'], logSeverityLevel: 3 }).catch((err) => {
      session = null
      throw err
    }))
}
