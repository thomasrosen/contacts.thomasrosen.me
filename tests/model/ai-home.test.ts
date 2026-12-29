import { beforeEach, expect, test, vi } from 'vitest'
import type { FactToRead } from '../../src/model/aiTasks'

/*
 * A Mac at home with a model of its own is asked before the cloud (ownServer in src/model/ai.ts). The
 * servers are made up: `at` says what each one answers.
 */

const MAC = 'https://mac.test', CLOUD = ''
let at: Record<string, (path: string, body: string) => Response | Promise<Response>> = {}
const asked: string[] = []
const askAt = vi.fn(async (url: string, path: string, init: RequestInit = {}) => {
  asked.push(`${url || 'cloud'} ${path.split('?')[0]}`)
  return at[url](path, String(init.body ?? ''))
})
vi.mock('../../src/model/door', () => ({ askAt, askMain: (path: string, init?: RequestInit) => askAt(CLOUD, path, init) }))
vi.mock('../../src/model/servers', () => ({ mainServer: () => ({ url: CLOUD }), sources: () => [{ url: MAC }] }))
vi.mock('../../src/model/aiLocal', () => ({ localEmbed: async () => null, offerLocal: () => {} }))
vi.stubGlobal('navigator', { onLine: true })

const items: FactToRead[] = ['a', 'b'].map((id) => ({ id, text: id, writer: '', known: [] }))
const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status })
const reads = (by: string, only?: string[]) => (_: string, body: string) => json({ facts: (JSON.parse(body) as { items: FactToRead[] }).items.filter((i) => !only || only.includes(i.id)).map((i) => ({ id: i.id, by })) })
const status = (apple: string) => json({ cloudflare: 'ready', claude: 'none', apple })
const server = (apple: string, answer: (path: string, body: string) => Response) => (path: string, body: string) => (path === '/api/ai/status' ? status(apple) : answer(path, body))
/** every test knows nothing of the servers yet */
const fresh = async () => (vi.resetModules(), (asked.length = 0), import('../../src/model/ai'))
beforeEach(() => void (at = {}))

test('the Mac at home reads, and the cloud only what it left', async () => {
  const ai = await fresh()
  at = { [MAC]: server('ready', reads('Apple', ['a'])), [CLOUD]: server('none', reads('Cloudflare')) }
  expect((await ai.readFacts(items)).map((f) => `${f.id} ${f.by}`)).toEqual(['a Apple', 'b Cloudflare'])
  at[MAC] = server('ready', reads('Apple'))
  expect((await ai.readFacts(items)).map((f) => f.by)).toEqual(['Apple', 'Apple'])
  // whether it has a model is asked once, the cloud not at all when nothing is left
  expect(asked).toEqual(['https://mac.test /api/ai/status', 'https://mac.test /api/ai/facts', 'cloud /api/ai/facts', 'https://mac.test /api/ai/facts'])
})

test('what the Mac read counts when the cloud has used up its amount', async () => {
  const ai = await fresh()
  at = { [MAC]: server('ready', reads('Apple', ['a'])), [CLOUD]: server('none', () => json({ reason: 'limit' }, 429)) }
  expect((await ai.readFacts(items)).map((f) => f.id)).toEqual(['a'])
})

test('a Mac without a model, or one that is asleep, is passed over', async () => {
  const ai = await fresh()
  at = { [MAC]: server('license', () => json({}, 500)), [CLOUD]: server('none', reads('Cloudflare')) }
  expect((await ai.readFacts(items)).map((f) => f.by)).toEqual(['Cloudflare', 'Cloudflare'])
  expect(await ai.aiStatus()).toEqual({ cloudflare: 'ready', claude: 'none', apple: 'license' })
  expect(asked.filter((a) => a.startsWith('https://mac.test'))).toEqual(['https://mac.test /api/ai/status'])

  const again = await fresh()
  at[MAC] = () => Promise.reject(new TypeError('Failed to fetch'))
  at[CLOUD] = server('none', () => json({}, 500))
  expect(await again.readSearch({ text: 'wer', labels: [], relations: [] }).catch((e: Error) => e.message)).toBe('AI: failed')
  expect(asked).toEqual(['https://mac.test /api/ai/status', 'cloud /api/ai/search'])
})

test('a search and the playground go to the Mac', async () => {
  const ai = await fresh()
  at = { [MAC]: server('ready', (path) => (path.startsWith('/api/ai/search') ? json({ formal: 'kind:person' }) : json({ by: 'Apple Intelligence', text: 'Hallo', cut: false }))), [CLOUD]: server('none', () => json({}, 503)) }
  expect(await ai.readSearch({ text: 'wer', labels: [], relations: [] })).toBe('kind:person')
  expect((await ai.askPlain('apple', '', 'Hallo')).text).toBe('Hallo')
  expect(await ai.aiStatus()).toMatchObject({ apple: 'ready' })
  expect(asked.filter((a) => a.startsWith('cloud'))).toEqual(['cloud /api/ai/status'])
})
