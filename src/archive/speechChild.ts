import { availableParallelism, constants, setPriority } from 'node:os'
import { join } from 'node:path'
import type { Word } from '../model/aiTasks'
import type { SpeechModel } from './speech'

/*
 * The process in which a model listens (see speech.ts): `speech <model> <folder>`. It gets pieces of
 * sound and answers with every single word and when it is said, one piece after the other.
 */

type Asked = { n: number; sound: Uint8Array; language?: string }
type Hear = (sound: Int16Array, language?: string) => Promise<{ language?: string; words: Word[] }>

function program<T>(file: string): T {
  const m = { exports: {} as T }
  process.dlopen(m as unknown as NodeModule, file, constants.dlopen?.RTLD_NOW)
  return m.exports
}

/** Pieces of words, a new one begins with a space. A full stop does not make the word before it longer. */
export function wordsOf(tokens: { text: string; start: number; end: number }[]): Word[] {
  const out: Word[] = []
  for (const t of tokens) {
    const last = out.at(-1)
    if (!last || /^\s/.test(t.text)) out.push({ word: t.text.trim(), start: t.start, end: t.end })
    else {
      last.word += t.text
      if (/[\p{L}\p{N}]/u.test(t.text)) last.end = t.end
    }
  }
  return out.filter((w) => w.word)
}

const THREADS = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 2)))

type Sherpa = {
  createOfflineRecognizer(config: object): object
  createOfflineStream(r: object): object
  acceptWaveformOffline(s: object, sound: { samples: Float32Array; sampleRate: number }): void
  decodeOfflineStream(r: object, s: object): void
  getOfflineStreamResultAsJson(s: object): string
}
function parakeet(dir: string): Hear {
  const sherpa = program<Sherpa>(join(dir, 'sherpa-onnx.node'))
  const by = sherpa.createOfflineRecognizer({
    featConfig: { sampleRate: 16_000, featureDim: 80 },
    decodingMethod: 'greedy_search',
    modelConfig: { transducer: { encoder: join(dir, 'encoder.onnx'), decoder: join(dir, 'decoder.onnx'), joiner: join(dir, 'joiner.onnx') }, tokens: join(dir, 'tokens.txt'), modelType: 'nemo_transducer', numThreads: THREADS, provider: 'cpu', debug: 0 },
  })
  return async (sound) => {
    const stream = sherpa.createOfflineStream(by)
    sherpa.acceptWaveformOffline(stream, { samples: Float32Array.from(sound, (x) => x / 32768), sampleRate: 16_000 })
    sherpa.decodeOfflineStream(by, stream)
    const { tokens, timestamps, durations } = JSON.parse(sherpa.getOfflineStreamResultAsJson(stream)) as { tokens: string[]; timestamps: number[]; durations: number[] }
    return { words: wordsOf(tokens.map((text, i) => ({ text, start: timestamps[i], end: timestamps[i] + (durations[i] ?? 0) }))) }
  }
}

type WhisperToken = { text: string; tDtw: number }
type WhisperContext = { transcribeData(sound: ArrayBuffer, o: object): { promise: Promise<{ language?: string; segments: { t0: number; t1: number; tokens?: WhisperToken[] }[] }> } }
/** What it is said to have heard before: else it leaves out capitals and full stops when somebody reads something out. */
const PROMPT = 'Hello, how are you? Mir geht es gut, danke! Und dir?'
async function whisper(dir: string): Promise<Hear> {
  const { WhisperContext } = program<{ WhisperContext: new (o: object) => Promise<WhisperContext> }>(join(dir, 'index.node'))
  const by = await new WhisperContext({ filePath: join(dir, 'model.bin'), useGpu: true, dtwAheadsPreset: 'large-v3-turbo' })
  return async (sound, language = 'auto') => {
    const { language: is, segments } = await by.transcribeData(sound.slice().buffer, { language, maxThreads: THREADS, includeTokens: true, prompt: PROMPT, suppressNst: true }).promise
    // it says when a piece of a word was over; the next one begins there
    const tokens = segments.flatMap((s) => (s.tokens ?? []).map((t, i, all) => ({ text: t.text, start: Math.max(s.t0, i ? all[i - 1].tDtw : t.tDtw - 300) / 1000, end: t.tDtw / 1000 })))
    return { language: is, words: wordsOf(tokens) }
  }
}

/** one second */
const SHORTEST = 16_000

const MODELS: Record<SpeechModel, (dir: string) => Hear | Promise<Hear>> = { parakeet, whisper }

export function speechChild(model: SpeechModel, dir: string) {
  // whatever else the computer does comes first
  try {
    setPriority(10)
  } catch {
    /* not allowed here */
  }
  const by = Promise.resolve().then(() => MODELS[model](dir))
  let line: Promise<unknown> = by.catch(() => {})
  process.on('message', ({ n, sound, language }: Asked) => {
    line = line.then(async () => {
      try {
        // both end the whole process when there is next to nothing to hear
        const samples = new Int16Array(Math.max(SHORTEST, sound.length >> 1))
        samples.set(new Int16Array(sound.slice().buffer, 0, sound.length >> 1))
        process.send!({ n, ...(await (await by)(samples, language)) })
      } catch (err) {
        process.send!({ n, error: String((err as Error)?.message ?? err).slice(0, 300) })
      }
    })
  })
  process.on('disconnect', () => process.exit(0))
}
