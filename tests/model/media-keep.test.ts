import { describe, expect, it } from 'vitest'
import { BIG_CACHE, CACHE, FILE_CACHE, SHEET_CACHE, goingFrom, type Kept } from '@/model/mediaKeep'

const kept = (id: string, size = 10, px = '400', cache = CACHE): Kept => ({ key: `https://x/media-cache/${px}/${id}`, cache, size })
const ids = (list: Kept[]) => list.map((k) => k.key.split('/').pop())
const none = () => false, never = () => 0
/** long after anything was shown */
const NOW = 1e9
const goes = (all: Kept[], goal: number, { shown = never, opened = never, stays = none }: { shown?: (key: string) => number; opened?: (id: string) => number; stays?: (id: string, size: string) => boolean } = {}) => ids(goingFrom(all, goal, NOW, shown, opened, stays))

describe('pictures on this device', () => {
  it('all stay below the limit', () => expect(goes([kept('a'), kept('b')], 20)).toEqual([]))

  it('the oldest downloads go first, but not what was shown', () => {
    const all = [kept('a'), kept('b', 10, '1600', BIG_CACHE), kept('c'), kept('d')]
    expect(goes(all, 22, { shown: (key) => (key.endsWith('/a') ? 1 : 0) })).toEqual(['b', 'c'])
  })

  it('what was opened most stays, documents like photos, also if others were shown later', () => {
    const all = [kept('photo', 10, 'original', BIG_CACHE), kept('pdf', 10, 'file', FILE_CACHE), kept('shown')]
    const how = { opened: (id: string) => ({ pdf: 5, photo: 2 })[id] ?? 0, shown: (key: string) => (key.endsWith('/shown') ? 9 : 0) }
    expect(goes(all, 22, how)).toEqual(['shown'])
    expect(goes(all, 11, how)).toEqual(['shown', 'photo'])
  })

  it('tiny previews, laid maps and what is not sent yet stay, however small the limit', () => {
    const all = [kept('a', 10, '64'), kept('b', 10, 'original', SHEET_CACHE), kept('new'), kept('c')]
    expect(goes(all, 0, { stays: (id) => id === 'new' })).toEqual(['c'])
  })
})
