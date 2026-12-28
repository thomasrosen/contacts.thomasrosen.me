import { describe, expect, it } from 'vitest'
import type { Kept } from '@/browser/files'
import { goingFrom, idIn } from '@/browser/keep'

/** long after anything was shown */
const NOW = 1e9
const kept = (key: string, seen = 0, size = 10): Kept => ({ key, size, seen })
const goes = (all: Kept[], goal: number, { opened = {}, waits = [], laid = [] }: { opened?: Record<string, number>; waits?: string[]; laid?: string[] } = {}) =>
  goingFrom(all, goal, NOW, (id) => (opened[id] ? { n: opened[id], at: NOW } : undefined), { waits: (id) => waits.includes(id), laid: (id) => laid.includes(id) }).map((f) => idIn(f.key))

describe('files in this browser', () => {
  it('says whose each is', () => expect(['preview/400/a', 'made/full/b/90', 'stream/c', 'd'].map(idIn)).toEqual(['a', 'b', 'c', 'd']))

  it('all stay below the limit', () => expect(goes([kept('preview/400/a'), kept('b')], 20)).toEqual([]))

  it('what was shown longest ago goes first', () => expect(goes([kept('preview/400/a', 5), kept('preview/1600/b', 1), kept('c', 2), kept('d', 3)], 22)).toEqual(['b', 'c']))

  it('what was opened most stays, documents like photos, also if others were shown later', () => {
    const all = [kept('photo'), kept('pdf'), kept('preview/400/shown', 9)], opened = { pdf: 5, photo: 2 }
    expect(goes(all, 22, { opened })).toEqual(['shown'])
    expect(goes(all, 11, { opened })).toEqual(['shown', 'photo'])
  })

  it('tiny previews, laid maps and what is not sent yet stay, however small the limit', () => {
    expect(goes([kept('preview/64/a'), kept('b'), kept('preview/1600/new'), kept('made/full/b'), kept('c')], 0, { waits: ['new'], laid: ['b'] })).toEqual(['c'])
  })
})
