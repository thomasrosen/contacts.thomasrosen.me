/*
 * The files of the model on this device (aiLocal.ts), each fixed to one version and its checksum:
 * EmbeddingGemma 2, the smallest version that runs with WebGPU, and what runs it. That one (from
 * the npm package onnxruntime-web, same version as in package.json) is bigger than a file of the
 * app may be.
 */

export type LocalFile = { url: string; size: number; sha256: string }
const HUB = 'https://huggingface.co/onnx-community/embeddinggemma-2-ONNX/resolve/daa72c51243991dfcaf9f9137d2c573d8f7790c0'

export const FILES = {
  runtime: { url: 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/ort-wasm-simd-threaded.asyncify.wasm', size: 28_747_738, sha256: 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec' },
  tokenizer: { url: `${HUB}/tokenizer.json`, size: 32_170_510, sha256: '4d777ef5bdc1aa36227abdfb77c3e49e7b9c892d16e1b6bda41c393504828be4' },
  model: { url: `${HUB}/onnx/model_q4.onnx`, size: 490_742, sha256: 'f9eeba97acddf139b8ee2ddf04bc30dceafa88de93fadf74d7644e0d61a477a9' },
  weights: { url: `${HUB}/onnx/model_q4.onnx_data`, size: 174_028_800, sha256: 'c3975f2d1ab7a1878ae31a7d7a9b7804a827aff3800b60dfceafce21cac3df49' },
} satisfies Record<string, LocalFile>

export type ToWorker = { download: true } | { id: number; texts: string[] }
export type FromWorker = { part: number } | { done: true } | { id: number; vectors: Float32Array[] } | { id?: number; error: string }
