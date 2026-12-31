import { stampText } from '../i18n/when'
import { tr } from '../i18n'
import { EMBED_SIZE, EMBED_SPACE, embedText, MAX_EMBED, MAX_FACTS, type EmbedItem, type FactReading, type FactToRead, type HomeModel, type ImageReading, type PlainAnswer, type SearchToRead, type Transcript, type TranscriptPart } from './aiTasks'
import { localEmbed, offerLocal } from './aiLocal'
import { pieces, RATE, wav } from './aiSound'
import { askAt, askMain } from './door'
import { mainServer, sources } from './servers'

/*
 * What the rest of the app asks an AI for. Which one answers is decided here and in src/server/ai.ts:
 * a model on a computer at home (Apple's on a Mac for simple English facts, see `factsAtHome`, or one that listens, see `listener`),
 * the model on this device (aiLocal.ts, factAi.ts), Workers AI or Claude. Nothing in the app may depend on
 * getting an answer: every function throws an AiError when there is none right now, and `catchUp`
 * does the work once there is.
 *
 *   factsAtHome what a simple English sentence says about whom, by the model of a Mac at home
 *   readFacts   the same for any sentence, in the cloud
 *   readSearch  a sentence typed into the search, in its formal language
 *   readImage   what is in a picture
 *   transcribe  what is said in a recording, by whom
 *   askChat     the next answer in a conversation that makes entries (chat.ts)
 *   embed       vectors; `similar` sorts by them
 */

export type { EmbedItem, FactReading, FactToRead, ImageReading, Stance, Transcript, TranscriptPart } from './aiTasks'

/** offline: no connection · unavailable: no provider for this · limit: used up until `retryAt` · failed: anything else */
export type AiReason = 'offline' | 'unavailable' | 'limit' | 'failed'
export class AiError extends Error {
  reason: AiReason
  /** when it is worth asking again (ms) */
  retryAt?: number
  constructor(reason: AiReason, retryAt?: number) {
    super(`AI: ${reason}`)
    this.name = 'AiError'
    this.reason = reason
    this.retryAt = retryAt
  }
}

/** Somebody signed in again: what was refused before is asked again. */
export const aiAgain = () => paused.clear()

type Job = 'facts' | 'search' | 'image' | 'audio' | 'embed'
/** jobs the server refused, and until when it is not asked again */
const paused = new Map<Job, { reason: AiReason; until: number }>()
const MINUTE = 60_000

async function ask(job: Job, body: BodyInit, { params, type = 'application/json', signal }: { params?: Record<string, string>; type?: string; signal?: AbortSignal } = {}): Promise<Response> {
  signal?.throwIfAborted()
  if (!navigator.onLine) throw new AiError('offline')
  const p = paused.get(job)
  if (p && Date.now() < p.until) throw new AiError(p.reason, p.until)
  let res: Response
  try {
    res = await askMain(`/api/ai/${job}?${new URLSearchParams(params)}`, { method: 'POST', body, headers: { 'content-type': type }, signal })
  } catch (err) {
    if (signal?.aborted) throw err
    throw new AiError('offline')
  }
  if (res.ok) return res
  const { reason = 'failed', retryAt } = (await res.json().catch(() => ({}))) as { reason?: AiReason; retryAt?: number }
  if (reason === 'failed') throw new AiError(res.status === 401 ? 'unavailable' : 'failed')
  const until = retryAt ?? Date.now() + (reason === 'limit' ? 5 : 30) * MINUTE
  paused.set(job, { reason, until })
  throw new AiError(reason, until)
}

// ---------------------------------------------------------------- a model at home

/** What a server has on its own computer: Apple's model (src/archive/apple.ts), one that listens (src/archive/speech.ts), and which can be loaded there (none at Cloudflare). */
type Home = { apple: AiStatus['apple']; speech: boolean; models: HomeModel[] }
const NOTHING: Home = { apple: 'none', speech: false, models: [] }
/** what each server has, and until when that is believed */
const homes = new Map<string, { has: Promise<Home>; until: number }>()
const PATIENCE = 4000
const believe = (url: string, has: Promise<Home>, minutes: number) => homes.set(url, { has, until: Date.now() + minutes * MINUTE })
function homeAt(url: string): Promise<Home> {
  const known = homes.get(url)
  if (known && known.until > Date.now()) return known.has
  const asked = askAt(url, '/api/ai/status').then(async (res): Promise<Home> => {
    if (!res.ok) return NOTHING
    const { apple = 'none', speech, runs, models = [] } = (await res.json()) as { apple?: Home['apple']; speech?: string; runs?: boolean; models?: HomeModel[] }
    return { apple, speech: speech === 'ready', models: runs ? models : [] }
  })
  const has = Promise.race([asked, new Promise<Home>((done) => setTimeout(done, PATIENCE, NOTHING))]).catch(() => NOTHING)
  believe(url, has, 10)
  // not all there: it may only be asleep, a model is being loaded, or somebody is about to turn it on
  void has.then((h) => (h.apple === 'ready' && h.speech) || believe(url, has, 1))
  return has
}
/** One of them did not answer: asked again in a minute. */
const gone = (url: string, what: Partial<Home>) => believe(url, homeAt(url).then((h) => ({ ...h, ...what })), 1)

/**
 * The server on which a model writes down what is said (src/archive/speech.ts): the main one or any other
 * somebody is signed in to. It goes before the cloud: nothing leaves the house, and it has no limit.
 */
export async function listener(): Promise<string | undefined> {
  if (!navigator.onLine && !mainServer().url) return undefined
  for (const { url } of [mainServer(), ...sources()]) if ((await homeAt(url)).speech) return url
  return undefined
}

/** A server whose computer can run models, and which there are. */
export type ModelHome = { url: string; name: string; models: HomeModel[] }
/** Those somebody is signed in to, asked now: what is being loaded changes all the time. */
export async function modelHomes(): Promise<ModelHome[]> {
  const all = await Promise.all(
    [mainServer(), ...sources()].map(async ({ url, name }) => {
      homes.delete(url)
      return { url, name, models: (await homeAt(url)).models }
    }),
  )
  return all.filter((h) => h.models.length)
}
/** Has a model loaded onto the computer of a server, or deleted there. */
export async function changeModel(url: string, change: { load: string } | { remove: string }) {
  const res = await askAt(url, '/api/ai/models', { method: 'POST', body: JSON.stringify(change), headers: { 'content-type': 'application/json' } })
  if (!res.ok) throw new AiError('failed')
}

/** A Mac with Apple's model somebody is signed in to: the main server or any other. undefined: there is none right now. */
async function ownServer(): Promise<string | undefined> {
  const all = [mainServer(), ...sources()].map(({ url }) => ({ url, has: homeAt(url) }))
  for (const { url, has } of all) if ((await has).apple === 'ready') return url
  return undefined
}

/** off: Apple Intelligence is turned off on that Mac */
export type AiStatus = Record<'cloudflare' | 'claude', 'ready' | 'limit' | 'none'> & { apple: 'ready' | 'off' | 'none' }
/** Which providers there are: those of the main server, and Apple's if any server at home has it. */
export async function aiStatus(signal?: AbortSignal): Promise<AiStatus> {
  const res = await askMain('/api/ai/status', { signal })
  if (!res.ok) throw new AiError('failed')
  // a server of an older version does not know all of them
  const main = (await res.json()) as Partial<AiStatus>
  const all = [main.apple ?? 'none', ...(await Promise.all(sources().map(async ({ url }) => (await homeAt(url)).apple)))]
  return { cloudflare: main.cloudflare ?? 'none', claude: main.claude ?? 'none', apple: all.find((a) => a === 'ready') ?? all.find((a) => a === 'off') ?? 'none' }
}

/** Asks one provider and no other, also when it refused before: for trying it out (AiPlayground.tsx). Throws an Error with what went wrong. */
export async function askPlain(provider: keyof AiStatus, system: string, prompt: string, signal?: AbortSignal): Promise<PlainAnswer> {
  // Apple's is where a Mac is: at a server at home, or at the main one if that is the Mac
  const at = (provider === 'apple' && (await ownServer().catch(() => undefined))) || mainServer().url
  const res = await askAt(at, '/api/ai/plain', { method: 'POST', body: JSON.stringify({ provider, system, prompt }), headers: { 'content-type': 'application/json' }, signal })
  if (res.ok) return res.json()
  const { reason, message, retryAt } = (await res.json().catch(() => ({}))) as { reason?: AiReason; message?: string; retryAt?: number }
  const why = reason === 'limit' ? tr('ai.used-up', { x: retryAt ? tr('ai.until', { x: stampText(retryAt) }) : '' }) : reason === 'unavailable' ? tr('common.not-set-up') : tr('ai.error-status', { status: res.status })
  throw new Error(message ? `${why}: ${message}` : why)
}

/** The next answer of a conversation with Claude (chat.ts), while it is written. `url`: the server that has the key. It costs money each time, so nobody else steps in, and it is always asked anew. */
export async function askChat(url: string, body: string, signal?: AbortSignal | null): Promise<Response> {
  if (!navigator.onLine) throw new AiError('offline')
  const res = await askAt(url, '/api/ai/chat', { method: 'POST', body, headers: { 'content-type': 'application/json' }, signal }).catch((err) => {
    throw signal?.aborted ? err : new AiError('offline')
  })
  if (res.ok) return res
  const { reason = 'failed', retryAt } = (await res.json().catch(() => ({}))) as { reason?: AiReason; retryAt?: number }
  throw new AiError(res.status === 401 ? 'unavailable' : reason, retryAt)
}

const batches = <T>(list: T[], size: number) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size))

// ---------------------------------------------------------------- sentences

const factsIn = async (res: Response) => ((await res.json()) as { facts: FactReading[] }).facts

/** a sentence takes it about a second; after so long the next one is quicker */
const PATIENCE_FACTS = 30_000
/**
 * Asks Apple's model on a Mac at home and nobody else: quick, free, and nothing leaves the house. It is only good
 * at simple English sentences (`isSimple`, `isEnglish`); German, longer ones and searches it got wrong too often.
 * One it made nothing of is missing. undefined: there is no such Mac, or it does not answer.
 */
export async function factsAtHome(items: FactToRead[], signal?: AbortSignal): Promise<FactReading[] | undefined> {
  const url = await ownServer().catch(() => undefined)
  signal?.throwIfAborted()
  if (url === undefined) return undefined
  const enough = AbortSignal.timeout(PATIENCE_FACTS)
  try {
    const res = await askAt(url, '/api/ai/facts?at=home', { method: 'POST', body: JSON.stringify({ items }), headers: { 'content-type': 'application/json' }, signal: signal ? AbortSignal.any([signal, enough]) : enough })
    if (res.ok) return await factsIn(res)
    // its model is gone (turned off in the settings of the Mac)
    if (res.status === 503) gone(url, { apple: 'none' })
  } catch {
    signal?.throwIfAborted()
  }
  return undefined
}

/** At most 20 at once. A sentence no usable answer came for is missing in the result. */
export async function readFacts(items: FactToRead[], signal?: AbortSignal): Promise<FactReading[]> {
  if (!items.length) return []
  if (items.length > MAX_FACTS) throw new Error(`At most ${MAX_FACTS} facts`)
  return factsIn(await ask('facts', JSON.stringify({ items }), { signal }))
}

// ---------------------------------------------------------------- searches

/** One line of the search language, unchecked. Only the sentence goes there, and what labels and connections are called. */
export async function readSearch(asked: SearchToRead, signal?: AbortSignal): Promise<string> {
  const res = await ask('search', JSON.stringify(asked), { signal })
  return ((await res.json()) as { formal: string }).formal
}

// ---------------------------------------------------------------- pictures

/** Big enough to read the text in it. */
async function shrink(picture: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(picture)
  const k = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height))
  const canvas = new OffscreenCanvas(Math.round(bitmap.width * k), Math.round(bitmap.height * k))
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return canvas.convertToBlob({ type: 'image/jpeg', quality: 0.85 })
}

/** A picture of the library (by its id) or any other the browser can show. */
export async function readImage(picture: { media: string } | Blob, signal?: AbortSignal): Promise<ImageReading> {
  const res = picture instanceof Blob ? await ask('image', await shrink(picture), { type: 'image/jpeg', signal }) : await ask('image', '', { params: { media: picture.media }, signal })
  return res.json()
}

// ---------------------------------------------------------------- sound

/** what the worker takes in one request */
const MAX_FILE = 95_000_000
const AT_ONCE = 3
/** pieces that are done, so that a second try goes on where the first one stopped */
const heard = new Map<Blob | string, Map<string, Transcript>>()
/** All of the sound of a recording or video. */
async function soundIn(source: Blob | string): Promise<Float32Array> {
  const [{ soundOf }, { Resample }] = await Promise.all([import('./soundStream'), import('./soundFilter')]), parts: Float32Array[] = []
  let by: { rate: number; resample: InstanceType<typeof Resample> } | undefined
  for await (const { sound, rate } of soundOf(source)) {
    if (by?.rate !== rate) by = { rate, resample: new Resample(rate) }
    parts.push(by.resample.push(sound))
  }
  const all = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    all.set(p, at)
    at += p.length
  }
  return all
}

export type Ear = (sound: Float32Array, language?: string, signal?: AbortSignal) => Promise<Transcript>
/** Listens to one piece after the other (RATE): a model at home as long as there is one, then the cloud, unless it may only be `home`. */
function ear(own: string | undefined, home?: boolean): Ear {
  return async (sound, language, signal) => {
    const piece = wav(sound), params: Record<string, string> = language ? { language } : {}
    if (own) {
      const at = own
      try {
        const res = await askAt(at, `/api/ai/audio?${new URLSearchParams(params)}`, { method: 'POST', body: piece, headers: { 'content-type': 'audio/wav' }, signal })
        if (res.ok) return (await res.json()) as Transcript
      } catch (err) {
        if (signal?.aborted) throw err
      }
      // turned off meanwhile, or not there any more
      gone(at, { speech: false })
      if (home) throw new AiError('unavailable')
      own = undefined
    }
    return (await ask('audio', piece, { params, type: 'audio/wav', signal })).json()
  }
}
/** For what is still being said (chatHear.ts): pieces of up to half a minute. */
export const openEar = async (): Promise<Ear> => ear(await listener())

/**
 * What is said in a recording or video (a file, or where it is on the server). A model on a computer of their
 * own does it if there is one; with `home` nothing else may. With `speakers` the parts say who speaks ("1", "2", …), if possible;
 * that uses ten times as much of the free amount (about 20 minutes a day instead of 200).
 */
export async function transcribe(audio: Blob | string, opts: { language?: string; signal?: AbortSignal; /** 0 to 1 */ onProgress?: (part: number) => void; speakers?: boolean; home?: boolean } = {}): Promise<Transcript> {
  const { signal, onProgress } = opts
  const language: Record<string, string> = opts.language ? { language: opts.language } : {}
  onProgress?.(0)
  const own = await listener()
  if (!own && opts.home) throw new AiError('unavailable')
  if (!own && opts.speakers && typeof audio !== 'string' && audio.size <= MAX_FILE) {
    try {
      const res = await ask('audio', audio, { params: { ...language, speakers: '1' }, type: audio.type || 'audio/mp4', signal })
      const all = (await res.json()) as Transcript
      if (all.parts.length) {
        onProgress?.(1)
        return all
      }
    } catch (err) {
      // the plain way may still work
      if (!(err instanceof AiError) || err.reason !== 'failed') throw err
    }
  }
  const sound = await soundIn(audio)
  const cut = pieces(sound)
  const done = heard.get(audio) ?? new Map<string, Transcript>()
  heard.set(audio, done)
  const key = ([from, to]: [number, number]) => `${opts.language ?? ''} ${from} ${to}`
  const todo = cut.filter((c) => !done.has(key(c)))
  const progress = () => onProgress?.(cut.length ? (cut.length - todo.length - busy) / cut.length : 1)
  let busy = 0
  const hear = ear(own, opts.home)
  const work = async () => {
    for (let c = todo.shift(); c; c = todo.shift()) {
      busy++
      try {
        done.set(key(c), await hear(sound.subarray(...c), opts.language, signal))
      } finally {
        busy--
      }
      progress()
    }
  }
  try {
    await Promise.all(Array.from({ length: AT_ONCE }, work))
  } catch (err) {
    todo.length = 0
    throw err
  }
  const all = cut.map((c) => ({ at: c[0] / RATE, ...done.get(key(c))! }))
  const parts: TranscriptPart[] = all.flatMap(({ at, parts }) => parts.map((p) => ({ ...p, start: p.start + at, end: p.end + at })))
  const words = all.flatMap(({ at, words = [] }) => words.map((w) => ({ ...w, start: w.start + at, end: w.end + at })))
  return { by: all[0]?.by ?? '', language: opts.language ?? all.find((a) => a.parts.length)?.language, parts, ...(words.length ? { words } : {}) }
}

// ---------------------------------------------------------------- vectors

const DB = 'ai-vectors'
const STORE = 'vectors'
/** 1 KB each */
const KEEP = 50_000
let dbp: Promise<IDBDatabase> | null = null
const db = () =>
  (dbp ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }).catch((err) => {
    dbp = null
    throw err
  }))
const vectorKey = (item: EmbedItem) => `${EMBED_SPACE} ${'media' in item ? `media ${item.media}` : embedText(item)}`

async function storedVectors(items: EmbedItem[]): Promise<(Float32Array | undefined)[]> {
  try {
    const store = (await db()).transaction(STORE).objectStore(STORE)
    return await Promise.all(
      items.map(
        (item) =>
          new Promise<Float32Array | undefined>((resolve, reject) => {
            const req = store.get(vectorKey(item))
            req.onsuccess = () => resolve(req.result as Float32Array | undefined)
            req.onerror = () => reject(req.error)
          }),
      ),
    )
  } catch {
    return items.map(() => undefined)
  }
}
/** What was looked for is not kept, only what can be found. */
async function storeVectors(items: EmbedItem[], vectors: Float32Array[]) {
  try {
    const store = (await db()).transaction(STORE, 'readwrite').objectStore(STORE)
    const count = store.count()
    count.onsuccess = () => {
      if (count.result > KEEP) store.clear()
      items.forEach((item, i) => 'query' in item || store.put(vectors[i], vectorKey(item)))
    }
  } catch {
    /* made again next time */
  }
}

async function remoteEmbed(items: EmbedItem[], signal?: AbortSignal): Promise<Float32Array[]> {
  const all = new Float32Array(await (await ask('embed', JSON.stringify({ items }), { signal })).arrayBuffer())
  return items.map((_, i) => all.slice(i * EMBED_SIZE, (i + 1) * EMBED_SIZE))
}

/**
 * Vectors of texts and photos, in one space: how close two are says how similar they are. Kept on
 * this device, so asking again costs nothing. Texts are done by the model on this device if there
 * is one. When `by` is a different one than before, old vectors no longer fit to new ones.
 */
export async function embed(items: EmbedItem[], signal?: AbortSignal): Promise<{ by: string; vectors: Float32Array[] }> {
  const vectors = await storedVectors(items)
  const missing = [...items.keys()].filter((i) => !vectors[i])
  const fill = async (places: number[], make: (items: EmbedItem[]) => Promise<Float32Array[] | null>) => {
    for (const batch of batches(places, MAX_EMBED)) {
      const list = batch.map((i) => items[i])
      const made = await make(list)
      if (!made) return
      batch.forEach((i, n) => (vectors[i] = made[n]))
      void storeVectors(list, made)
    }
  }
  if (missing.length) {
    offerLocal()
    await fill(missing.filter((i) => !('media' in items[i])), (list) => localEmbed(list as Exclude<EmbedItem, { media: string }>[], signal))
    await fill(missing.filter((i) => !vectors[i]), (list) => remoteEmbed(list, signal))
  }
  return { by: EMBED_SPACE, vectors: vectors as Float32Array[] }
}

/** Places in `vectors`, the closest first, with how close they are (up to 1). */
export function similar(query: Float32Array, vectors: Float32Array[], limit = vectors.length): { index: number; score: number }[] {
  return vectors
    .map((v, index) => ({ index, score: v.reduce((sum, x, i) => sum + x * query[i], 0) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

// ---------------------------------------------------------------- catching up

const WAITS = [1, 5, 30, 120].map((m) => m * MINUTE)

/**
 * Work that needs an AI but not right now: `run` does what is open and may throw. It starts now and
 * again when it is worth it: back online, when the free amount is there again, or a while after
 * something went wrong. After it went well it waits for `wake` (there is something new to do).
 */
export function catchUp(run: (signal: AbortSignal) => Promise<unknown>): { wake: () => void; stop: () => void } {
  const stopped = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false, again = false, failures = 0
  /** when to try again; undefined: nothing is open */
  let due: number | undefined
  const plan = () => {
    clearTimeout(timer)
    if (due !== undefined && due !== Infinity) timer = setTimeout(() => void go(), Math.max(0, Math.min(due - Date.now(), 2 ** 31 - 1)))
  }
  const go = async () => {
    if (stopped.signal.aborted) return
    if (running) return void (again = true)
    clearTimeout(timer)
    running = true
    due = undefined
    try {
      await run(stopped.signal)
      failures = 0
    } catch (err) {
      const ai = err instanceof AiError ? err : undefined
      if (!ai && !stopped.signal.aborted) console.error('catchUp', err)
      // offline waits for the event below (unless the device has a connection and only the server is away)
      due = ai?.reason === 'offline' && !navigator.onLine ? Infinity : (ai?.retryAt ?? Date.now() + WAITS[Math.min(failures++, WAITS.length - 1)])
    }
    running = false
    if (stopped.signal.aborted) return
    if (again && due === undefined) due = 0
    again = false
    plan()
  }
  const online = () => due !== undefined && (due === Infinity || due <= Date.now()) && void go()
  // timers stand still while the app is in the background
  const visible = () => document.visibilityState === 'visible' && due !== undefined && due <= Date.now() && void go()
  addEventListener('online', online)
  document.addEventListener('visibilitychange', visible)
  void go()
  return {
    wake: () => {
      // still waiting for the AI: what is new is done along with the rest
      if (due === undefined || due <= Date.now() || running) void go()
    },
    stop: () => {
      stopped.abort()
      clearTimeout(timer)
      removeEventListener('online', online)
      document.removeEventListener('visibilitychange', visible)
    },
  }
}
