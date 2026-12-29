import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FACT_FILES, FILES } from '../../src/model/aiLocalFiles'
import { pieces, RATE, wav } from '../../src/model/aiSound'
import { readFormal } from '../../src/model/searchLanguage'
import { checkFacts, checkSearch, checkSimple, EMBED_SIZE, factsTask, isSimple, searchTask, wordsToParts, type FactToRead } from '../../src/model/aiTasks'
import { appleModel } from '../../src/archive/apple'
import { ai, type AiEnv } from '../../src/server/ai'

const items: FactToRead[] = [
  { id: 'f1', text: 'Thomas mag Erdbeermarmelade', writer: 'Anna', known: [{ id: 'p-thomas', name: 'Thomas Muster' }] },
  { id: 'f2', text: 'Ich war 2019 in Taiwan', writer: 'Anna', known: [{ id: 'o-taiwan', name: 'Taiwan' }], at: '2025-01-02' },
]
const answer = '1. [thomas|person|1] [mag|like] [Erdbeermarmelade|thing] und [Käse|thing]\n2. [Ich|people] [war|does] [2019|date|2019] in [Taiwan|place|2]'
const post = (job: string, body: BodyInit, type = 'application/json') => new Request(`https://app.test/api/ai/${job}`, { method: 'POST', body, headers: { 'content-type': type } })
const env = (run?: (model: string, input: never) => unknown, key?: string) => ({ ...(run ? { AI: { run: vi.fn(async (m: string, i: never) => run(m, i)) } } : {}), ANTHROPIC_API_KEY: key, MEDIA: {} }) as unknown as AiEnv
const chat = (content: unknown) => ({ choices: [{ message: { content } }] })
const claude = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } }))
const claudeSays = { id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', stop_reason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1 }, content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: answer }] }

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('reading sentences', () => {
  it('gives the model numbers instead of ids, and the day', () => {
    const { prompt } = factsTask(items)
    expect(prompt).toContain('1. Thomas Muster\n2. Taiwan')
    expect(prompt).toContain('2. [geschrieben von Anna am 2025-01-02] Ich war 2019 in Taiwan')
    expect(prompt).not.toContain('p-thomas')
  })
  it('keeps only what fits the sentence', () => {
    expect(checkFacts(answer, items, 'x')).toEqual([
      { id: 'f1', by: 'x', stance: 'like', mentions: [{ words: 'Thomas', at: 0, id: 'p-thomas' }, { words: 'Erdbeermarmelade', at: 11, thing: 'Erdbeermarmelade' }], tags: [{ kind: 'like', words: 'mag', at: 7 }] },
      { id: 'f2', by: 'x', stance: 'does', mentions: [{ words: 'Ich', at: 0, person: true }, { words: 'Taiwan', at: 16, id: 'o-taiwan' }], tags: [{ kind: 'does', words: 'war', at: 4 }, { kind: 'date', words: '2019', at: 8 }], start: '2019', end: '2019' },
    ])
  })
  it('knows what is thought of each thing', () => {
    const text = 'Anna mag Käse, aber hasst Oliven und Tee'
    const [f] = checkFacts('1. [Anna|person] [mag|like] [Käse|thing], aber [hasst|dislike] [Oliven|thing|Olive] und [Tee|thing]', [{ id: 'a', text, writer: '', known: [] }], 'x')
    expect([f.stance, f.mentions.map((m) => `${m.thing ?? m.name} ${m.stance ?? ''}`)]).toEqual(['like', ['Anna ', 'Käse ', 'Olive dislike', 'Tee dislike']])
  })
  it('drops ids of other sentences, wrong dates and nonsense', () => {
    const [f] = checkFacts('Gern!\n1. [Thomas|person|2] [mag|love] [Peter|person] [Erdbeermarmelade|date|2019-13]\n9. [x|thing]', items, 'x')
    expect(f).toEqual({ id: 'f1', by: 'x', stance: '', mentions: [{ words: 'Thomas', at: 0, person: true, kind: 'person', name: 'Thomas' }], tags: [{ kind: 'date', words: 'Erdbeermarmelade', at: 11, value: '2019-13' }] })
    expect(checkFacts('?', items, 'x')).toEqual([])
  })
})

describe('simple English sentences', () => {
  it('are only those that say what somebody likes, has, can or wants', () => {
    expect(["Mira doesn't like coriander.", 'Lea is allergic to nuts and loves matcha.', 'Speaks Spanish'].every(isSimple)).toBe(true)
    expect(['Jonas has had a dog since 2019.', "Likes Anna's brother", 'Moved to Hamburg', 'Has two kids', 'Loves working at Siemens', 'Wants to visit in May', 'Has no car', "Can't swim", "Doesn't want flowers", 'Is a vegan and loves tea'].filter(isSimple)).toEqual([])
  })
  it('are believed only when the answer fits them', () => {
    const item: FactToRead = { id: 'x', text: 'Lea is allergic to nuts, but loves matcha and coffee.', writer: '', known: [{ id: 't', name: 'Coffee' }] }
    expect(checkSimple('who: Lea  \navoid: nuts  \nlikes: matcha\nlike: coffee', item, 'A')).toEqual({
      id: 'x', by: 'A', stance: 'avoid', tags: [],
      mentions: [{ words: 'Lea', at: 0, person: true, kind: 'person', name: 'Lea' }, { words: 'nuts', at: 19, thing: 'nuts' }, { words: 'matcha', at: 35, thing: 'matcha', stance: 'like' }, { words: 'coffee', at: 46, id: 't', stance: 'like' }],
    })
    for (const wrong of ['avoid: peanuts', 'Lea likes matcha', 'who: Lea', 'like: matcha\nlike: matcha', '']) expect(checkSimple(wrong, item, 'A')).toBeUndefined()
  })
})

describe('the worker', () => {
  it('says so when no AI is set up', async () => {
    const res = await ai(post('facts', JSON.stringify({ items })), env())
    expect([res.status, await res.json()]).toEqual([503, { reason: 'unavailable' }])
  })
  it('refuses requests that are not right', async () => {
    expect((await ai(post('facts', '{}'), env())).status).toBe(400)
    expect((await ai(post('facts', JSON.stringify({ items: Array(21).fill(items[0]) })), env())).status).toBe(400)
  })
  it('asks Cloudflare first', async () => {
    const fetch = claude(200, claudeSays)
    vi.stubGlobal('fetch', fetch)
    const res = await ai(post('facts', JSON.stringify({ items })), env(() => chat(answer), 'key'))
    expect(((await res.json()) as { facts: { by: string }[] }).facts.map((f) => f.by)).toEqual(Array(2).fill('Cloudflare gemma-4-26b-a4b-it'))
    expect(fetch).not.toHaveBeenCalled()
  })
  it('asks Claude when Cloudflare fails', async () => {
    vi.stubGlobal('fetch', claude(200, claudeSays))
    const res = await ai(post('facts', JSON.stringify({ items })), env(() => chat('no form'), 'key'))
    expect(((await res.json()) as { facts: { by: string }[] }).facts[0].by).toBe('Anthropic claude-haiku-5-5')
  })
  it('puts vectors in order and at length 1', async () => {
    const vector = (at: number) => Array.from({ length: EMBED_SIZE }, (_, i) => (i === at ? 5 : 0))
    const res = await ai(post('embed', JSON.stringify({ items: [{ query: 'a' }, { text: 'b' }] })), env(() => ({ data: [{ embedding: vector(3) }, { embedding: vector(7) }] })))
    const all = new Float32Array(await res.arrayBuffer())
    expect([all.length, all[3], all[EMBED_SIZE + 7]]).toEqual([2 * EMBED_SIZE, 1, 1])
  })
  it('lets one provider answer the playground, and says why it did not', async () => {
    vi.stubGlobal('fetch', claude(401, { type: 'error', error: { type: 'authentication_error', message: 'bad key' } }))
    const ask = (body: object, e: AiEnv) => ai(post('plain', JSON.stringify({ system: '', prompt: 'Hallo', ...body })), e)
    const e = env(() => ({ choices: [{ message: { content: 'Hallo!' }, finish_reason: 'length' }], usage: { prompt_tokens: 3, completion_tokens: 2 } }), 'key')
    expect(await (await ask({ provider: 'cloudflare' }, e)).json()).toEqual({ by: 'Cloudflare gemma-4-26b-a4b-it', text: 'Hallo!', cut: true, tokensIn: 3, tokensOut: 2 })
    const refused = await ask({ provider: 'claude' }, e)
    expect([refused.status, await refused.json()]).toEqual([502, { reason: 'unavailable', message: expect.stringContaining('bad key') }])
    expect(e.AI!.run).toHaveBeenCalledTimes(1)
    expect((await ask({ provider: 'claude', prompt: 'x'.repeat(200_001) }, e)).status).toBe(400)
  })
  it('asks the model of its own computer only when told to, one simple sentence at a time', async () => {
    const list = ['Thomas likes jam', 'Thomas hates poison', 'Thomas likes tea', 'Thomas moved to Bonn'].map((text, i): FactToRead => ({ id: `s${i}`, text, writer: 'Anna', known: [] }))
    const say = vi.fn(async (ask: { system: string; prompt: string }) => {
      if (ask.prompt.includes('poison')) throw new Error('guardrailViolation')
      // the last one is not in the sentence
      return ask.prompt.includes('jam') ? 'who: Thomas\nlike: jam' : 'who: Thomas\nlike: coffee'
    })
    const e = (state: string) => ({ ...env(() => chat(answer)), APPLE: { state: async () => state, say } }) as AiEnv
    const at = async (job: string, state = 'ready', of = list) => {
      const res = await ai(post(job, JSON.stringify({ items: of })), e(state))
      return [res.status, await res.json()] as [number, { facts: { id: string; by: string }[] }]
    }
    expect((await at('facts?at=home'))[1].facts.map((f) => `${f.id} ${f.by}`)).toEqual(['s0 Apple Intelligence'])
    expect(say).toHaveBeenCalledTimes(3)
    // turned off: nobody else answers, so that nothing goes to the cloud by itself
    expect(await at('facts?at=home', 'off')).toEqual([503, { reason: 'unavailable' }])
    say.mockClear()
    expect((await at('facts', 'ready', items))[1].facts[0].by).toBe('Cloudflare gemma-4-26b-a4b-it')
    expect(say).not.toHaveBeenCalled()
    const plain = await ai(post('plain', JSON.stringify({ provider: 'apple', system: '', prompt: 'Hallo' })), e('off'))
    expect([plain.status, await plain.json()]).toEqual([502, { reason: 'unavailable', message: 'Apple Intelligence is turned off on this Mac' }])
    expect(await (await ai(new Request('https://app.test/api/ai/status'), e('ready'))).json()).toEqual({ cloudflare: 'ready', claude: 'none', apple: 'ready', speech: 'none', runs: false, models: [] })
  })
  // last: the worker remembers it until the next day
  it('waits for the next day when the free amount is used up', async () => {
    vi.useFakeTimers({ now: Date.UTC(2030, 0, 1, 12), toFake: ['Date'] })
    const e = env(() => {
      throw new Error('3036: You have used up your daily free allocation of 10,000 neurons.')
    })
    const res = await ai(post('facts', JSON.stringify({ items })), e)
    expect([res.status, await res.json()]).toEqual([429, { reason: 'limit', retryAt: Date.UTC(2030, 0, 2) }])
    await ai(post('facts', JSON.stringify({ items })), e)
    expect(e.AI!.run).toHaveBeenCalledTimes(1)
  })
})

describe('the model of a Mac', () => {
  /** Stands in for the program in the Mac app (desktop/mac/Model.swift). */
  const program = (code: string) => JSON.stringify([process.execPath, '-e', `let s = ''; process.stdin.on('data', (d) => (s += d)).on('end', () => { const ask = JSON.parse(s); ${code} })`])
  const echo = "console.log(JSON.stringify(ask.prompt ? { text: JSON.stringify(ask) } : { state: 'ready' }))"

  it('is only there in the Mac app, and not in one from before it', async () => {
    expect(appleModel('')).toBeUndefined()
    expect(await appleModel(program('process.exit(1)'))!.state()).toBe('none')
    expect(await appleModel(program("console.log('{\"state\":\"off\"}')"))!.state()).toBe('off')
  })
  it('gets everything over stdin and answers one after the other', async () => {
    const model = appleModel(program(echo))!
    expect(await model.state()).toBe('ready')
    const both = await Promise.all([model.say({ system: 's', prompt: 'a' }), model.say({ system: '', prompt: 'b' })])
    expect(both.map((b) => JSON.parse(b))).toEqual([{ system: 's', prompt: 'a' }, { system: '', prompt: 'b' }])
  })
  it('goes on after a question it refused', async () => {
    const model = appleModel(program(`if (ask.prompt === 'x') console.log('{"error":"guardrailViolation"}'); else ${echo}`))!
    await expect(model.say({ system: '', prompt: 'x' })).rejects.toThrow('guardrailViolation')
    expect(await model.say({ system: '', prompt: 'y' })).toContain('"y"')
  })
})

describe('sound', () => {
  it('is cut where it is quiet, silence is left out', () => {
    const sound = new Float32Array(100 * RATE).map((_, i) => (i > 60 * RATE || Math.abs(i / RATE - 22) < 0.3 ? 0 : 0.2))
    const cut = pieces(sound)
    expect(cut[0][1] / RATE).toBeCloseTo(22, 0)
    expect(cut.every(([a, b]) => b - a <= 30 * RATE)).toBe(true)
    expect(cut.at(-1)![0]).toBeLessThan(60 * RATE)
    expect(wav(sound.subarray(0, 10)).size).toBe(64)
  })
  it('becomes one part per sentence and speaker', () => {
    const w = (word: string, start: number, speaker: number) => ({ word, start, end: start + 0.3, speaker })
    expect(wordsToParts([w('Hallo', 0, 4), w('Anna.', 0.4, 4), w('Na', 1, 0), w('du', 1.4, 0), w('Gut', 5, 0)]).map((p) => [p.speaker, p.text])).toEqual([['1', 'Hallo Anna.'], ['2', 'Na du'], ['2', 'Gut']])
  })
})

it('the runtime of the local model fits the installed package', () => {
  const { version } = JSON.parse(readFileSync('node_modules/onnxruntime-web/package.json', 'utf8')) as { version: string }
  for (const f of [FILES, FACT_FILES]) expect(f.runtime.url).toContain(`@${version}/`)
})

describe('Suche übersetzen', () => {
  const task = searchTask({ text: 'Wer wohnt am Meer?', labels: ['Verein'], relations: ['kennt'] }, new Date(2026, 4, 3))
  it('schickt nur den Satz und Bezeichnungen, und die Beispiele sind selbst richtig', () => {
    expect(task.prompt).toBe('Today: 2026-05-03\nLabels: Verein\nConnections: kennt\n\nText: Wer wohnt am Meer?')
    const examples = [...task.system.matchAll(/→ (.+)$/gm)].map((m) => m[1])
    expect(examples).toHaveLength(3)
    for (const x of [...examples, 'near:"Köln"<10km', 'near:me<5km', 'size:>5mb', 'length:>10min', 'age:20..30', 'date:--05', 'date:2023..', 'rel:"kennt=Anna"', 'is:unassigned', 'sort:newest']) expect(readFormal(x), x).toBeTruthy()
  })
  it('nimmt eine Zeile, und nur in der Sprache der Suche', () => {
    expect(checkSearch('```\nkind:person in:"Berlin"\n```')).toBe('kind:person in:"Berlin"')
    expect(readFormal(checkSearch('kind:person in:'))).toBeNull()
  })
})
