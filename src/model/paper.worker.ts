import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import bends from '@/assets/paper-bends.onnx?url'
import corners from '@/assets/paper-corners.onnx?url'
import { cleanPaper } from './paperClean'
import { drawPaper, paperPixels } from './paperDraw'
import { BENDS_IN, CORNERS_IN, findPaper, type FoundPaper, type Models, type Reading } from './paperFind'
import type { Corners, Paper } from './paperFit'
import type { Pixels } from './sheetAlign'
import { mapOnBoard } from './sheetCut'
import type { XY } from './sheetFit'

/* Finds the sheet of paper in a photo and draws it flat and clean, beside the page (paper.ts asks for it). */

ort.env.wasm.numThreads = 1
ort.env.wasm.wasmPaths = { wasm }
ort.env.logLevel = 'error'

export type PaperJob = {
  n: number
  /** missing: the one of the question before */
  picture?: ImageBitmap
} & (
  | { want: 'find'; /** what is written in it, in percent */ lines: Reading[]; /** its corners, said by hand */ near?: Corners; /** it may be a board, which is never bent */ board?: boolean }
  | { want: 'map'; /** how the board or sheet lies in it */ paper: Paper }
  | { want: 'draw'; paper: Paper; /** so many pixels at most */ most: number; /** a file instead of something to draw */ file?: boolean }
)
export type PaperAnswer = { n: number; found?: FoundPaper; /** the edge of the map, in percent */ area?: XY[]; file?: Blob; drawn?: ImageBitmap; error?: string }

const open = (url: string) =>
  // the weights are bytes in the file and numbers in memory: much faster than calculating with bytes
  ort.InferenceSession.create(url, { executionProviders: ['wasm'], logSeverityLevel: 3, extra: { session: { disable_quant_qdq: '1' } } })
const ask = (model: ort.InferenceSession, w: number, h: number) => async (input: Float32Array) =>
  (await model.run({ [model.inputNames[0]]: new ort.Tensor('float32', input, [1, 3, h, w]) }))[model.outputNames[0]].data as Float32Array

let loading: Promise<Models> | null = null
const models = () =>
  (loading ??= Promise.all([open(corners), open(bends)])
    .then(([c, b]) => ({ corners: ask(c, CORNERS_IN, CORNERS_IN), bends: ask(b, ...BENDS_IN) }))
    .catch((err) => {
      loading = null
      throw err
    }))

let held: Pixels | undefined
function read(picture: ImageBitmap): Pixels {
  const { width: w, height: h } = picture, canvas = new OffscreenCanvas(w, h), ctx = canvas.getContext('2d', { willReadFrequently: true })!
  // a drawing that can be seen through lies on white
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(picture, 0, 0)
  picture.close()
  const { data } = ctx.getImageData(0, 0, w, h)
  // Safari keeps the memory of a canvas until it is small
  canvas.width = canvas.height = 1
  return { w, h, data }
}

async function work(job: PaperJob): Promise<Omit<PaperAnswer, 'n'>> {
  if (job.picture) {
    held = undefined
    held = read(job.picture)
  }
  if (!held) throw new Error('no picture')
  const src = held, px = ([x, y]: [number, number]): [number, number] => [(x / 100) * src.w, (y / 100) * src.h]
  if (job.want === 'find') return { found: await findPaper(src, await models(), { lines: job.lines.map((l) => ({ ...l, at: px(l.at), to: px(l.to) })), near: job.near, board: job.board }) }
  if (job.want === 'map') return { area: mapOnBoard(src, job.paper) }
  const size = paperPixels(job.paper, src.w, src.h, job.most), flat = size && drawPaper(src, job.paper, size.w, size.h)
  if (!flat) return {}
  // a page that is no white paper (a cover, a photo) stays as it is, only flat
  const { w, h, data } = cleanPaper(flat) ?? flat, canvas = new OffscreenCanvas(w, h)
  canvas.getContext('2d')!.putImageData(new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0)
  if (!job.file) return { drawn: canvas.transferToImageBitmap() }
  // even areas get small in both; Safari can't write WebP and gives a PNG, which loses nothing
  return { file: await canvas.convertToBlob({ type: 'image/webp', quality: 0.9 }) }
}

self.onmessage = async ({ data: job }: MessageEvent<PaperJob>) => {
  const answer: PaperAnswer = await work(job).then((a) => ({ n: job.n, ...a }), (err) => ({ n: job.n, error: String(err) }))
  self.postMessage(answer, { transfer: answer.drawn ? [answer.drawn] : [] })
}
