import { Tokenizer } from '@huggingface/tokenizers'
import * as ort from 'onnxruntime-web/wasm'
import type { FoundSpan, LocalReading } from './aiLocal'
import { FACT_FILES } from './aiLocalFiles'
import { file, serve } from './aiLocalServe'

/*
 * GLiNER 2.5 on this device, beside the page (factModel in aiLocal.ts asks): it does not write
 * anything, it only says which words of a sentence fit a label, and which label fits the sentence.
 */

const LABELS: [FoundSpan['kind'], string][] = [
  ['person', 'Person oder Personengruppe'],
  ['org', 'Organisation'],
  ['place', 'Ort'],
  ['thing', 'Gegenstand oder Thema'],
]
const STANCES: [stance: string, label: string][] = [
  ['like', 'likes'],
  ['dislike', 'dislikes'],
  ['avoid', 'allergy or cannot tolerate'],
  ['wish', 'wishes for'],
  ['can', 'is able to do'],
  ['has', 'owns'],
  ['', 'other'],
]
/** Below this it is no answer; people are only asked about, so a little less is enough. */
const sureEnough = (kind: FoundSpan['kind']) => (kind === 'person' ? 0.5 : 0.6)

type Sessions = Record<'encoder' | 'boundary' | 'classifier', ort.InferenceSession>
let model: Promise<Sessions & { tokenizer: Tokenizer }> | null = null
const load = () =>
  (model ??= (async () => {
    ort.env.wasm.numThreads = 1
    ort.env.wasm.wasmBinary = await file(FACT_FILES.runtime)
    ort.env.logLevel = 'error'
    const tokenizer = new Tokenizer(JSON.parse(new TextDecoder().decode(await file(FACT_FILES.tokenizer))), {})
    // on the processor: small enough for that, and it works on every device
    const open = async (key: keyof Sessions) => ort.InferenceSession.create(new Uint8Array(await file(FACT_FILES[key])), { executionProviders: ['wasm'], logSeverityLevel: 3 })
    // one after the other, so that never two are held twice
    const encoder = await open('encoder'), boundary = await open('boundary'), classifier = await open('classifier')
    return { tokenizer, encoder, boundary, classifier }
  })())

/** Task, labels and sentence as the model was trained with them; gives where the labels and the words are in its answer. */
async function encode(text: string, task: string, labels: string[], mark: string) {
  const { tokenizer, encoder } = await load()
  const ids: number[] = [], labelAt: number[] = [], wordAt: number[] = []
  const add = (s: string) => ids.push(...tokenizer.encode(s, { add_special_tokens: false }).ids)
  for (const s of ['(', '[P]', task, '(', ...labels.flatMap((l) => [mark, l]), ')', ')', '[SEP_TEXT]']) {
    if (s === mark) labelAt.push(ids.length)
    add(s)
  }
  const words = [...text.matchAll(/[\p{L}\p{N}_]+(?:[-_][\p{L}\p{N}_]+)*|\S/gu)].map((m) => ({ from: m.index, to: m.index + m[0].length }))
  for (const w of words) {
    wordAt.push(ids.length)
    add(text.slice(w.from, w.to).toLowerCase())
  }
  const shape = [1, ids.length]
  const out = await encoder.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), shape), attention_mask: new ort.Tensor('int64', new BigInt64Array(ids.length).fill(1n), shape) })
  const states = out[encoder.outputNames[0]], width = states.dims[2], data = states.data as Float32Array
  /** the answers at some places */
  const pick = (at: number[]) => {
    const v = new Float32Array(at.length * width)
    at.forEach((x, i) => v.set(data.subarray(x * width, (x + 1) * width), i * width))
    return v
  }
  return { words, width, labels: pick(labelAt), tokens: pick(wordAt) }
}

async function spansIn(text: string): Promise<FoundSpan[]> {
  const { boundary } = await load()
  const e = await encode(text, 'entities', LABELS.map((l) => l[1]), '[E]')
  if (!e.words.length) return []
  const yes = (n: number) => new ort.Tensor('bool', new Uint8Array(n).fill(1), [1, n])
  const out = await boundary.run({
    token_states: new ort.Tensor('float32', e.tokens, [1, e.words.length, e.width]),
    text_mask: yes(e.words.length),
    query_states: new ort.Tensor('float32', e.labels, [1, LABELS.length, e.width]),
    query_mask: yes(LABELS.length),
  })
  const logits = out.pair_logits.data as Float32Array, at = out.candidate_indices.data as BigInt64Array, valid = out.candidate_valid.data as Uint8Array
  const each = out.pair_logits.dims[2]
  const all: FoundSpan[] = []
  for (let i = 0; i < logits.length; i++) {
    const sure = 1 / (1 + Math.exp(-logits[i])), kind = LABELS[Math.floor(i / each)][0]
    if (!valid[i] || sure < sureEnough(kind)) continue
    const first = e.words[Number(at[2 * i])], last = e.words[Number(at[2 * i + 1]) - 1]
    if (first && last) all.push({ kind, from: first.from, to: last.to, sure })
  }
  // the surest first, and none over another of its kind
  const spans: FoundSpan[] = []
  for (const s of all.sort((a, b) => b.sure - a.sure)) if (!spans.some((x) => x.kind === s.kind && s.from < x.to && s.to > x.from)) spans.push(s)
  return spans
}

async function read(text: string): Promise<LocalReading> {
  const { classifier } = await load()
  const spans = await spansIn(text)
  const e = await encode(text, 'stance', STANCES.map((s) => s[1]), '[L]')
  const out = await classifier.run({ [classifier.inputNames[0]]: new ort.Tensor('float32', e.labels, [STANCES.length, e.width]) })
  const z = out[classifier.outputNames[0]].data as Float32Array, top = Math.max(...z)
  const sum = z.reduce((n, x) => n + Math.exp(x - top), 0)
  return { spans, stance: STANCES[z.indexOf(top)][0], sure: 1 / sum }
}

serve(FACT_FILES, read, () => (model = null))
