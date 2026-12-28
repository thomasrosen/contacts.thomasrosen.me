import { createHash } from 'node:crypto'
import { beforeEach, describe, expect, it } from 'vitest'
import { mayDrop, SERVERS } from '@/server/kinds'
import { openedAgain, whatGoes, worth, type Rank } from '@/server/keep'
import { pack, unpack } from '@/server/pack'
import { rangeOf } from '@/server/ports'
import { cutPixels } from '@/server/pixels'
import { memoryLibrary } from './library'

/* The parts of the server that are the same everywhere (src/server), without Cloudflare and without a browser. */

const ID = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222'
const bytes = (s: string) => new TextEncoder().encode(s)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

describe('who may delete an original', () => {
  it('an archive never', () => expect(mayDrop(SERVERS.archive, ['archive', 'relay', 'device'])).toBe(false))
  it('the cloud only when an archive has it', () => {
    expect(mayDrop(SERVERS.relay, ['relay', 'device'])).toBe(false)
    expect(mayDrop(SERVERS.relay, ['archive'])).toBe(true)
  })
  it('the browser when the cloud or an archive has it, another browser is not enough', () => {
    expect(mayDrop(SERVERS.device, [])).toBe(false)
    expect(mayDrop(SERVERS.device, ['device'])).toBe(false)
    expect(mayDrop(SERVERS.device, ['relay'])).toBe(true)
  })
  it('as many copies as the config says, but never none', () => {
    expect(mayDrop({ kind: 'relay', copies: 2 }, ['archive'])).toBe(false)
    expect(mayDrop({ kind: 'relay', copies: 2 }, ['archive', 'archive'])).toBe(true)
    expect(mayDrop({ kind: 'device', copies: 0 }, [])).toBe(false)
  })
})

describe('what is kept', () => {
  const file = (id: string, more: Partial<Rank> = {}) => ({ id, size: 10, stays: false, now: false, worth: 0, seen: 0, ...more })
  const gone = (all: ReturnType<typeof file>[], goal: number) => whatGoes(all, goal, (x) => x).map((x) => x.id)
  it('the most opened stay, then what was shown last', () => expect(gone([file('often', { worth: 9 }), file('old'), file('shown', { seen: 5 }), file('once', { worth: 1 })], 22)).toEqual(['old', 'shown']))
  it('what is nowhere else stays, however little room there is', () => expect(gone([file('new', { stays: true }), file('often', { worth: 9 })], 0)).toEqual(['often']))
  it('what is being looked at goes last', () => expect(gone([file('open', { now: true }), file('often', { worth: 9 })], 11)).toEqual(['often']))
  it('openings of long ago count less', () => {
    const now = Date.UTC(2026, 0, 1), day = 864e5
    let long = openedAgain(undefined, now - 720 * day)
    for (let i = 0; i < 9; i++) long = openedAgain(long, now - 720 * day)
    expect(long.n).toBe(10)
    expect(worth(long, now)).toBeLessThan(worth(openedAgain(undefined, now), now))
  })
})

describe('the library without Cloudflare', () => {
  let server: ReturnType<typeof memoryLibrary>
  beforeEach(() => void (server = memoryLibrary()))
  const entry = async (res: Response) => ((await res.json()) as { entry: { ready: boolean; preview: string; w?: number } }).entry
  const create = (id: string, text: string, name = 'See.jpg', mime = 'image/jpeg') => server.ask('POST', `/media/${id}`, JSON.stringify({ by: 'anna', at: 1, name, mime, size: text.length, hash: sha(text), props: {}, links: [] }))
  const send = (id: string, text: string) => server.ask('PUT', `/media/${id}/file`, text, { 'content-length': String(text.length) })
  const preview = (id: string, px: number, text: string) => server.ask('PUT', `/media/${id}/preview/${px}?w=30&h=20`, text, { 'content-type': 'image/webp' })

  it('previews may come before the file, and stay when it is there', async () => {
    await create(ID, 'original')
    for (const px of [64, 400, 1600]) await preview(ID, px, `klein ${px}`)
    expect(await entry(await send(ID, 'original'))).toMatchObject({ ready: true, preview: 'ok', w: 30 })
    expect(await (await server.ask('GET', `/media/${ID}/400`)).text()).toBe('klein 400')
  })
  it('without previews it asks the devices for them', async () => {
    await create(ID, 'original')
    expect(await entry(await send(ID, 'original'))).toMatchObject({ ready: true, preview: 'client' })
  })
  it('refuses a file that is not the one it was said to be', async () => {
    await create(ID, 'original')
    expect((await send(ID, 'falsches')).status).toBe(409)
    expect(server.files.has(ID)).toBe(false)
    expect(await entry(await send(ID, 'original'))).toMatchObject({ ready: true })
  })
  it('refuses a file in parts when one is missing', async () => {
    await create(ID, 'eins zwei')
    const part = (n: number, text: string) => server.ask('PUT', `/media/${ID}/parts/${n}`, text, { 'content-length': String(text.length) })
    await part(1, 'eins ')
    expect((await server.ask('POST', `/media/${ID}/parts`)).status).toBe(409)
    await part(1, 'eins ')
    await part(2, 'zwei')
    expect(await entry(await server.ask('POST', `/media/${ID}/parts`))).toMatchObject({ ready: true })
  })
  it('gives the previews of many at once', async () => {
    await create(ID, 'eins')
    await create(OTHER, 'zwei')
    for (const px of [64, 400, 1600]) await preview(ID, px, `klein ${px}`)
    const res = await server.ask('POST', '/media/previews?size=400', JSON.stringify([ID, OTHER]))
    expect(unpack(await res.arrayBuffer()).map((x) => [x.id, x.type, new TextDecoder().decode(x.data)])).toEqual([[ID, 'image/webp', 'klein 400']])
    expect((await server.ask('POST', '/media/previews?size=64', JSON.stringify(['../x']))).status).toBe(400)
    expect((await server.ask('POST', '/media/previews?size=1600', JSON.stringify([ID]))).status).toBe(400)
  })
  it('gives parts of a file', async () => {
    await create(ID, '0123456789')
    await send(ID, '0123456789')
    const part = async (range: string) => {
      const res = await server.ask('GET', `/media/${ID}/original`, undefined, { range })
      return [res.status, res.headers.get('content-range'), await res.text()]
    }
    expect(await part('bytes=2-4')).toEqual([206, 'bytes 2-4/10', '234'])
    expect(await part('bytes=7-')).toEqual([206, 'bytes 7-9/10', '789'])
    expect(await part('bytes=-2')).toEqual([206, 'bytes 8-9/10', '89'])
  })
})

it('reads what a range asks for', () => {
  expect([null, 'bytes=0-0', 'bytes=5-', 'bytes=-3', 'bytes=5-2', 'bytes=0-1,3-4'].map(rangeOf)).toEqual([undefined, { offset: 0, length: 1 }, { offset: 5 }, { suffix: 3 }, undefined, undefined])
})

it('packs small files into one', () => {
  const files = [{ id: 'a', type: 'image/webp', data: bytes('eins') }, { id: 'ü', type: 'image/jpeg', data: bytes('') }, { id: 'c', type: 'image/webp', data: bytes('drei') }]
  expect(unpack(pack(files).buffer)).toEqual(files)
})

it('cuts and turns a picture', () => {
  // two rows of three: 1 2 3 / 4 5 6
  const data = new Uint8ClampedArray([1, 2, 3, 4, 5, 6].flatMap((n) => [n, n, n, 255]))
  const red = (turn: number) => [...cutPixels({ width: 3, height: 2, data }, { x: 1, y: 0, side: 2 }, turn).data].filter((_, i) => i % 4 === 0)
  expect([0, 90, 180, 270].map(red)).toEqual([[2, 3, 5, 6], [5, 2, 6, 3], [6, 5, 3, 2], [3, 6, 2, 5]])
})
