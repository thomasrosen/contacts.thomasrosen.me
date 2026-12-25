import { expect, test } from 'vitest'
import type { Media, MediaProps } from '@/model/media'
import { alike, hasWord, shows, wordsFor, wordsOn } from '@/model/photoLook'

let n = 0
const photo = (props: MediaProps): Media => ({ id: `m${n++}`, seq: 1, name: 'a.jpg', mime: 'image/jpeg', size: 1, hash: 'x', ready: true, preview: 'ok', props, links: [], createdAt: 0, createdBy: '', updatedAt: 0, updatedBy: '' })
const seen = (words: string[], more = {}) => photo({ seen: { words, inside: false, print: '', ...more } })

test('photos are found by a word, its synonyms, wider words and other endings', () => {
  const dog = seen(['Hund'])
  for (const w of ['hund', 'hunde', 'welpe', 'tier', 'tiere', 'haus', 'draussen']) expect(shows(dog, w), w).toBe(w !== 'haus')
  expect(hasWord(dog, 'Tier')).toBe(true)
  expect(hasWord(dog, 'Katze')).toBe(false)
})

test('a whole word means just that', () => {
  expect(shows(seen(['Eisbär']), 'eis')).toBe(false)
  expect(shows(seen(['Eisbär']), 'eisb')).toBe(true)
})

test('what somebody took away stays away, three heads are a group', () => {
  expect(wordsOn(seen(['Hund', 'Katze'], { off: ['Hund'] }))).toEqual(['Katze', 'Draußen'])
  const heads = [1, 2, 3].map((x) => ({ t: 'circle' as const, x: x * 20, y: 50, r: 5 }))
  expect(wordsOn(photo({ faces: heads }))).toEqual(['Gruppenfoto'])
})

test('suggests wider words too, the ones that fit what was typed first', () => {
  expect(wordsFor('Tie', [seen(['Hund']), seen(['Katze']), seen(['Hund'])])).toEqual(['Tier', 'Hund', 'Katze'])
})

test('likeness counts equal bits', () => {
  expect(alike(btoa('\x00\xff'), btoa('\x00\xff'))).toBe(1)
  expect(alike(btoa('\x00\xff'), btoa('\x0f\xff'))).toBe(0.75)
})
