import type Anthropic from '@anthropic-ai/sdk'
import { checkFacts, checkImage, checkSearch, checkSimple, EMBED_SIZE, EMBED_SPACE, embedText, factsTask, imageTask, isSimple, MAX_ANSWER, MAX_EMBED, MAX_FACTS, MAX_PROMPT, MAX_SEARCH, READ_TIMEOUT, searchTask, simpleTask, unitVector, wordsToParts, type EmbedItem, type FactReading, type FactToRead, type PlainAnswer, type SearchToRead, type Task, type Transcript, type Word } from '../model/aiTasks'
import { isId } from '../model/ids'
import type { FileStore, OwnModel, OwnModels, OwnSpeech } from './ports'

/*
 * What the app asks an AI for (src/model/ai.ts), under /api/ai: reading sentences and pictures,
 * writing down what is said, vectors for finding similar things.
 *
 * Each job has a list of providers. They are asked in that order until one answers; one that is
 * not set up or has used up its amount is passed over:
 * - cloudflare: Workers AI (at Cloudflare the binding AI). 10,000 neurons a day are free, afterwards it refuses until
 *   midnight UTC. It keeps nothing of what it is sent.
 * - claude: only with the secret ANTHROPIC_API_KEY. Costs money, so it comes after the free one.
 * - apple: the model of the computer this server runs on, if it has one (a Mac, src/archive/apple.ts). Free, without
 *   a limit, and nothing leaves the computer. It only reads simple English sentences well, so it is in no list: the app asks
 *   for it with `at=home`, and nobody else answers then (src/model/ai.ts).
 * - own: another model on the computer this server runs on, if somebody installed one (src/archive/speech.ts). Only
 *   listens. Nothing leaves the computer, so it goes first.
 * How accurate Cloudflare and Claude are has not been compared yet; the better one goes first in ORDER.
 *
 * `chat` (src/model/chat.ts) is different: only the best Claude will do, and it costs money each time. With the
 * secret ANTHROPIC_API_KEY it is asked itself, else through Cloudflare, which bills it to the account (AI Gateway,
 * prepaid). The app runs the conversation and the tools; this only passes both on.
 */

/** What the models of Workers AI answer, as far as it is used here. */
type Answer = {
  choices: { message?: { content?: string | null }; finish_reason?: string }[]
  usage?: { prompt_tokens?: number; completion_tokens?: number }
  results?: { channels?: { alternatives?: { words?: Heard[] }[] }[] }
  segments?: { text?: string; start?: number; end?: number; words?: Heard[] }[]
  transcription_info?: { language?: string }
}
/** The binding of a Worker, or something that asks Cloudflare over the net. */
export type WorkersAi = { run(model: string, input: Record<string, unknown>, options?: { signal?: AbortSignal; gateway?: { id: string } }): Promise<unknown> }
export type AiEnv = { AI?: WorkersAi; ANTHROPIC_API_KEY?: string; APPLE?: OwnModel; SPEECH?: OwnSpeech; MODELS?: OwnModels; /** the library's, for its previews */ files: FileStore }

type Provider = 'cloudflare' | 'claude' | 'apple' | 'own'
const ORDER = {
  facts: ['cloudflare', 'claude'],
  image: ['cloudflare', 'claude'],
  search: ['cloudflare', 'claude'],
  // neither Claude nor Apple listens or makes vectors
  audio: ['own', 'cloudflare'],
  embed: ['cloudflare'],
} as const satisfies Record<string, Provider[]>

export const CLOUDFLARE_MODEL = '@cf/google/gemma-4-26b-a4b-it'
const WHISPER = '@cf/openai/whisper-large-v3-turbo'
/** tells speakers apart, but uses ten times as much of the free amount */
const NOVA = '@cf/deepgram/nova-3'
const EMBED = '@cf/google/embeddinggemma-2'
export const CLAUDE_MODEL = 'claude-haiku-5-5'
export const APPLE_MODEL = 'Apple Intelligence'
/** the best there is: what it makes goes into the address book. Cloudflare calls it `anthropic/claude-fable-5.2` */
export const CHAT_MODEL = 'claude-fable-5-2'
const CHAT_AT_CLOUDFLARE = 'anthropic/claude-fable-5.2'

/** one piece of sound for Whisper (the app cuts: 30 s are 1 MB) */
const MAX_PIECE = 4_000_000
const MAX_IMAGE = 5_000_000
const TIMEOUT = READ_TIMEOUT
/** pictures go along with every question of a conversation */
const MAX_CHAT = 25_000_000
/** with what it thinks */
const MAX_CHAT_ANSWER = 32_000
const IMAGE = /^image\/(jpeg|png|webp|gif)$/

type Reason = 'unavailable' | 'limit' | 'failed'
class Refused extends Error {
  reason: Reason
  retryAt?: number
  constructor(reason: Reason, message: string, retryAt?: number) {
    super(message)
    this.reason = reason
    this.retryAt = retryAt
  }
}
class BadRequest extends Error {}

type Picture = { mime: string; base64: string }
function base64(data: ArrayBuffer) {
  const bytes = new Uint8Array(data)
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}
const dataUri = (p: Picture) => `data:${p.mime};base64,${p.base64}`

// ---------------------------------------------------------------- Workers AI

/** used up until then (as far as this instance of the server knows) */
let cloudflareOutUntil = 0
const nextDay = (now: number) => (Math.floor(now / 86_400_000) + 1) * 86_400_000

async function cloudflare<T>(env: AiEnv, run: (ai: WorkersAi) => Promise<T>, again = true): Promise<T> {
  if (!env.AI) throw new Refused('unavailable', 'Workers AI is not set up')
  if (Date.now() < cloudflareOutUntil) throw new Refused('limit', 'Workers AI is used up for today', cloudflareOutUntil)
  try {
    return await run(env.AI)
  } catch (err) {
    // codes: https://developers.cloudflare.com/workers-ai/platform/errors/
    const message = String((err as Error)?.message ?? err)
    if (/\b3036\b|daily free allocation/i.test(message)) {
      cloudflareOutUntil = nextDay(Date.now())
      throw new Refused('limit', message, cloudflareOutUntil)
    }
    if (/\b3040\b|capacity temporarily/i.test(message)) {
      if (!again) throw new Refused('limit', message, Date.now() + 60_000)
      await new Promise((done) => setTimeout(done, 1500))
      return cloudflare(env, run, false)
    }
    throw new Refused(/\b5035\b/.test(message) ? 'unavailable' : 'failed', message)
  }
}

const parseJson = (content: unknown) => {
  if (content && typeof content === 'object') return content
  const s = String(content ?? '')
  try {
    return JSON.parse(s.slice(s.indexOf('{'), s.lastIndexOf('}') + 1)) as unknown
  } catch {
    throw new Refused('failed', 'The answer is not JSON')
  }
}

/** An answer as it came; `cut`: it was longer than MAX_ANSWER. */
type Said = Omit<PlainAnswer, 'by'>

const cloudflareSay = (env: AiEnv, task: Task, picture?: Picture): Promise<Said> =>
  cloudflare(env, async (ai) => {
    const res = (await ai.run(
      CLOUDFLARE_MODEL,
      {
        messages: [
          { role: 'system', content: task.system },
          { role: 'user', content: picture ? [{ type: 'image_url', image_url: { url: dataUri(picture) } }, { type: 'text', text: task.prompt }] : task.prompt },
        ],
        ...(task.schema && { response_format: { type: 'json_schema' as const, json_schema: { name: task.name, schema: task.schema, strict: true } } }),
        // thinking first would take several times as much of the free amount
        chat_template_kwargs: { enable_thinking: false },
        temperature: 0,
        max_completion_tokens: MAX_ANSWER,
      },
      { signal: AbortSignal.timeout(TIMEOUT) },
    )) as Answer
    const choice = res.choices[0]
    return { text: choice?.message?.content ?? '', cut: choice?.finish_reason === 'length', tokensIn: res.usage?.prompt_tokens, tokensOut: res.usage?.completion_tokens }
  })

// ---------------------------------------------------------------- Claude

async function claudeSay(env: AiEnv, task: Task, picture?: Picture): Promise<Said> {
  if (!env.ANTHROPIC_API_KEY) throw new Refused('unavailable', 'No ANTHROPIC_API_KEY')
  const { default: Claude } = await import('@anthropic-ai/sdk')
  const client = new Claude({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: TIMEOUT })
  const content: Anthropic.ContentBlockParam[] = [{ type: 'text', text: task.prompt }]
  if (picture) content.unshift({ type: 'image', source: { type: 'base64', media_type: picture.mime as Anthropic.Base64ImageSource['media_type'], data: picture.base64 } })
  try {
    const res = await client.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: MAX_ANSWER,
      system: task.system,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'low', ...(task.schema && { format: { type: 'json_schema' as const, schema: task.schema } }) },
    })
    const cut = res.stop_reason === 'max_tokens'
    if (!cut && res.stop_reason !== 'end_turn') throw new Refused('failed', `Claude stopped: ${res.stop_reason}`)
    return { text: res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''), cut, tokensIn: res.usage.input_tokens, tokensOut: res.usage.output_tokens }
  } catch (err) {
    if (err instanceof Claude.RateLimitError) throw new Refused('limit', err.message, Date.now() + (Number(err.headers?.get('retry-after')) || 60) * 1000)
    if (err instanceof Claude.AuthenticationError || err instanceof Claude.PermissionDeniedError) throw new Refused('unavailable', err.message)
    throw err
  }
}

/** What the app sends of a conversation; everything else about it is decided here. */
type Chat = Pick<Anthropic.MessageCreateParams, 'system' | 'messages' | 'tools'>
async function sentChat(request: Request): Promise<Chat> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_CHAT) throw new BadRequest('Too large')
  const text = await request.text()
  if (text.length > MAX_CHAT) throw new BadRequest('Too large')
  let given: Partial<Chat> | null = null
  try {
    given = JSON.parse(text) as Partial<Chat> | null
  } catch {
    /* said below */
  }
  if (!Array.isArray(given?.messages) || !given.messages.length || !Array.isArray(given.tools) || !Array.isArray(given.system)) throw new BadRequest('Bad conversation')
  return { system: given.system, messages: given.messages, tools: given.tools }
}
/** The next answer of a conversation as it is written: the events of Claude's API, whoever they come through. */
async function chat(request: Request, env: AiEnv): Promise<Response> {
  const body = await startChat(env, await sentChat(request)).catch((err) => {
    if (err instanceof Refused && err.reason === 'unavailable') chatKnown = { ready: false, until: Date.now() + 60_000 }
    throw err
  })
  return new Response(body, { headers: { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-model': CHAT_MODEL } })
}
function startChat(env: AiEnv, chat: Chat, max_tokens = MAX_CHAT_ANSWER) {
  const asked = { ...chat, max_tokens, thinking: { type: 'adaptive' as const }, output_config: { effort: 'medium' as const }, stream: true as const }
  // no second one steps in: what Claude thought is only valid where it was thought
  return env.ANTHROPIC_API_KEY ? chatDirect(env.ANTHROPIC_API_KEY, asked) : chatAtCloudflare(env, asked)
}
/** what is known of it here, and until when that is believed */
let chatKnown = { ready: false, until: 0 }
/**
 * Whether such a conversation is possible now. A key or a binding does not say that somebody paid, and there is no
 * way to ask how much is left: so one word is asked for, in the same way (less than a hundredth of a cent).
 */
async function chatReady(env: AiEnv): Promise<boolean> {
  if (!env.ANTHROPIC_API_KEY && !env.AI) return false
  if (Date.now() < chatKnown.until) return chatKnown.ready
  let ready = true
  try {
    await (await startChat(env, { messages: [{ role: 'user', content: 'Hi' }] }, 1))?.cancel()
  } catch (err) {
    if (!(err instanceof Refused)) throw err
    // too many at once is not too little paid
    ready = err.reason === 'limit'
    if (!ready) console.warn('ai', 'chat', 'not ready', err.message.slice(0, 300))
  }
  chatKnown = { ready, until: Date.now() + (ready ? 6 * 3_600_000 : 60_000) }
  return ready
}
type AskedChat = Omit<Anthropic.MessageCreateParamsStreaming, 'model'>
async function chatDirect(apiKey: string, asked: AskedChat) {
  const { default: Claude } = await import('@anthropic-ai/sdk')
  try {
    return (await new Claude({ apiKey, maxRetries: 1 }).messages.create({ ...asked, model: CHAT_MODEL }).asResponse()).body
  } catch (err) {
    if (err instanceof Claude.RateLimitError) throw new Refused('limit', err.message, Date.now() + (Number(err.headers?.get('retry-after')) || 60) * 1000)
    if (err instanceof Claude.AuthenticationError || err instanceof Claude.PermissionDeniedError) throw new Refused('unavailable', err.message)
    const message = String((err as Error)?.message ?? err)
    throw new Refused(/credit balance/i.test(message) ? 'unavailable' : 'failed', message)
  }
}
async function chatAtCloudflare(env: AiEnv, asked: AskedChat) {
  if (!env.AI) throw new Refused('unavailable', 'Neither ANTHROPIC_API_KEY nor Workers AI')
  try {
    const res = await env.AI.run(CHAT_AT_CLOUDFLARE, asked as unknown as Record<string, unknown>, { gateway: { id: 'default' } })
    const body = res instanceof Response ? res.body : res
    if (!(body instanceof ReadableStream)) throw new Error('No stream')
    return body as ReadableStream<Uint8Array>
  } catch (err) {
    const message = String((err as Error)?.message ?? err)
    // nothing paid in (AI Gateway, Credits), or used up: only whoever runs the server can change that
    if (/credit|balance|billing|payment|\b402\b/i.test(message)) throw new Refused('unavailable', message)
    throw new Refused(/rate.?limit|\b429\b|capacity|overloaded/i.test(message) ? 'limit' : 'failed', message, Date.now() + 60_000)
  }
}

// ---------------------------------------------------------------- the computer's own

async function appleSay(env: AiEnv, task: Task): Promise<Said> {
  const state = (await env.APPLE?.state()) ?? 'none'
  if (state !== 'ready') throw new Refused('unavailable', state === 'off' ? 'Apple Intelligence is turned off on this Mac' : 'This computer has no model')
  return { text: await env.APPLE!.say({ system: task.system, prompt: task.prompt }, AbortSignal.timeout(TIMEOUT)), cut: false }
}

/** What this computer's own model makes of simple English sentences, one after the other; one it made nothing of is left out. */
async function readSimple(env: AiEnv, list: FactToRead[]): Promise<FactReading[]> {
  const facts: FactReading[] = []
  for (const item of list.filter((f) => isSimple(f.text))) {
    try {
      const fact = checkSimple((await appleSay(env, simpleTask(item))).text, item, APPLE_MODEL)
      if (fact) facts.push(fact)
    } catch (err) {
      // not there at all: the others need not be tried
      if (err instanceof Refused) throw err
      console.warn('ai', 'apple', String((err as Error)?.message ?? err).slice(0, 300))
    }
  }
  return facts
}

// ---------------------------------------------------------------- jobs

const READERS = {
  cloudflare: { by: `Cloudflare ${CLOUDFLARE_MODEL.split('/').pop()}`, say: cloudflareSay },
  claude: { by: `Anthropic ${CLAUDE_MODEL}`, say: claudeSay },
  apple: { by: APPLE_MODEL, say: appleSay },
}

/** The first provider that answers. If none does: when it is worth asking again. */
async function firstOf<T, P extends Provider>(providers: readonly P[], ask: (p: P) => Promise<T>): Promise<T> {
  const refused: Refused[] = []
  for (const p of providers) {
    try {
      return await ask(p)
    } catch (err) {
      if (err instanceof BadRequest) throw err
      const r = err instanceof Refused ? err : new Refused('failed', String((err as Error)?.message ?? err))
      if (r.reason !== 'unavailable') console.warn('ai', p, r.reason, r.message.slice(0, 300))
      refused.push(r)
    }
  }
  const failed = refused.find((r) => r.reason === 'failed')
  const limits = refused.filter((r) => r.reason === 'limit').sort((a, b) => (a.retryAt ?? 0) - (b.retryAt ?? 0))
  throw failed ?? limits[0] ?? new Refused('unavailable', 'No AI is set up')
}

const read = <T>(env: AiEnv, job: 'facts' | 'image' | 'search', task: Task, check: (answer: unknown, by: string) => T, picture?: Picture) =>
  firstOf(ORDER[job], async (p) => {
    const { text, cut } = await READERS[p].say(env, task, picture)
    // half a form is none; of labelled sentences the whole lines still count
    if (cut && p === 'claude') throw new Refused('failed', 'Claude stopped: max_tokens')
    return check(task.schema ? parseJson(text) : text, READERS[p].by)
  })

/** The playground (AiPlayground.tsx): one provider answers, no other one steps in, and the reason is told when it does not. */
async function plain(request: Request, env: AiEnv): Promise<Response> {
  const { provider, system, prompt } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
  if ((provider !== 'cloudflare' && provider !== 'claude' && provider !== 'apple') || typeof system !== 'string' || typeof prompt !== 'string' || !prompt.trim()) throw new BadRequest('Bad question')
  if (system.length + prompt.length > MAX_PROMPT) throw new BadRequest('Too long')
  const { by, say } = READERS[provider]
  try {
    return json({ ...(await say(env, { name: 'plain', system, prompt })), by } satisfies PlainAnswer)
  } catch (err) {
    const { reason, retryAt } = err instanceof Refused ? err : { reason: 'failed', retryAt: undefined }
    return json({ reason, message: String((err as Error)?.message ?? err).slice(0, 500), ...(retryAt ? { retryAt } : {}) }, 502)
  }
}

/** A picture of the library, small enough for a model; `px` is the size of the preview. */
async function libraryPicture(env: AiEnv, id: string, px: 400 | 1600): Promise<Picture> {
  if (!isId(id)) throw new BadRequest('Bad id')
  // small pictures have no preview, they are their own
  const file = (await env.files.get(`preview/${px}/${id}`)) ?? (await env.files.get(id))
  const mime = file?.type ?? ''
  if (!file || file.size > MAX_IMAGE || !IMAGE.test(mime)) {
    await file?.body.cancel()
    throw new BadRequest('No picture')
  }
  return { mime, base64: base64(await file.arrayBuffer()) }
}

const mimeOf = (request: Request) => (request.headers.get('content-type') ?? '').split(';')[0].trim()

async function sentImage(request: Request): Promise<Picture> {
  const mime = mimeOf(request)
  if (!IMAGE.test(mime)) throw new BadRequest('Not a picture')
  const data = await request.arrayBuffer()
  if (!data.byteLength || data.byteLength > MAX_IMAGE) throw new BadRequest('Too large')
  return { mime, base64: base64(data) }
}

type Heard = { word?: string; punctuated_word?: string; start?: number; end?: number; speaker?: number }
const words = (list: Heard[]): Word[] =>
  list.flatMap((w) => {
    const word = (w.punctuated_word ?? w.word ?? '').trim()
    return word ? [{ word, start: w.start ?? 0, end: w.end ?? w.start ?? 0, ...(w.speaker === undefined ? {} : { speaker: w.speaker }) }] : []
  })

/** The whole recording at once, passed on as it comes in: only so the speakers stay the same people. */
const withSpeakers = (env: AiEnv, body: ReadableStream, contentType: string, language: string): Promise<Transcript> =>
  cloudflare(
    env,
    async (ai) => {
      const res = (await ai.run(NOVA, { audio: { body, contentType }, language, diarize: true, punctuate: true, smart_format: true, mip_opt_out: true })) as Answer
      return { by: 'Cloudflare nova-3', language, parts: wordsToParts(words(res.results?.channels?.[0]?.alternatives?.[0]?.words ?? [])) }
    },
    // what was read of it is gone, there is no second try
    false,
  )

/** The sound in a WAV file as the app makes it (src/model/aiSound.ts); undefined: it is another kind. */
export function soundOf(file: ArrayBuffer): ArrayBuffer | undefined {
  const d = new DataView(file), is = (at: number, s: string) => at + 4 <= file.byteLength && [...s].every((c, i) => d.getUint8(at + i) === c.charCodeAt(0))
  if (!is(0, 'RIFF') || !is(8, 'WAVE')) return undefined
  let fits = false
  for (let at = 12; at + 8 <= file.byteLength; ) {
    const size = d.getUint32(at + 4, true), body = at + 8
    if (is(at, 'fmt ') && body + 16 <= file.byteLength) fits = d.getUint16(body, true) === 1 && d.getUint16(body + 2, true) === 1 && d.getUint32(body + 4, true) === 16_000 && d.getUint16(body + 14, true) === 16
    if (is(at, 'data')) return fits ? file.slice(body, Math.min(file.byteLength, body + size)) : undefined
    at = body + size + (size % 2)
  }
  return undefined
}
async function ownEar(env: AiEnv, data: ArrayBuffer, language?: string): Promise<Transcript> {
  const sound = env.SPEECH?.ready() ? soundOf(data) : undefined
  if (!env.SPEECH || !sound) throw new Refused('unavailable', 'No model here listens')
  const { by, language: is, words } = await env.SPEECH.hear(sound, language)
  return { by, language: is ?? language, parts: wordsToParts(words), words }
}

const oneSpeaker = (env: AiEnv, data: ArrayBuffer, language?: string): Promise<Transcript> =>
  cloudflare(env, async (ai) => {
    const res = (await ai.run(WHISPER, { audio: base64(data), task: 'transcribe', vad_filter: true, condition_on_previous_text: false, ...(language ? { language } : {}) }, { signal: AbortSignal.timeout(TIMEOUT) })) as Answer
    const segments = res.segments ?? []
    const single = segments.flatMap((s) => words(s.words ?? []))
    const parts = single.length ? wordsToParts(single) : segments.flatMap((s) => (s.text?.trim() ? [{ text: s.text.trim(), start: s.start ?? 0, end: s.end ?? 0 }] : []))
    return { by: 'Cloudflare whisper-large-v3-turbo', language: res.transcription_info?.language ?? language, parts }
  })

/** Vectors of EMBED_SIZE numbers, one after the other. */
async function embed(env: AiEnv, items: EmbedItem[]): Promise<Float32Array<ArrayBuffer>> {
  const out = new Float32Array(items.length * EMBED_SIZE)
  const ask = async (input: Record<string, unknown>, places: number[]) => {
    if (!places.length) return
    const res = (await cloudflare(env, (ai) => ai.run(EMBED, { ...input, dimensions: EMBED_SIZE }, { signal: AbortSignal.timeout(TIMEOUT) }))) as { data?: { embedding: number[] }[] }
    if (res.data?.length !== places.length) throw new Refused('failed', 'Vectors are missing')
    res.data.forEach((d, i) => out.set(unitVector(d.embedding), places[i] * EMBED_SIZE))
  }
  const texts = items.flatMap((item, i) => ('media' in item ? [] : [{ i, text: embedText(item) }]))
  const pictures = await Promise.all(items.flatMap((item, i) => ('media' in item ? [libraryPicture(env, item.media, 400).then((p) => ({ i, p }))] : [])))
  await ask({ input: texts.map((t) => t.text) }, texts.map((t) => t.i))
  await ask({ messages: pictures.map(({ p }) => [{ role: 'user', content: [{ type: 'image_url', image_url: { url: dataUri(p) } }] }]) }, pictures.map(({ i }) => i))
  return out
}

/** ISO code like "de" or "de-DE" */
const languageOf = (url: URL) => {
  const l = url.searchParams.get('language') ?? ''
  return /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})?$/.test(l) ? l : undefined
}

const json = (data: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } })
const items = async <T>(request: Request, max: number): Promise<T[]> => {
  const list = ((await request.json().catch(() => null)) as { items?: T[] } | null)?.items
  if (!Array.isArray(list) || !list.length || list.length > max) throw new BadRequest(`1 to ${max} items`)
  return list
}

/** Whether models can run on the computer of this server, and which; since 1.31.0 */
const modelsOf = (env: AiEnv) => ({ runs: !!env.MODELS, models: env.MODELS?.list() ?? [] })
/** Loads one of them (`{ load: id }`) or deletes it (`{ remove: id }`). */
async function changeModels(request: Request, env: AiEnv): Promise<Response> {
  if (!env.MODELS) throw new Refused('unavailable', 'No models run here')
  const { load, remove } = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>
  const id = load ?? remove
  if (!env.MODELS.list().some((m) => m.id === id)) throw new BadRequest('No such model')
  await (load ? env.MODELS.load(load as string) : env.MODELS.remove(remove as string))
  return json(modelsOf(env))
}

async function answer(request: Request, env: AiEnv, url: URL): Promise<Response> {
  const job = url.pathname.slice('/api/ai/'.length)
  // which providers there are and whether they can be asked now
  if (job === 'status' && request.method === 'GET')
    return json({ cloudflare: !env.AI ? 'none' : Date.now() < cloudflareOutUntil ? 'limit' : 'ready', claude: env.ANTHROPIC_API_KEY ? 'ready' : 'none', apple: (await env.APPLE?.state()) ?? 'none', speech: env.SPEECH?.ready() ? 'ready' : 'none', ...modelsOf(env) })
  if (job === 'chat' && request.method === 'GET') return json({ ready: await chatReady(env) })
  if (request.method !== 'POST') return json({ reason: 'failed' }, 404)
  if (job === 'facts') {
    const list = await items<FactToRead>(request, MAX_FACTS)
    if (!list.every((f) => typeof f?.id === 'string' && typeof f.text === 'string' && typeof f.writer === 'string' && Array.isArray(f.known))) throw new BadRequest('Bad item')
    return json({
      facts: url.searchParams.get('at') === 'home'
        ? await readSimple(env, list)
        : await read(env, 'facts', factsTask(list), (a, by) => {
            const facts = checkFacts(a, list, by)
            if (!facts.length) throw new Refused('failed', 'The answer has no sentences')
            return facts
          }),
    })
  }
  if (job === 'search') {
    const asked = (await request.json().catch(() => null)) as SearchToRead | null, names = (l: unknown) => Array.isArray(l) && l.length <= 300 && l.every((x) => typeof x === 'string' && x.length < 100)
    if (!asked || typeof asked.text !== 'string' || !asked.text.trim() || asked.text.length > MAX_SEARCH || !names(asked.labels) || !names(asked.relations)) throw new BadRequest('Bad search')
    return json({ formal: await read(env, 'search', searchTask(asked), checkSearch) })
  }
  if (job === 'plain') return plain(request, env)
  if (job === 'chat') return chat(request, env)
  if (job === 'models') return changeModels(request, env)
  if (job === 'image') {
    const id = url.searchParams.get('media')
    return json(await read(env, 'image', imageTask, checkImage, id ? await libraryPicture(env, id, 1600) : await sentImage(request)))
  }
  if (job === 'audio') {
    const type = mimeOf(request), language = languageOf(url)
    if (!/^(audio|video)\//.test(type) || !request.body) throw new BadRequest('Not a recording')
    if (url.searchParams.has('speakers')) return json(await withSpeakers(env, request.body, type, language ?? 'de'))
    const data = await request.arrayBuffer()
    if (data.byteLength > MAX_PIECE) throw new BadRequest('Too large')
    return json(await firstOf(ORDER.audio, (p) => (p === 'own' ? ownEar : oneSpeaker)(env, data, language?.split('-')[0])))
  }
  if (job === 'embed') {
    const list = await items<EmbedItem>(request, MAX_EMBED)
    if (!list.every((i) => i && ('media' in i ? typeof i.media === 'string' : typeof ('query' in i ? i.query : i.text) === 'string'))) throw new BadRequest('Bad item')
    const vectors = await firstOf(ORDER.embed, () => embed(env, list))
    return new Response(vectors, { headers: { 'content-type': 'application/octet-stream', 'cache-control': 'no-store', 'x-space': EMBED_SPACE } })
  }
  return json({ reason: 'failed' }, 404)
}

/** /api/ai/… (the caller has checked the password) */
export async function ai(request: Request, env: AiEnv): Promise<Response> {
  try {
    return await answer(request, env, new URL(request.url))
  } catch (err) {
    if (err instanceof BadRequest) return json({ reason: 'failed', message: err.message }, 400)
    if (!(err instanceof Refused)) console.error('ai', err)
    else if (new URL(request.url).pathname.endsWith('/chat')) console.warn('ai', 'chat', err.reason, err.message.slice(0, 300))
    const { reason, retryAt } = err instanceof Refused ? err : { reason: 'failed' as const, retryAt: undefined }
    const status = { limit: 429, unavailable: 503, failed: 502 }[reason]
    return json({ reason, ...(retryAt ? { retryAt } : {}) }, status, retryAt ? { 'retry-after': String(Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))) } : {})
  }
}
