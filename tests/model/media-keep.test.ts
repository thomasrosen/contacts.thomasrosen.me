import { describe, expect, it } from 'vitest'
import { BIG_CACHE, CACHE, SHEET_CACHE, whatGoes, type Kept } from '@/model/mediaKeep'

const kept = (id: string, size = 10, px = '400', cache = CACHE): Kept => ({ key: `https://x/media-cache/${px}/${id}`, cache, size })
const ids = (list: Kept[]) => list.map((k) => k.key.split('/').pop())
const none = () => false

describe('pictures on this device', () => {
  it('all stay below the limit', () => expect(whatGoes([kept('a'), kept('b')], 20, () => 0, none)).toEqual([]))

  it('the oldest downloads go first, but not what was looked at', () => {
    const all = [kept('a'), kept('b', 10, '1600', BIG_CACHE), kept('c'), kept('d')]
    expect(ids(whatGoes(all, 22, (key) => (key.endsWith('/a') ? 1 : 0), none))).toEqual(['b', 'c'])
  })

  it('tiny previews, laid maps and what is not sent yet stay, however small the limit', () => {
    const all = [kept('a', 10, '64'), kept('b', 10, 'original', SHEET_CACHE), kept('new'), kept('c')]
    expect(ids(whatGoes(all, 0, () => 0, (id) => id === 'new'))).toEqual(['c'])
  })
})
