import { beforeEach, expect, test, vi } from 'vitest'
import type { FactToRead } from '../../src/model/aiTasks'

/*
 * A Mac at home with a model of its own is only for the playground (ownServer in src/model/ai.ts). The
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
const reads = (by: string) => (_: string, body: string) => json({ facts: (JSON.parse(body) as { items: FactToRead[] }).items.map((i) => ({ id: i.id, by })) })
const status = (apple: string) => json({ cloudflare: 'ready', claude: 'none', apple })
const server = (apple: string, answer: (path: string, body: string) => Response) => (path: string, body: string) => (path === '/api/ai/status' ? status(apple) : answer(path, body))
/** every test knows nothing of the servers yet */
const fresh = async () => (vi.resetModules(), (asked.length = 0), import('../../src/model/ai'))
beforeEach(() => void (at = {}))

test('sentences and searches never go to the Mac, only the playground does', async () => {
  const ai = await fresh()
  at = { [MAC]: server('ready', () => json({ by: 'Apple Intelligence', text: 'Hallo', cut: false })), [CLOUD]: server('none', (path, body) => (path.startsWith('/api/ai/search') ? json({ formal: 'kind:person' }) : reads('Cloudflare')(path, body))) }
  expect((await ai.readFacts(items)).map((f) => f.by)).toEqual(['Cloudflare', 'Cloudflare'])
  expect(await ai.readSearch({ text: 'wer', labels: [], relations: [] })).toBe('kind:person')
  expect(asked).toEqual(['cloud /api/ai/facts', 'cloud /api/ai/search'])
  expect((await ai.askPlain('apple', '', 'Hallo')).text).toBe('Hallo')
  expect(await ai.aiStatus()).toMatchObject({ apple: 'ready' })
  expect(asked.slice(2)).toEqual(['https://mac.test /api/ai/status', 'https://mac.test /api/ai/plain', 'cloud /api/ai/status'])
})

test('a Mac where it is turned off, or one that is asleep', async () => {
  const ai = await fresh()
  at = { [MAC]: server('off', () => json({}, 500)), [CLOUD]: server('none', () => json({}, 500)) }
  expect(await ai.aiStatus()).toEqual({ cloudflare: 'ready', claude: 'none', apple: 'off' })
  const again = await fresh()
  at[MAC] = () => Promise.reject(new TypeError('Failed to fetch'))
  expect(await again.aiStatus()).toMatchObject({ apple: 'none' })
})
