import { afterEach, describe, expect, it, vi } from 'vitest'
import { ACTIONS } from '../../src/api'
import { RATE } from '../../src/model/aiSound'
import type { Transcript } from '../../src/model/aiTasks'
import { Hearing, pauseIn } from '../../src/model/chatHear'
import { CHAT_TOOLS, sourced, SHOW_PLAN } from '../../src/model/chatTools'
import { ai, type AiEnv, tryKey } from '../../src/server/ai'

const input = (name: string) => ACTIONS.get(name)!.input
const from = [{ media: 'sound' }, { media: 'said', text: 'Mira ist die Schwester von Jonas' }, { media: 'chat', text: 'Mira ist die Schwester von Jonas' }]

describe('what the chat may do', () => {
  it('is everything but taking away and letting others in', () => {
    const names = CHAT_TOOLS.map((t) => t.name)
    expect(names).toEqual(expect.arrayContaining([SHOW_PLAN, 'batch', 'search', 'create_person', 'connect', 'create_event', 'create_fact', 'create_place']))
    expect([...ACTIONS.values()].filter((a) => a.effect === 'danger' && names.includes(a.name))).toEqual([])
    expect([...ACTIONS.values()].filter((a) => a.needs.includes('areas.write') && names.includes(a.name))).toEqual([])
  })
})

describe('sources', () => {
  it('are there without Claude naming them, the words only where they stand', () => {
    expect(sourced(input('connect'), { a: '1', b: '2', category: 'sibling', sources: [{ media: 'chat', words: 'Schwester' }] }, from)).toEqual({
      a: '1', b: '2', category: 'sibling',
      sources: [{ media: 'chat', words: 'Schwester' }, { media: 'sound' }, { media: 'said', words: 'Schwester' }],
    })
  })
  it('go to every single field, and nowhere else', () => {
    const { fields, ...rest } = sourced(input('create_person'), { fields: [{ key: 'givenName', value: 'Mira' }, { key: 'date', label: 'Geburtstag', value: '1990' }] }, from) as { fields: { sources: unknown[] }[] }
    expect(rest).toEqual({})
    expect(fields.map((f) => f.sources.length)).toEqual([3, 3])
    expect(sourced(input('search'), { query: 'Mira' }, from)).toEqual({ query: 'Mira' })
  })
})

/** Seconds of a voice (or of silence). */
const sound = (...parts: [seconds: number, loud: number][]) => Float32Array.from(parts.flatMap(([s, loud]) => Array.from({ length: s * RATE }, (_, i) => loud * Math.sin(i / 5))))

describe('writing down while somebody speaks', () => {
  it('cuts in the last pause', () => {
    expect(pauseIn(sound([5, 0.3]))).toBe(0)
    expect(pauseIn(sound([2, 0.3], [1, 0.001], [1.5, 0.3]))).toBe(0)
    expect(pauseIn(sound([5, 0.3], [1, 0.005], [2, 0.3])) / RATE).toBeCloseTo(5.5, 1)
  })
  it('shows what is likely, and keeps what is done with its time', async () => {
    const told: string[][] = []
    const ear = vi.fn(async (piece: Float32Array): Promise<Transcript> => ({ by: 'test', language: 'de', parts: [{ text: `${Math.round(piece.length / RATE)}s`, start: 0, end: 1 }] }))
    const h = new Hearing(Promise.resolve(ear), (said, open) => told.push([said, open]))
    h.push(sound([3, 0.3]))
    await vi.waitFor(() => expect(told).toEqual([['', '3s']]))
    h.push(sound([2, 0.3], [1, 0], [1, 0.3]))
    await vi.waitFor(() => expect(told[1]).toEqual(['6s', '']))
    const heard = await h.end()
    expect(heard.parts.map((p) => [p.text, Math.round(p.start)])).toEqual([['6s', 0], ['2s', 6]])
    expect(ear.mock.calls.map((c) => (c as unknown[])[1])).toEqual([undefined, undefined, 'de'])
  })
  it('says at the end that it did not work, and tries again when asked', async () => {
    let works = false
    const h = new Hearing(Promise.resolve(async () => {
      if (!works) throw new Error('no')
      return { by: 'test', parts: [{ text: 'da', start: 0, end: 1 }] }
    }), () => {})
    h.push(sound([3, 0.3]))
    await expect(h.end()).rejects.toThrow('no')
    works = true
    expect((await h.end()).parts).toHaveLength(1)
  })
})

describe('the server', () => {
  afterEach(() => vi.unstubAllGlobals())
  const talk = { system: [{ type: 'text', text: 'x' }], tools: [], messages: [{ role: 'user', content: 'Hallo' }] }
  const post = (body: unknown) => new Request('https://app.test/api/ai/chat', { method: 'POST', body: JSON.stringify(body) })
  const stream = () => new Response('event: ping\n\n').body!
  const at = (run?: AiEnv['AI'], key?: string) => ({ ...(run ? { AI: run } : {}), ANTHROPIC_API_KEY: key, files: {} }) as unknown as AiEnv

  const talking = () => new Response('event: ping\n\n', { headers: { 'content-type': 'text/event-stream' } })
  const refused = (status: number, message: string) => Response.json({ type: 'error', error: { type: 'invalid_request_error', message } }, { status })
  /** Anthropic, as it answers here */
  const anthropic = (answer: () => Response) => {
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => answer())
    vi.stubGlobal('fetch', fetch)
    return fetch
  }

  it('decides itself which model it is and how long it may answer', async () => {
    const fetch = anthropic(talking), run = vi.fn()
    expect(await (await ai(post({ ...talk, model: 'other', max_tokens: 1e9 }), at({ run }, 'key'))).text()).toBe('event: ping\n\n')
    expect(JSON.parse(fetch.mock.calls[0][1].body as string)).toMatchObject({ model: 'claude-sonnet-5-6', stream: true, max_tokens: 32_000 })
    // never through Cloudflare
    expect(run).not.toHaveBeenCalled()
  })
  it('takes the key put in in the app before the secret', async () => {
    const fetch = anthropic(talking)
    await ai(post(talk), { ...at(undefined, 'secret'), claudeKey: async () => 'own' })
    await ai(post(talk), { ...at(undefined, 'secret'), claudeKey: async () => undefined })
    expect(fetch.mock.calls.map(([, init]) => new Headers(init.headers).get('authorization'))).toEqual(['Bearer own', 'Bearer secret'])
  })
  it('says when nothing is set up, paid for or asked', async () => {
    const said = async (res: Response) => [res.status, ((await res.json()) as { reason: string }).reason]
    expect(await said(await ai(post(talk), at({ run: async () => stream() })))).toEqual([503, 'unavailable'])
    anthropic(() => refused(400, 'Your credit balance is too low'))
    expect(await said(await ai(post(talk), at(undefined, 'key')))).toEqual([503, 'unavailable'])
    expect(await said(await ai(post({ messages: [] }), at()))).toEqual([400, 'failed'])
  })
  it('is only there when Claude really answers, and asks that seldom', async () => {
    vi.useFakeTimers()
    try {
      const there = async (env: AiEnv) => ((await (await ai(new Request('https://app.test/api/ai/chat'), env)).json()) as { ready: boolean }).ready
      let paid = false
      const fetch = anthropic(() => (paid ? talking() : refused(400, 'Your credit balance is too low')))
      vi.advanceTimersByTime(120_000)
      expect(await there(at({ run: async () => stream() }))).toBe(false)
      expect(await there(at(undefined, 'a'))).toBe(false)
      paid = true
      expect(await there(at(undefined, 'a'))).toBe(false)
      // another key is asked for at once
      expect(await there(at(undefined, 'b'))).toBe(true)
      vi.advanceTimersByTime(61_000)
      expect(await there(at(undefined, 'b'))).toBe(true)
      expect(fetch).toHaveBeenCalledTimes(2)
      expect(JSON.parse(fetch.mock.calls[1][1].body as string).max_tokens).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })
  it('knows a wrong key', async () => {
    anthropic(() => refused(401, 'invalid x-api-key'))
    expect(await tryKey('x')).toBe('wrong')
    anthropic(() => Response.json({ data: [], has_more: false }))
    expect(await tryKey('x')).toBe('')
  })
})
