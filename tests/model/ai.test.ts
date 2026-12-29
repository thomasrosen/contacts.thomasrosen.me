import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FACT_FILES, FILES } from '../../src/model/aiLocalFiles'
import { pieces, RATE, wav } from '../../src/model/aiSound'
import { readFormal } from '../../src/model/searchLanguage'
import { checkFacts, checkSearch, EMBED_SIZE, factsTask, searchTask, wordsToParts, type FactToRead } from '../../src/model/aiTasks'
import { appleModel } from '../../src/archive/apple'
import { ai, smallGroups, type AiEnv } from '../../src/server/ai'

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
  it('asks the model of its own computer first, a few sentences at a time', async () => {
    const long = (id: string): FactToRead => ({ id, text: `Thomas mag ${'Tee und '.repeat(300)}Kaffee`, writer: 'Anna', known: [] })
    const list = [long('a'), long('b'), items[0]]
    expect(smallGroups(list).map((g) => g.map((f) => f.id))).toEqual([['a'], ['b', 'f1']])
    const asked: { prompt: string; rewrites?: boolean }[] = []
    const e = { ...env(() => chat(answer)), APPLE: { state: async () => 'ready', say: async (ask) => (asked.push(ask), ask.prompt.includes('Erdbeermarmelade') ? '1. [Thomas|person] [mag|like] Tee\n2. [thomas|person|1] [mag|like] [Erdbeermarmelade|thing]' : '1. [Thomas|person] [mag|like] Tee') } } as AiEnv
    const res = await ai(post('facts', JSON.stringify({ items: list })), e)
    expect(((await res.json()) as { facts: { id: string; by: string }[] }).facts.map((f) => `${f.id} ${f.by}`)).toEqual(['a Apple Intelligence', 'b Apple Intelligence', 'f1 Apple Intelligence'])
    expect([asked.length, asked[0].rewrites]).toEqual([2, true])
    expect(e.AI!.run).not.toHaveBeenCalled()
    expect(await (await ai(new Request('https://app.test/api/ai/status'), e)).json()).toEqual({ cloudflare: 'ready', claude: 'none', apple: 'ready' })
  })
  it('keeps what the small model read when it chokes on one group, and passes it over when it is not there', async () => {
    const long = (id: string, word: string): FactToRead => ({ id, text: `Thomas mag ${`${word} und `.repeat(300)}Kaffee`, writer: 'Anna', known: [] })
    const say = vi.fn(async (ask: { prompt: string }) => {
      if (ask.prompt.includes('Gift')) throw new Error('fm 1: The model\'s safety guardrails were triggered')
      return '1. [Thomas|person] [mag|like] Tee'
    })
    const some = await ai(post('facts', JSON.stringify({ items: [long('a', 'Gift'), long('b', 'Tee')] })), { ...env(), APPLE: { state: async () => 'ready', say } } as AiEnv)
    expect(((await some.json()) as { facts: { id: string }[] }).facts.map((f) => f.id)).toEqual(['b'])
    // nobody agreed to its terms yet: the next one answers, and the app is told why
    const e = { ...env(() => chat(answer)), APPLE: { state: async () => 'license', say } } as AiEnv
    const res = await ai(post('facts', JSON.stringify({ items })), e)
    expect(((await res.json()) as { facts: { by: string }[] }).facts[0].by).toBe('Cloudflare gemma-4-26b-a4b-it')
    expect(say).toHaveBeenCalledTimes(2)
    expect(((await (await ai(new Request('https://app.test/api/ai/status'), e)).json()) as { apple: string }).apple).toBe('license')
    const plain = await ai(post('plain', JSON.stringify({ provider: 'apple', system: '', prompt: 'Hallo' })), e)
    expect([plain.status, await plain.json()]).toEqual([502, { reason: 'unavailable', message: 'Run "sudo fm license" in the Terminal of the Mac once' }])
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
  /** Stands in for /usr/bin/fm: writes down how it was called and answers as the real one is documented to (`man fm`). */
  const FAKE = `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_LOG"
if [ "$FAKE_FM" = license ]; then printf '\\033[38;2;255;107;128mYOU HAVE NOT AGREED\\033[0m\\n' >&2; exit 69; fi
case "$1" in
  models) printf '\\033[32m✓\\033[0m system (AFM 3 Core)\\n✗ pcc  Using Private Cloud Compute requires an iCloud account.\\n';;
  respond)
    asked=$(cat)
    for a in "$@"; do case "$a" in
      --image=*) [ -f "\${a#--image=}" ] || exit 3;;
      --schema=*) if [ "$FAKE_FM" = noschema ]; then echo 'Could not read the schema' >&2; exit 1; fi; printf '\\033[0m{"tags":["Hund"]}\\n'; exit 0;;
    esac; done
    printf 'heard: %s\\n' "$asked";;
esac
`
  let dir = ''
  const fake = () => {
    dir = mkdtempSync(join(tmpdir(), 'fm-'))
    writeFileSync(join(dir, 'fm'), FAKE)
    chmodSync(join(dir, 'fm'), 0o755)
    vi.stubEnv('FAKE_LOG', join(dir, 'log'))
    return appleModel(join(dir, 'fm'))!
  }
  const calls = () => readFileSync(join(dir, 'log'), 'utf8').trim().split('\n')
  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(dir, { recursive: true, force: true })
  })

  it('is not there without the program', () => {
    expect(appleModel('/nowhere/fm')).toBeUndefined()
  })
  it('gets the question over stdin, never among its arguments', async () => {
    const model = fake()
    expect(await model.state()).toBe('ready')
    expect(await model.say({ system: 'Antworte kurz.', prompt: 'Wer ist Anna?', rewrites: true })).toBe('heard: Wer ist Anna?')
    expect(calls()).toEqual(['models', 'respond --no-stream --greedy --instructions=Antworte kurz. --guardrails=permissive-content-transformations'])
  })
  it('says when nobody agreed to the terms yet', async () => {
    vi.stubEnv('FAKE_FM', 'license')
    const model = fake()
    expect(await model.state()).toBe('license')
    await expect(model.say({ system: '', prompt: 'x' })).rejects.toThrow('fm 69: YOU HAVE NOT AGREED')
  })
  it('fills in a form, and asks in words when it does not take the form', async () => {
    const model = fake(), schema = { type: 'object', properties: { tags: { type: 'array' } } }
    expect(await model.say({ system: 'Bilder', prompt: 'x', schema })).toBe('{"tags":["Hund"]}')
    vi.stubEnv('FAKE_FM', 'noschema')
    expect(await model.say({ system: 'Bilder', prompt: 'Was ist das?', schema })).toBe('heard: Was ist das?')
    expect(calls().at(-1)).toBe(`respond --no-stream --greedy --instructions=Bilder\n\nAnswer with JSON only, exactly of this form:\n${JSON.stringify(schema)}`.split('\n').at(-1))
  })
  it('gives it a picture as a file that is gone afterwards, one question after the other', async () => {
    const model = fake()
    const both = await Promise.all([model.say({ system: '', prompt: 'a', picture: { mime: 'image/png', base64: 'AAAA' } }), model.say({ system: '', prompt: 'b' })])
    expect(both).toEqual(['heard: a', 'heard: b'])
    const [, file] = /--image=(\S+)/.exec(calls()[0]) ?? []
    expect([file.endsWith('picture.png'), existsSync(file)]).toEqual([true, false])
    await expect(model.say({ system: '', prompt: 'a', picture: { mime: 'image/heic', base64: 'AAAA' } })).rejects.toThrow('Not a picture')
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
