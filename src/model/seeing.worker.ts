import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import type { Line } from './ocr'
import type { Look } from './photoLookRun'

/*
 * Reads pictures beside the page (seeing.ts asks for it). The models are loaded when they are
 * needed for the first time.
 */

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
ort.env.logLevel = 'error'

export type SeeingJob = { n: number; picture: Blob | ImageBitmap; /** what is written in it, or what is in it */ want: 'text' | 'things'; /** text: how sure a line has to be (0 to 1) */ sure?: number }
export type SeeingAnswer = { n: number; lines?: Line[]; look?: Look; error?: string }

self.onmessage = async ({ data: { n, picture, want, sure } }: MessageEvent<SeeingJob>) => {
  let answer: SeeingAnswer
  try {
    const bitmap = picture instanceof Blob ? await createImageBitmap(picture) : picture
    try {
      answer = want === 'text' ? { n, lines: await (await import('./ocrRead')).readLines(bitmap, sure) } : { n, look: await (await import('./photoLookRun')).lookAt(bitmap) }
    } finally {
      bitmap.close()
    }
  } catch (err) {
    answer = { n, error: String(err) }
  }
  self.postMessage(answer)
}
