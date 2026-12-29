import { beforeEach, expect, test, vi } from 'vitest'
import type { FactToRead } from '../../src/model/aiTasks'
import { ME, newBook, person } from './book'

/*
 * Which model reads what: a Mac at home only English (askHome in src/model/ai.ts), then the model on this device,
 * then the cloud (readOpen in src/model/factAi.ts). The servers are made up: `at` says what each one answers.
 */

const MAC = 'https://mac.test', CLOUD = ''
let at: Record<string, (path: string, body: string) => Response | Promise<Response>> = {}
const asked: string[] = []
const askAt = vi.fn(async (url: string, path: string, init: RequestInit = {}) => {
  asked.push(`${url || 'cloud'} ${path.replace(/\?$/, '')}`)
  return at[url](path, String(init.body ?? ''))
})
vi.mock('../../src/model/door', () => ({ askAt, askMain: (path: string, init?: RequestInit) => askAt(CLOUD, path, init) }))
vi.mock('../../src/model/servers', () => ({ mainServer: () => ({ url: CLOUD }), sources: () => [{ url: MAC }] }))
const here = vi.hoisted(() => ({ state: 'off', heard: [] as string[], works: true }))
vi.mock('../../src/model/aiLocal', () => ({
  localEmbed: async () => null,
  offerLocal: () => {},
  factModel: { use: { getState: () => here, subscribe: () => () => {} }, ask: async (texts: string[]) => (here.heard.push(...texts), here.works ? texts.map(() => ({ spans: [], stance: '', sure: 0 })) : null) },
}))
vi.stubGlobal('navigator', { onLine: true })

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
/** Reads all sentences but those with one of the words. */
const reads = (by: string, not = '-') => (_: string, body: string) =>
  json({ facts: (JSON.parse(body) as { items: FactToRead[] }).items.filter((i) => !i.text.includes(not)).map((i) => ({ id: i.id, by, stance: 'like', mentions: [], tags: [{ kind: 'like', words: i.text.slice(0, 4), at: 0, value: by }] })) })
const server = (apple: string, answer: (path: string, body: string) => Response) => (path: string, body: string) => (path === '/api/ai/status' ? json({ cloudflare: 'ready', claude: 'none', apple }) : answer(path, body))
/** every test knows nothing of the servers yet */
const fresh = async () => (vi.resetModules(), (asked.length = 0), import('../../src/model/ai'))
beforeEach(() => void ((at = {}), (here.state = 'off'), (here.works = true), (here.heard.length = 0)))

const ENGLISH = 'Tom likes the sea', GERMAN = 'Tom mag das Meer', HARD = 'Tom likes the poison'
/** Three facts are written; gives who read each of them. */
async function readAll() {
  await fresh()
  const { createFact, liveFacts } = await import('../../src/model/facts'), { readOpen } = await import('../../src/model/factAi')
  const doc = await newBook()
  person(doc, 'Tom Muster', ME)
  for (const text of [ENGLISH, GERMAN, HARD]) createFact(doc, ME, { text })
  await readOpen(doc, ME, new AbortController().signal)
  return Object.fromEntries(liveFacts(doc).map((f) => [f.text, f.read === 'ai' ? f.tags?.[0]?.value : f.read]))
}

test('the Mac reads English, the cloud the rest and what the Mac had no answer for', async () => {
  at = { [MAC]: server('ready', reads('Apple', 'poison')), [CLOUD]: server('none', reads('Cloudflare')) }
  expect(await readAll()).toEqual({ [ENGLISH]: 'Apple', [GERMAN]: 'Cloudflare', [HARD]: 'Cloudflare' })
  expect(asked.filter((a) => a.includes('facts'))).toEqual(['https://mac.test /api/ai/facts?at=home', 'cloud /api/ai/facts'])
})

test('with the model on this device nothing goes to the cloud, also when it fails', async () => {
  here.state = 'ready'
  at = { [MAC]: server('ready', reads('Apple', 'poison')), [CLOUD]: server('none', reads('Cloudflare')) }
  expect(await readAll()).toEqual({ [ENGLISH]: 'Apple', [GERMAN]: 'local', [HARD]: 'local' })
  expect(here.heard.sort()).toEqual([HARD, GERMAN].sort())
  here.works = false
  expect(await readAll()).toEqual({ [ENGLISH]: 'Apple', [GERMAN]: 'rules', [HARD]: 'rules' })
  expect(asked).not.toContain('cloud /api/ai/facts')
})

test('without a Mac, with one where it is turned off or one that is asleep, the next one reads English too', async () => {
  for (const mac of [server('none', () => json({}, 500)), server('off', () => json({}, 500)), () => Promise.reject(new TypeError('Failed to fetch'))]) {
    at = { [MAC]: mac, [CLOUD]: server('none', reads('Cloudflare')) }
    expect(await readAll()).toEqual({ [ENGLISH]: 'Cloudflare', [GERMAN]: 'Cloudflare', [HARD]: 'Cloudflare' })
    expect(asked.some((a) => a.startsWith(`${MAC} /api/ai/facts`))).toBe(false)
  }
})

test('the main server can be the Mac itself', async () => {
  at = { [MAC]: server('none', () => json({}, 500)), [CLOUD]: server('ready', (path, body) => reads(path.includes('at=home') ? 'Apple' : 'Cloudflare')(path, body)) }
  expect(await readAll()).toEqual({ [ENGLISH]: 'Apple', [GERMAN]: 'Cloudflare', [HARD]: 'Apple' })
})

test('an English search goes to the Mac, any other or one it can not read to the cloud', async () => {
  const ai = await fresh(), search = (text: string) => ai.readSearch({ text, labels: [], relations: [] })
  at = { [MAC]: server('ready', (path) => (path.startsWith('/api/ai/search') ? json({ formal: 'kind:person' }) : json({ by: 'Apple Intelligence', text: 'Hallo', cut: false }))), [CLOUD]: server('none', () => json({ formal: 'kind:place' })) }
  expect(await search('who works at the school')).toBe('kind:person')
  expect(await search('wer arbeitet bei der Schule')).toBe('kind:place')
  expect((await ai.askPlain('apple', '', 'Hallo')).text).toBe('Hallo')
  expect(await ai.aiStatus()).toMatchObject({ apple: 'ready' })
  at[MAC] = server('ready', () => json({}, 502))
  expect(await search('who works at the school')).toBe('kind:place')
})
