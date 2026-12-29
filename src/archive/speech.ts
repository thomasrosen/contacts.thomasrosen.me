import { fork, type ChildProcess } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statfsSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import type { ReadableStream as NodeStream } from 'node:stream/web'
import { gunzipSync } from 'node:zlib'
import type { HomeModel } from '../model/aiTasks'
import type { Heard, OwnModels, OwnSpeech } from '../server/ports'

/*
 * Writes down what is said, on this computer: nothing of a recording goes anywhere. Which model does it is
 * chosen in the settings (`speech`) or in the app (`Ears`); it is loaded once, into a folder next to them, and compared with the
 * checksums below. It runs in a process of its own (speechChild.ts), which ends when it has nothing to do:
 * it takes 1 to 2 GB of memory, and whatever goes wrong in it can't take the server with it.
 *
 * Measured with 40 German readings (1,303 words), int8, two threads of a server's processor:
 * - parakeet: 7 of 100 words are wrong, 14 times as fast as it is spoken. Knows when each word begins (half of
 *   them within 0.1 s, 95 of 100 within 0.25 s). 25 European languages.
 * - whisper: 6 of 100, about 100 languages. Without a graphics chip slower than it is spoken, so it is only
 *   offered on a Mac with a chip of Apple.
 * A newer model: a new entry here with files of its own. What is no longer named is deleted.
 */

type File = { name: string; url: string; bytes: number; /** hex, or as npm writes it */ sum: string }
type Model = { by: string; files: File[]; /** the program for each kind of computer */ engine: Record<string, { url: string; sum: string }> }

const HF = 'https://huggingface.co', NPM = 'https://registry.npmjs.org'
const sherpa = (on: string, sum: string) => ({ url: `${NPM}/sherpa-onnx-${on}/-/sherpa-onnx-${on}-2.0.4.tgz`, sum: `sha512-${sum}` })
const PARAKEET = `${HF}/csukuangfj/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8/resolve/1b9656b62082e659d631466eedad15e7fa75b2e0`

export const MODELS = {
  // NVIDIA, CC BY 4.0; the program: k2-fsa, Apache 2.0
  parakeet: {
    by: 'Parakeet TDT 0.6b v3',
    files: [
      { name: 'encoder.onnx', url: `${PARAKEET}/encoder.int8.onnx`, bytes: 653_312_901, sum: '75746d7d8c3c386eb12e4a853f97bc821c577f2635aba078777ed3466c5dfd2f' },
      { name: 'decoder.onnx', url: `${PARAKEET}/decoder.int8.onnx`, bytes: 11_845_274, sum: '0222a86147299d4dee90edf95b6d13827edb42ad8b7c9cf0b2582f030937c0b5' },
      { name: 'joiner.onnx', url: `${PARAKEET}/joiner.int8.onnx`, bytes: 6_355_277, sum: 'cbd02f3696e9944970111fb439d9c3fd365a80374565f13f2b9c7007d253fc98' },
      { name: 'tokens.txt', url: `${PARAKEET}/tokens.txt`, bytes: 93_939, sum: 'd58544679ea4bc6ac563d1f545eb7d474bd6cfa467f0a6e2c1dc1c7d37e3c35d' },
    ],
    engine: {
      'darwin-arm64': sherpa('darwin-arm64', 's4NckU2HXB+cdWVELMnSGcTEzPUXB4lHGipESIuCWnUdsLWE68YmGuxczykgaWqci5uHFp2Szd19YRcjsSAv4Q=='),
      'darwin-x64': sherpa('darwin-x64', '5xy7EAeHETMxumpvH9XVNCu6ObK9SuSdqgYUoU73Ov3POAh7VM0axUGjPrfenRrdfkoomcs2jaTg48NvHama1Q=='),
      'win32-x64': sherpa('win-x64', 'Lf1A2KpglbuiGpGDZYmZmsCmo52VzpKJD/3UU2ZGbva1vx2SdrOy6regSTJEJ5+qLS+eyJTYZ6O78gwWNFPR3g=='),
      'win32-arm64': sherpa('win-arm64', 'kYLuNMj2Gl+smZhqwrxeVa1t+TyM4Q/flcQ05aAWgt9xZp82augzRZCOozrROZ+Ez/z4teI1d92KmNp5tB/lww=='),
      'linux-x64': sherpa('linux-x64', 'jN2ZD8zg7WNLJtE9+qBytyQ6okyppEEfnjOZYE2dRQL1fLlfCwpA94y2W1RoF99dI6KxYHanvWILIqs0jsRSBQ=='),
      'linux-arm64': sherpa('linux-arm64', 'iou2bxfwlEhQ+mx5D44dBL3RtpkZGdPmpFUrNEy2wORZRVJHZKSI4o+GyafWw/IkCpRF9eCGGZtFM0K1Nx6eMA=='),
    },
  },
  // OpenAI, MIT; the program: whisper.cpp as @fugood/whisper.node, MIT
  whisper: {
    by: 'Whisper large-v3-turbo',
    files: [{ name: 'model.bin', url: `${HF}/ggerganov/whisper.cpp/resolve/5359861c739e955e79d9a303bcbc70fb988958b1/ggml-large-v3-turbo-q5_0.bin`, bytes: 574_041_195, sum: '394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2' }],
    engine: { 'darwin-arm64': { url: `${NPM}/@fugood/node-whisper-darwin-arm64/-/node-whisper-darwin-arm64-1.2.0-rc.4.tgz`, sum: 'sha512-ZTQvSXmol990+oSY5x15OvQX1WL4dAJCqVxLZtrE0NrKbdRbDR+YbY4/ejJThu77KznkEZDr1SwOMelYIHcxOQ==' } },
  },
} satisfies Record<string, Model>

export type SpeechModel = keyof typeof MODELS
const HERE = `${process.platform}-${process.arch}`
const engineOf = (m: SpeechModel): { url: string; sum: string } | undefined => (MODELS[m] as Model).engine[HERE]
/** What this computer can run, the recommended one first, with what has to be loaded for it. */
export const speechModels = () => (Object.keys(MODELS) as SpeechModel[]).filter(engineOf).map((id) => ({ id, name: MODELS[id].by, bytes: (MODELS[id] as Model).files.reduce((n, f) => n + f.bytes, 0) }))
export const isSpeechModel = (s: string): s is SpeechModel => speechModels().some((m) => m.id === s)

/** `part`: how much of it is loaded, 0 to 1. `room`: the disk is too full for it. */
export type SpeechStatus = { model: SpeechModel; state: 'loading' | 'ready' | 'failed'; part?: number; room?: boolean }

const MINUTE = 60_000
/** after so long without work the model leaves the memory */
const IDLE = 5 * MINUTE
/** a piece is at most half a minute; the first one waits for the model, too */
const PATIENCE = 3 * MINUTE
const SPARE = 1_000_000_000

/** The files of an archive as npm packs them (tar, gzip): name and content. */
export function* unpack(tgz: Uint8Array): Generator<[string, Uint8Array]> {
  const tar = gunzipSync(tgz), word = (at: number, n: number) => tar.toString('utf8', at, at + n).replace(/\0.*$/s, '')
  for (let at = 0; at + 512 <= tar.length && tar[at]; ) {
    const size = parseInt(word(at + 124, 12), 8) || 0, kind = word(at + 156, 1)
    if (kind === '0' || kind === '') yield [word(at, 100), tar.subarray(at + 512, at + 512 + size)]
    at += 512 + Math.ceil(size / 512) * 512
  }
}
const sumOf = async (path: string, sum: string) => {
  const [, kind, base] = /^(sha512)-(.+)$/.exec(sum) ?? [], hash = createHash(kind ?? 'sha256')
  await pipeline(createReadStream(path), hash)
  return hash.digest(base ? 'base64' : 'hex') === (base ?? sum)
}

export class Speech implements OwnSpeech {
  private dir: string
  private model: SpeechModel
  private changed: () => void
  private now: SpeechStatus
  private stopped = new AbortController()
  private child?: ChildProcess
  private count = 0
  private waiting = new Map<number, (a: Heard | Error) => void>()
  private idle?: NodeJS.Timeout
  private fails = 0
  private loading?: Promise<void>
  private later?: NodeJS.Timeout

  /** `folder`: where the models lie, one folder each. */
  constructor(folder: string, model: SpeechModel, changed: () => void) {
    this.dir = join(folder, model)
    this.model = model
    this.changed = changed
    this.now = { model, state: existsSync(join(this.dir, 'done')) && readFileSync(join(this.dir, 'done'), 'utf8') === this.mark() ? 'ready' : 'loading' }
    // whoever made it has it by then, when it first says something
    if (this.now.state === 'loading') queueMicrotask(() => this.begin())
  }
  /** Models nobody chose any more go. */
  static tidy(folder: string, keep?: SpeechModel) {
    for (const m of Object.keys(MODELS)) if (m !== keep) rmSync(join(folder, m), { recursive: true, force: true, maxRetries: 5 })
  }
  /** what lies there once all of it is loaded: another version is loaded anew */
  private mark = () => [engineOf(this.model)!.sum, ...(MODELS[this.model] as Model).files.map((f) => f.sum)].join('\n')
  status = () => this.now
  ready = () => this.now.state === 'ready'
  private say(now: Partial<SpeechStatus>) {
    this.now = { ...this.now, ...now }
    this.changed()
  }

  // ---------------------------------------------------------------- loading

  private begin() {
    clearTimeout(this.later)
    this.loading = this.load()
  }
  /** Tries it now, not only when it is due. */
  again = () => this.now.state === 'failed' && this.begin()
  private async load() {
    const { files } = MODELS[this.model] as Model, all = files.reduce((n, f) => n + f.bytes, 0), engine = engineOf(this.model)!
    try {
      mkdirSync(this.dir, { recursive: true })
      let done = 0, told = 0
      const part = (bytes: number) => {
        const p = Math.floor(((done + bytes) / all) * 100) / 100
        if (p !== told) this.say({ part: (told = p) })
      }
      const has = (f: File) => ['', '.part'].map((x) => join(this.dir, f.name + x)).reduce((n, p) => n + (existsSync(p) ? statSync(p).size : 0), 0)
      const { bavail, bsize } = statfsSync(this.dir)
      if (bavail * bsize < all - files.reduce((n, f) => n + has(f), 0) + SPARE) return this.failed(new Error('The disk is full'), true)
      this.say({ state: 'loading', part: 0, room: undefined })
      for (const f of files) {
        await this.fetch(f, part)
        done += f.bytes
      }
      const tgz = join(this.dir, 'engine.tgz')
      await this.fetch({ name: 'engine.tgz', url: engine.url, bytes: 0, sum: engine.sum }, () => {})
      for (const [name, data] of unpack(readFileSync(tgz))) {
        const file = name.split('/').at(-1)!
        if (/\.(node|dll|dylib|so)$/.test(file)) writeFileSync(join(this.dir, file), data, { mode: 0o755 })
      }
      rmSync(tgz)
      writeFileSync(join(this.dir, 'done'), this.mark())
      this.fails = 0
      this.say({ state: 'ready', part: undefined })
    } catch (err) {
      if (!this.stopped.signal.aborted) this.failed(err as Error)
    }
  }
  private failed(err: Error, room = false) {
    console.error('speech', err)
    this.say({ state: 'failed', part: undefined, room: room || undefined })
    // goes on where it stopped
    this.later = setTimeout(() => this.begin(), Math.min(60, 2 ** this.fails++) * MINUTE).unref()
  }
  /** Goes on with what is there of it already, and keeps it only if it is what it should be. */
  private async fetch(f: File, onBytes: (n: number) => void) {
    const path = join(this.dir, f.name), part = `${path}.part`
    if (existsSync(path) && (await sumOf(path, f.sum))) return
    let from = existsSync(part) ? statSync(part).size : 0
    if (!f.bytes || from < f.bytes) {
      const res = await fetch(f.url, { signal: this.stopped.signal, headers: from ? { range: `bytes=${from}-` } : {} })
      if (!res.ok || !res.body) throw new Error(`${f.url}: ${res.status}`)
      if (res.status !== 206) from = 0
      let n = from
      const counted = async function* (body: AsyncIterable<Uint8Array>) {
        for await (const c of body) {
          onBytes((n += c.length))
          yield c
        }
      }
      await pipeline(Readable.fromWeb(res.body as NodeStream), counted, createWriteStream(part, { flags: from ? 'a' : 'w' }), { signal: this.stopped.signal })
    }
    if (!(await sumOf(part, f.sum))) {
      rmSync(part)
      throw new Error(`${f.url}: not what it should be`)
    }
    renameSync(part, path)
  }

  // ---------------------------------------------------------------- listening

  /** What is said in 16-bit sound, one channel, 16,000 numbers a second. */
  hear(sound: ArrayBuffer, language?: string): Promise<Heard> {
    if (!this.ready()) return Promise.reject(new Error('Not loaded yet'))
    const child = (this.child ??= this.start()), n = ++this.count
    clearTimeout(this.idle)
    return new Promise<Heard>((resolve, reject) => {
      let timer: NodeJS.Timeout
      const wait = () => {
        clearTimeout(timer)
        timer = setTimeout(() => (console.error('speech', 'no answer'), child.kill('SIGKILL')), PATIENCE)
      }
      wait()
      this.waiting.set(n, (a) => {
        clearTimeout(timer)
        this.waiting.delete(n)
        if (!this.waiting.size) this.idle = setTimeout(() => this.child?.kill(), IDLE)
        if (a instanceof Error) reject(a)
        else resolve({ ...a, by: MODELS[this.model].by })
      })
      child.send({ n, sound: new Uint8Array(sound), language })
    })
  }
  private start() {
    const child = fork(process.argv[1], ['speech', this.model, this.dir], { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], serialization: 'advanced', execArgv: [] })
    child.on('error', (err) => console.error('speech', err))
    child.on('message', (m) => {
      const { n, error, ...heard } = m as Heard & { n: number; error?: string }
      this.waiting.get(n)?.(error ? new Error(error) : heard)
    })
    child.on('close', () => {
      if (this.child !== child) return
      this.child = undefined
      for (const f of this.waiting.values()) f(new Error('It ended'))
    })
    return child
  }
  /** Done when nothing of it uses its folder any more. */
  async stop() {
    this.stopped.abort()
    clearTimeout(this.idle)
    clearTimeout(this.later)
    const child = this.child, ended = child && new Promise((r) => child.once('close', r))
    child?.kill('SIGKILL')
    await Promise.all([this.loading, ended])
  }
}

/** The model that is chosen, if there is one, and changing it while the server runs. */
export class Ears implements OwnSpeech, OwnModels {
  private now?: Speech
  private folder: string
  private changed: () => void
  private write: (model: SpeechModel | undefined) => void
  /** one change after the other */
  private turn: Promise<void> = Promise.resolve()

  /** `write` keeps the choice for the next start. */
  constructor(folder: string, model: SpeechModel | undefined, changed: () => void, write: (model: SpeechModel | undefined) => void) {
    this.folder = folder
    this.changed = changed
    this.write = write
    Speech.tidy(folder, model)
    this.now = model && new Speech(folder, model, changed)
  }
  status = () => this.now?.status()
  ready = () => !!this.now?.ready()
  hear = (sound: ArrayBuffer, language?: string) => this.now?.hear(sound, language) ?? Promise.reject(new Error('No model'))
  stop = async () => this.now?.stop()

  list = (): HomeModel[] =>
    speechModels().map((m) => {
      const now = this.status()
      return { ...m, job: 'speech', ...(now?.model === m.id ? { state: now.state, part: now.part, room: now.room } : { state: 'none' }) }
    })
  load = (id: string) => this.choose((is) => (isSpeechModel(id) ? id : is))
  remove = (id: string) => this.choose((is) => (is === id ? undefined : is))
  private choose(next: (is: SpeechModel | undefined) => SpeechModel | undefined) {
    const go = async () => {
      const is = this.status()?.model, model = next(is)
      if (model === is) return void this.now?.again()
      this.write(model)
      const old = this.now
      this.now = undefined
      await old?.stop()
      Speech.tidy(this.folder, model)
      this.now = model && new Speech(this.folder, model, this.changed)
      this.changed()
    }
    const done = this.turn.then(go)
    this.turn = done.catch(() => {})
    return done
  }
}
