import { describe, expect, it, vi } from 'vitest'
import { lineOf, nearest, nearestFirst } from '@/model/onScreen'

const list = (...ids: string[]) => ids.map((id) => ({ id }))
const near = (by: Record<string, number>) => (id: string) => by[id] ?? 0

describe('what is on screen comes first', () => {
  it('finds the closest, and the first of several as close', () => {
    expect(nearest(list('a', 'b', 'c', 'd'), near({ b: 1, c: 2, d: 2 }))?.id).toBe('c')
    expect(nearest(list('a', 'b'), near({}))?.id).toBe('a')
    expect(nearest([], near({}))).toBeUndefined()
  })
  it('keeps the order of all that are as close', () => {
    expect(nearestFirst(list('a', 'b', 'c', 'd'), near({ c: 2, d: 1 })).map((x) => x.id)).toEqual(['c', 'd', 'a', 'b'])
  })
})

describe('a line', () => {
  /** each goes on until it is told to end */
  const held = () => {
    const began: string[] = [], ends = new Map<string, () => void>()
    return { began, end: (id: string) => ends.get(id)!(), what: (id: string) => () => (began.push(id), new Promise<void>((done) => void ends.set(id, done))) }
  }
  it('takes what was scrolled to before what waits longer, as it is when there is room', async () => {
    const by: Record<string, number> = {}, line = lineOf(1, Infinity, () => near(by)), h = held()
    for (const id of ['a', 'b', 'c']) void line.add(id, h.what(id))
    expect(h.began).toEqual(['a'])
    by.c = 2
    h.end('a')
    await vi.waitFor(() => expect(h.began).toEqual(['a', 'c']))
    h.end('c')
    await vi.waitFor(() => expect(h.began).toEqual(['a', 'c', 'b']))
    h.end('b')
    await vi.waitFor(() => expect(line.busy()).toBe(false))
  })
  it('goes on after one that failed, and past one that hangs', async () => {
    const line = lineOf(1, 20, () => near({}))
    await expect(line.add('a', () => Promise.reject(new Error('gone')))).rejects.toThrow('gone')
    void line.add('b', () => new Promise(() => {}))
    expect(await line.add('c', async () => 'there')).toBe('there')
  })
})
