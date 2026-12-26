/*
 * The files of the models on this device (aiLocal.ts), each fixed to one version and its checksum,
 * and what runs it (from the npm package onnxruntime-web, same version as in package.json: for
 * WebGPU it is bigger than a file of the app may be).
 *
 * FILES: EmbeddingGemma 2, the smallest version that runs with WebGPU, finds similar texts.
 * FACT_FILES: GLiNER 2.5 (multilingual, Apache 2.0), finds who and what a sentence names (factLocal.ts).
 */

export type LocalFile = { url: string; size: number; sha256: string }
const HUB = 'https://huggingface.co/onnx-community/embeddinggemma-2-ONNX/resolve/daa72c51243991dfcaf9f9137d2c573d8f7790c0'

const ORT = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist'

export const FILES = {
  runtime: { url: `${ORT}/ort-wasm-simd-threaded.asyncify.wasm`, size: 28_747_738, sha256: 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec' },
  tokenizer: { url: `${HUB}/tokenizer.json`, size: 32_170_510, sha256: '4d777ef5bdc1aa36227abdfb77c3e49e7b9c892d16e1b6bda41c393504828be4' },
  model: { url: `${HUB}/onnx/model_q4.onnx`, size: 490_742, sha256: 'f9eeba97acddf139b8ee2ddf04bc30dceafa88de93fadf74d7644e0d61a477a9' },
  weights: { url: `${HUB}/onnx/model_q4.onnx_data`, size: 174_028_800, sha256: 'c3975f2d1ab7a1878ae31a7d7a9b7804a827aff3800b60dfceafce21cac3df49' },
} satisfies Record<string, LocalFile>

const GLINER = 'https://huggingface.co/florian-h05/gliner2.5-multi-v1-onnx-int4/resolve/53a68d3d001e1de6a4812300d951fb32986a8d9d'
export const FACT_FILES = {
  // without the graphics card: the runtime of the other one lacks what this model needs on the processor
  runtime: { url: `${ORT}/ort-wasm-simd-threaded.wasm`, size: 14_848_852, sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d' },
  tokenizer: { url: `${GLINER}/tokenizer.json`, size: 16_035_853, sha256: 'c62446df87ae18ec98b133f8f84fc449a07cc89bbf8ef192a4cb5f9c53777a7a' },
  encoder: { url: `${GLINER}/onnx/encoder_int4.onnx`, size: 232_746_135, sha256: '1e7141e31207c1643c81f2949b9522e73ba682bfb8296762fcf7b838bfc6ab40' },
  boundary: { url: `${GLINER}/onnx/boundary.onnx`, size: 4_923_085, sha256: '131f64aa024ea46a991de880562ffc94c02f8fa7886b8afe03c55d927c9e33e2' },
  classifier: { url: `${GLINER}/onnx/classifier.onnx`, size: 4_731_354, sha256: '128e79e1bedef6f2d3886e04199e31e69650b54a5834dc97fb8a41001bbf91d7' },
} satisfies Record<string, LocalFile>

/** What is asked of a model beside the page, and what it answers. */
export type ToWorker = { download: true } | { id: number; texts: string[] }
export type FromWorker<T> = { part: number } | { done: true } | { id: number; answers: T[] } | { id?: number; error: string }
