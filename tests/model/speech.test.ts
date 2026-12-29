import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { Ears, speechModels, unpack } from '../../src/archive/speech'
import { wordsOf } from '../../src/archive/speechChild'
import { wav } from '../../src/model/aiSound'
import { timedParts, timesIn, wordAt, wordTimes } from '../../src/model/spoken'
import { ai, soundOf, type AiEnv } from '../../src/server/ai'

const say = (text: string, from = 0, each = 0.4) => text.split(' ').map((word, i) => ({ word, start: from + i * each, end: from + i * each + 0.3 }))

describe('a model on the computer of the server', () => {
  const sound = wav(Float32Array.from({ length: 1600 }, (_, i) => Math.sin(i / 5) / 2))
  const heard = { by: 'Modell', words: say('Guten Tag. Wie geht es?') }
  const env = (own?: object, run = vi.fn(async () => ({ segments: [{ text: ' Aus der Cloud.', start: 0, end: 1 }] }))) => ({ AI: { run }, SPEECH: own }) as unknown as AiEnv & { AI: { run: typeof run } }
  const ask = async (e: AiEnv, body: BodyInit = sound, type = 'audio/wav') => (await ai(new Request('https://app.test/api/ai/audio?language=de-DE', { method: 'POST', body, headers: { 'content-type': type } }), e)).json()

  it('listens first, and the cloud hears nothing of it', async () => {
    const hear = vi.fn(async (_: ArrayBuffer, _language?: string) => heard), e = env({ ready: () => true, hear })
    expect(await ask(e)).toMatchObject({ by: 'Modell', language: 'de', words: heard.words, parts: [{ text: 'Guten Tag.', start: 0, end: 0.7 }, { text: 'Wie geht es?', start: 0.8 }] })
    expect([hear.mock.calls[0][0].byteLength, hear.mock.calls[0][1]]).toEqual([3200, 'de'])
    expect(e.AI.run).not.toHaveBeenCalled()
  })
  it('leaves it to the cloud while it is not there, or fails', async () => {
    const parts = [{ text: 'Aus der Cloud.', start: 0, end: 1 }]
    expect((await ask(env({ ready: () => false }))).parts).toEqual(parts)
    expect((await ask(env({ ready: () => true, hear: async () => Promise.reject(new Error('It ended')) }))).parts).toEqual(parts)
    expect((await ask(env({ ready: () => true, hear: vi.fn() }), 'other', 'audio/mp4')).parts).toEqual(parts)
  })
  it('says whether it can listen', async () => {
    const status = async (e: AiEnv) => ((await (await ai(new Request('https://app.test/api/ai/status'), e)).json()) as { speech: string }).speech
    expect([await status(env()), await status(env({ ready: () => false })), await status(env({ ready: () => true }))]).toEqual(['none', 'none', 'ready'])
  })
  it('says whether models can run there, and loads and deletes them', async () => {
    const at = async (e: AiEnv, body?: object) => {
      const res = await ai(new Request(`https://app.test/api/ai/${body ? 'models' : 'status'}`, body ? { method: 'POST', body: JSON.stringify(body) } : {}), e)
      return [res.status, await res.json()]
    }
    // at Cloudflare
    expect(await at(env())).toMatchObject([200, { runs: false, models: [] }])
    expect((await at(env(), { load: 'parakeet' }))[0]).toBe(503)
    const models = [{ id: 'parakeet', name: 'Parakeet', job: 'speech', bytes: 5, state: 'none' }], load = vi.fn(async () => {}), remove = vi.fn(async () => {})
    const home = { ...env(), MODELS: { list: () => models, load, remove } } as unknown as AiEnv
    expect(await at(home)).toMatchObject([200, { runs: true, models }])
    expect((await at(home, { load: 'parakeet' }))[0]).toBe(200)
    expect((await at(home, { remove: 'parakeet' }))[0]).toBe(200)
    expect((await at(home, { load: '../other' }))[0]).toBe(400)
    expect([load.mock.calls, remove.mock.calls]).toEqual([[['parakeet']], [['parakeet']]])
  })
  it.runIf(speechModels().length)('changes the model while it runs', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ears-')), [{ id }] = speechModels(), kept: unknown[] = []
    vi.stubGlobal('fetch', async () => Promise.reject(new Error('no internet')))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const ears = new Ears(dir, undefined, () => {}, (m) => kept.push(m)), state = () => ears.list().find((m) => m.id === id)?.state
    expect([ears.ready(), state()]).toEqual([false, 'none'])
    await expect(ears.hear(new ArrayBuffer(2))).rejects.toThrow()
    await ears.load(id)
    await vi.waitFor(() => expect(state()).toBe('failed'))
    // once more: tried again, not chosen again
    await ears.load(id)
    expect(existsSync(join(dir, id))).toBe(true)
    await ears.remove('other')
    await ears.remove(id)
    expect([state(), existsSync(join(dir, id)), kept]).toEqual(['none', false, [id, undefined]])
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
    rmSync(dir, { recursive: true })
  })
  it('takes only the sound the app makes', async () => {
    const file = await sound.arrayBuffer(), other = file.slice(0)
    new DataView(other).setUint32(24, 44_100, true)
    expect([soundOf(file)?.byteLength, soundOf(other), soundOf(new ArrayBuffer(3))]).toEqual([3200, undefined, undefined])
  })
  it('unpacks what npm packs', () => {
    const dir = mkdtempSync(join(tmpdir(), 'npm-'))
    writeFileSync(join(dir, 'a.node'), 'x'.repeat(700))
    writeFileSync(join(dir, 'b.txt'), 'b')
    execFileSync('tar', ['czf', join(dir, 'all.tgz'), '--format', 'ustar', '-C', dir, 'a.node', 'b.txt'])
    const files = [...unpack(readFileSync(join(dir, 'all.tgz')))].map(([name, data]) => [name, data.length])
    rmSync(dir, { recursive: true })
    expect(files).toEqual([['a.node', 700], ['b.txt', 1]])
  })
  it('puts pieces of words together', () => {
    const t = (text: string, start: number) => ({ text, start, end: start + 0.1 })
    expect(wordsOf([t(' Milch', 0), t('straße', 0.2), t(',', 0.9), t(' ja', 1)])).toEqual([{ word: 'Milchstraße,', start: 0, end: 0.2 + 0.1 }, { word: 'ja', start: 1, end: 1.1 }])
  })
})

describe('reading along', () => {
  it('keeps the time of every word', () => {
    const parts = timedParts(say('Guten Tag. Wie geht es?', 2))
    expect(parts).toEqual([{ text: 'Guten Tag.', start: 2, end: 2.7, words: [0, 40] }, { text: 'Wie geht es?', start: 2.8, end: 3.9, words: [0, 40, 80] }])
    expect(timesIn(parts).map((w) => [w.word, Math.round(w.start * 10) / 10])).toEqual([['guten', 2], ['tag', 2.4], ['wie', 2.8], ['geht', 3.2], ['es', 3.6]])
  })
  const heard = timesIn(timedParts(say('damals gab es hier noch kein Licht und keine Straße')))
  const times = (text: string) => wordTimes(text.split(' '), heard).map((t) => Math.round(t * 10) / 10)
  it('finds them in a text somebody corrected', () => {
    expect(times('Damals gab es hier noch kein Licht – und keine Straßen.')).toEqual([0, 0.4, 0.8, 1.2, 1.6, 2, 2.4, 2.6, 2.8, 3.2, 3.5])
    expect(times('Also: damals gab es noch kein elektrisches Licht')).toEqual([0, 0, 0.4, 0.8, 1.6, 2, 2.2, 2.4])
  })
  it('marks nothing in another text', () => {
    expect(times('Das hat jemand ganz neu geschrieben, und zwar hier')).toEqual([])
    expect(times('')).toEqual([])
  })
  it('knows the word of a moment', () => {
    expect([wordAt([1, 2, 3], 0.5), wordAt([1, 2, 3], 1.97), wordAt([1, 2, 3], 9), wordAt([], 1)]).toEqual([-1, 1, 2, -1])
  })
})
