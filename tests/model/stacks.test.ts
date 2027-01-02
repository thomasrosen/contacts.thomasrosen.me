import { expect, test } from 'vitest'
import { burstOf } from '@/model/burst'
import type { Likes, Stacks } from '@/model/mediaFar'
import type { Media, MediaCreate, MediaProps } from '@/model/media'
import type { Corners } from '@/model/paperFit'
import { dateHint, joinPatches, partPatches, stacksOf } from '@/model/stacks'
import { printOf } from '@/model/photoPrint'
import { memoryLibrary } from './library'

/* Photos that look like one stack, and similar ones (src/server/mediaStacks.ts). */

/** `bits` of these are the other way round than in the picture `from`. */
function print(from: number, bits: number, bytes: number) {
  let n = from * 2654435761
  const out = Uint8Array.from({ length: bytes }, () => ((n = Math.imul(n ^ (n >>> 15), 2246822519) + 0x9e3779b9) >>> 13) & 255)
  for (let i = 0; i < bits; i++) out[((i * 37) % (bytes * 8)) >> 3] ^= 1 << (((i * 37) % (bytes * 8)) & 7)
  return btoa(String.fromCharCode(...out))
}
const looks = (picture: number, off = 0) => ({ dhash: print(picture, off, 32), seen: { print: print(picture + 1000, off, 48) } })
const taken = (value: string) => ({ dates: [{ id: 'd', label: 'Aufgenommen', value }] })
const hash = (n: number) => String(n).padStart(64, '0')

function book() {
  const { ask, library } = memoryLibrary()
  const add = async (id: string, props: MediaProps, more: Partial<MediaCreate> = {}) => {
    const res = await ask('POST', `/media/${id}`, JSON.stringify({ by: 'me', at: 1000, name: `${id}.jpg`, mime: 'image/jpeg', size: 4, hash: hash(id.charCodeAt(id.length - 1) * 100 + id.length), w: 40, h: 30, links: [], props, ...more } satisfies MediaCreate))
    return ((await res.json()) as { entry: Media }).entry
  }
  const post = async <T,>(path: string, q: unknown) => (await (await ask('POST', path, JSON.stringify(q))).json()) as T
  const stacks = async (front: string[] = []) => {
    for (;;) {
      const s = await post<Stacks>('/media/find/stacks', { front })
      if (!s.left) return { ...s, stacks: s.stacks!.sort() }
      await new Promise((r) => setTimeout(r, 5))
    }
  }
  const patch = async (all: [string, unknown][]) => {
    for (const [id, p] of all) await ask('PATCH', `/media/${id}`, JSON.stringify(p))
  }
  return { ask, library, add, post, stacks, patch }
}

test('the same picture is one stack wherever it lies, tries only within two minutes', async () => {
  const { add, stacks } = book()
  await add('ph0toraw', { ...looks(1), ...taken('2020-01-01T10:00') })
  await add('ph0tojpg', { ...looks(1, 6), ...taken('2024-05-05T10:00') })
  await add('ph0tose1', { ...looks(2), dhash: print(20, 0, 32), ...taken('2021-01-01T10:00') })
  await add('ph0tose2', { ...looks(2, 20), dhash: print(21, 0, 32), ...taken('2021-01-01T10:01') })
  await add('ph0tolat', { ...looks(2, 20), dhash: print(22, 0, 32), ...taken('2021-01-01T14:00') })
  await add('ph0toels', { ...looks(3), ...taken('2021-01-01T10:00') })
  expect((await stacks()).stacks.map((s) => [...s].sort())).toEqual([['ph0tojpg', 'ph0toraw'], ['ph0tose1', 'ph0tose2']])
})

test('a series of the camera is one stack', async () => {
  const { add, stacks } = book()
  await add('ph0toaaa', { ...looks(1), burst: 'x' })
  await add('ph0tobbb', { ...looks(2), burst: 'x' })
  await add('ph0toccc', { ...looks(3), burst: 'y' })
  expect((await stacks()).stacks).toEqual([['ph0toaaa', 'ph0tobbb']])
})

test('photos of one sheet of paper are one stack', async () => {
  const { add, stacks, patch } = book(), piece = (...all: string[]) => ({ all, corners: [[0, 0], [100, 0], [100, 100], [0, 100]] as Corners, ratio: 1, box: [0, 0, 1, 1] as [number, number, number, number], line: 0.1, auto: true as const })
  await add('ph0toaaa', { ...looks(1), piece: piece('ph0toaaa', 'ph0tobbb') })
  await add('ph0tobbb', { ...looks(2), piece: piece('ph0toaaa', 'ph0tobbb') })
  await add('ph0toccc', looks(3))
  expect((await stacks()).stacks.map((s) => [...s].sort())).toEqual([['ph0toaaa', 'ph0tobbb']])
  await patch([['ph0toaaa', { by: 'me', props: { piece: null } }], ['ph0tobbb', { by: 'me', props: { piece: null } }]])
  expect((await stacks()).stacks).toEqual([])
})

test('labels that count decide which one lies on top, then how much is known, then the newest', async () => {
  const { add, stacks, patch } = book()
  await add('ph0toaaa', { ...looks(1), ...taken('2020-01-01T10:00') })
  await add('ph0tobbb', { ...looks(1, 1), ...taken('2020-01-01T10:01') })
  await add('ph0toccc', { ...looks(1, 2), ...taken('2020-01-01T10:00') }, { links: [{ id: 'l1', thing: 'anna' }] })
  expect((await stacks()).stacks).toEqual([['ph0toccc', 'ph0tobbb', 'ph0toaaa']])
  await patch([['ph0toaaa', { by: 'me', props: { labels: ['nice'] } }]])
  expect((await stacks()).stacks[0][0]).toBe('ph0toccc')
  expect((await stacks(['nice'])).stacks[0][0]).toBe('ph0toaaa')
})

test('what somebody says counts more than looks, and can be taken back', async () => {
  const { add, stacks, patch, library } = book()
  await add('ph0toaaa', looks(1))
  await add('ph0tobbb', looks(1, 1))
  await add('ph0toccc', looks(5))
  const get = (id: string) => library.entry(id)!
  await patch(partPatches('me', get('ph0tobbb'), [get('ph0toaaa')]))
  expect((await stacks()).stacks).toEqual([])
  await patch(joinPatches('me', [get('ph0toaaa'), get('ph0tobbb'), get('ph0toccc')]))
  expect((await stacks()).stacks[0]).toHaveLength(3)
  await patch([['ph0toccc', { by: 'me', deleted: true }]])
  expect((await stacks()).stacks[0]).toHaveLength(2)
})

test('an unchanged answer is not sent again', async () => {
  const { add, stacks, post } = book()
  await add('ph0toaaa', looks(1))
  await add('ph0tobbb', looks(1, 1))
  const { of } = await stacks()
  expect(await post('/media/find/stacks', { front: [], known: of })).toEqual({ of, left: 0 })
})

test('a chain of photos does not become one stack', () => {
  expect(Math.max(...stacksOf([['a', 'b', 0.9], ['b', 'c', 0.89], ['c', 'd', 0.88], ['d', 'e', 0.87]]).map((s) => s.length))).toBe(3)
  expect(stacksOf([['a', 'b', 9], ['b', 'c', 9], ['a', 'c', -1]])).toEqual([['a', 'b']])
})

test('the same picture with the date of the camera is suggested, a refused one never again', async () => {
  const { add } = book()
  const right = await add('ph0toaaa', { ...looks(1), ...taken('2019-07-01T10:00'), camera: { model: 'X' } }), copy = await add('ph0tobbb', { ...looks(1, 2), ...taken('2024-01-01T12:00') })
  expect(dateHint(copy, [right, copy])?.photo.id).toBe('ph0toaaa')
  expect(dateHint(right, [right, copy])).toBeUndefined()
  expect(dateHint({ ...copy, props: { ...copy.props, notWhen: ['ph0toaaa'] } }, [right])).toBeUndefined()
})

test('rare things in common count more than frequent ones, the look too', async () => {
  const { add, post } = book()
  for (let i = 0; i < 40; i++) await add(`ph0to${10 + i}x`, { ...looks(100 + i), labels: ['outside'] }, { hash: hash(5000 + i) })
  await add('ph0toaaa', { ...looks(1), labels: ['outside'] }, { links: [{ id: 'a1', thing: 'anna' }, { id: 'a2', thing: 'ben' }], hash: hash(1) })
  await add('ph0tobot', { ...looks(2) }, { links: [{ id: 'b1', thing: 'anna' }, { id: 'b2', thing: 'ben' }], hash: hash(2) })
  await add('ph0toone', { ...looks(3) }, { links: [{ id: 'c1', thing: 'anna' }], hash: hash(3) })
  await add('ph0toloo', { ...looks(1, 60) }, { hash: hash(4) })
  const { similar: found } = await post<Likes>('/media/find/similar', { id: 'ph0toaaa' })
  expect(found).toContain('ph0toloo')
  expect(found.indexOf('ph0tobot')).toBeLessThan(found.indexOf('ph0toone') < 0 ? 99 : found.indexOf('ph0toone'))
  expect(found.some((id) => id.endsWith('x'))).toBe(false)
  // a picture that is not in the library
  const file = { hash: hash(9), w: 40, h: 30, props: looks(1, 3) }
  expect((await post<Likes>('/media/find/similar', { file, like: { print: file.props.seen.print, tags: [] } })).stack).toEqual(['ph0toaaa'])
  expect((await post<Likes>('/media/find/similar', { like: { print: looks(1).seen.print, tags: [] } })).similar[0]).toBe('ph0toaaa')
})

test('light and colours change a fingerprint little, an even picture has none', () => {
  const px = (f: (x: number, y: number) => number) => Array.from({ length: 17 * 16 * 4 }, (_, i) => f((i >> 2) % 17, Math.floor((i >> 2) / 17)))
  const wave = (x: number, y: number) => 128 + 60 * Math.sin(x * 1.7 + y * 0.9)
  expect(printOf(px((x, y) => wave(x, y) * 0.7 + 20))).toBe(printOf(px(wave)))
  expect(printOf(px(() => 90))).toBe('-')
})

test('an original that got lost comes back with the same file, whatever it is called now', async () => {
  const { ask, library } = memoryLibrary(), data = new TextEncoder().encode('abcd'), sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', data))].map((x) => x.toString(16).padStart(2, '0')).join('')
  const add = async (id: string, name: string) => ((await (await ask('POST', `/media/${id}`, JSON.stringify({ by: 'me', at: 1, name, mime: 'application/pdf', size: 4, hash: sum, props: {}, links: [] }))).json()) as { entry: Media }).entry
  await add('ph0toaaa', 'Vertrag.pdf')
  library.homes.meet({ id: 'disk', name: 'Archiv', kind: 'archive' })
  library.homes.held('disk', [{ id: 'ph0toaaa', hash: sum, size: 4 }])
  const put = () => ask('PUT', '/media/ph0toaaa/file', data, { 'content-length': '4' })
  // the archive has it: nothing to do
  await put()
  expect(library.entry('ph0toaaa')).toMatchObject({ ready: true, away: true })
  library.homes.gone('disk', ['ph0toaaa'])
  expect((await add('ph0tobbb', 'Scan 7.pdf')).id).toBe('ph0toaaa')
  await put()
  expect(library.entry('ph0toaaa')!.away).toBeUndefined()
  expect(await (await ask('GET', '/media/ph0toaaa/original')).text()).toBe('abcd')
})

test('the number of a series is found in what an iPhone writes down', () => {
  const id = '1B2C3D4E-0000-4000-8000-ABCDEF012345', head = [...'Apple iOS\0'].map((c) => c.charCodeAt(0)), entry = (tag: number, kind: number, n: number, v: number) => [tag >> 8, tag & 255, 0, kind, 0, 0, 0, n, 0, 0, 0, v]
  const list = [...entry(1, 9, 1, 14), ...entry(11, 2, id.length + 1, 44)], note = Uint8Array.from([...head, 0, 1, 77, 77, 0, 2, ...list, 0, 0, 0, 0, ...[...id].map((c) => c.charCodeAt(0)), 0])
  expect(burstOf(note)).toBe(id)
  expect(burstOf(note.slice(0, 50))).toBeUndefined()
  expect(burstOf(Uint8Array.from([1, 2, 3]))).toBeUndefined()
})
