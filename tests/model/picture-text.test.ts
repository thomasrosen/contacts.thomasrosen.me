import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { filteredMedia, searchMedia } from '@/model/mediaFilter'
import { EMPTY_FILTER } from '@/model/filter'
import type { Media, MediaProps } from '@/model/media'
import { labelId, labelsOn } from '@/model/mediaLabels'
import type { Line } from '@/model/ocr'
import { ensurePlaceCategories } from '@/model/places'
import { isShot } from '@/model/screenshots'
import { tokenFor } from '@/model/search'
import { onceEach } from '@/model/videoText'

const line = (text: string, y = 10): Line => ({ text, at: [10, y, 50, 5] })

test('a text in a video is kept once, for as long as it is seen', () => {
  const parts = onceEach([{ at: 0, lines: [line('Willkommen')] }, { at: 2, lines: [line('Willkomnen'), line('Berlin', 40)] }, { at: 4, lines: [line('Willkommen', 20)] }, { at: 6, lines: [] }, { at: 8, lines: [line('Ende')] }], 9)
  expect(parts.map((p) => [p.text, p.start, p.end, p.at?.[1]])).toEqual([['Willkommen', 0, 6, 10], ['Berlin', 2, 4, 40], ['Ende', 8, 9, 10]])
})

test('what comes back much later is there twice, and two alike on one picture are two', () => {
  expect(onceEach([0, 2, 4, 6, 8].map((at) => ({ at, lines: at === 0 || at === 8 ? [line('Pause')] : [] })), 10).map((p) => p.start)).toEqual([0, 8])
  expect(onceEach([{ at: 0, lines: [line('Taxi'), line('Taxi', 50)] }, { at: 2, lines: [line('Taxi'), line('Taxi', 50)] }], 4)).toHaveLength(2)
  // short ones are the same only when they are
  expect(onceEach([{ at: 0, lines: [line('101')] }, { at: 2, lines: [line('102')] }], 4)).toHaveLength(2)
})

const doc = new Y.Doc()
ensurePlaceCategories(doc)
let n = 0
const photo = (name: string, more: Partial<Media> = {}, props: MediaProps = {}): Media => ({ id: `m${n++}`, seq: 1, name, mime: 'image/png', size: 1, hash: 'x', w: 1000, h: 1000, ready: true, preview: 'ok', props, links: [], createdAt: 0, createdBy: '', updatedAt: 0, updatedBy: '', ...more })

test('screenshots are known by name, by size and by what the file says', () => {
  for (const name of ['Bildschirmfoto 2026-12-24 um 18.30.12.png', 'Screenshot_20261224-183012.jpg', 'Screen Shot 2020-01-01.png', "Capture d'écran.png", 'Capture d’écran 2026.png', '截屏2026.png']) expect(isShot(photo(name)), name).toBe(true)
  expect(isShot(photo('IMG_1234.PNG', { w: 1179, h: 2556 }))).toBe(true)
  expect(isShot(photo('IMG_1234.PNG', { w: 2556, h: 1179 }))).toBe(true)
  expect(isShot(photo('a.jpg', {}, { shot: true }))).toBe(true)
  expect(isShot(photo('IMG_1234.PNG', { w: 1200, h: 900 }))).toBe(false)
  expect(isShot(photo('IMG_1234.jpg', { mime: 'image/jpeg', w: 1536, h: 2048 }))).toBe(false)
  // somebody photographed it
  expect(isShot(photo('Screenshot.jpg', {}, { camera: { model: 'iPhone 17' } }))).toBe(false)
})

test('they have a label that can be taken off, and can be left out', () => {
  const shot = photo('Bildschirmfoto 1.png'), other = photo('Strand.jpg'), off = photo('Bildschirmfoto 2.png', {}, { labelsOff: [labelId('screenshot')] }), all = [shot, other, off]
  expect(labelsOn(doc, shot).map((l) => l.name)).toEqual(['Screenshot'])
  expect(labelsOn(doc, off)).toEqual([])
  expect(filteredMedia(doc, { ...EMPTY_FILTER, tokens: [tokenFor(doc, { not: { key: 'label', values: ['Screenshot'] } })] }, all)).toEqual([other, off])
  expect(searchMedia(doc, all, 'ohne #Screenshot')).toEqual([other, off])
  expect(searchMedia(doc, all, '#Screenshot')).toEqual([shot])
})
