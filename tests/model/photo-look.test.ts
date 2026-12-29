import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { filteredMedia, searchMedia } from '@/model/mediaFilter'
import { EMPTY_FILTER, filteredIds } from '@/model/filter'
import { applyPatch, type Media, type MediaProps } from '@/model/media'
import { foundLabels, guideLabel, isReceipt, labelId, labelPatch, labelsOn, MODELS, unlabelPatch } from '@/model/mediaLabels'
import { createThing } from '@/model/ops'
import { colorName, colorNames, hasColor, mainColors, parseColor } from '@/model/photoColors'
import { alike } from '@/model/photoLook'
import { packVector, unpackVector } from '@/model/photoVector'
import { createOrgCategory, ensurePlaceCategories, guideLabelId, guideLabels, labelsFor, needsPlaceCategories, orgCategories, renameOrgCategory, setLabelGuide, setLabelUses } from '@/model/places'

const doc = new Y.Doc()
ensurePlaceCategories(doc)
let n = 0
const photo = (props: MediaProps, more: Partial<Media> = {}): Media => ({ id: `m${n++}`, seq: 1, name: 'a.jpg', mime: 'image/jpeg', size: 1, hash: 'x', w: 1000, h: 1000, ready: true, preview: 'ok', props, links: [], createdAt: 0, createdBy: '', updatedAt: 0, updatedBy: '', ...more })
const auto = (...keys: string[]) => keys.map((k) => ({ id: labelId(k), by: MODELS.look }))
const names = (m: Media) => labelsOn(doc, m).map((l) => l.name)
const heads = (...r: number[]) => r.map((x, i) => ({ t: 'circle' as const, x: 15 + i * 30, y: 50, r: x }))

test('one large head is a portrait, three are a group, a person marked by hand counts once', () => {
  expect(names(photo({ faces: heads(15) }))).toEqual(['Menschen', 'Porträt'])
  expect(names(photo({ faces: heads(4) }))).toEqual(['Menschen'])
  expect(names(photo({ faces: heads(5, 5, 5) }))).toEqual(['Menschen', 'Gruppenfoto'])
  expect(names(photo({ faces: heads(15) }, { links: [{ id: 'l', thing: 'x', shape: heads(15)[0] }] }))).toEqual(['Menschen', 'Porträt'])
  // a teddy bear
  expect(names(photo({ faces: heads(15), seen: { print: '', nobody: true } }))).toEqual([])
})

test('what was given or taken off by hand stays when the picture is looked at again', () => {
  let m = photo({ auto: auto('outside', 'night') })
  m = applyPatch(m, unlabelPatch(m, 'me', labelId('night')), 1)
  m = applyPatch(m, labelPatch(m, 'me', labelId('city')), 1)
  m = applyPatch(m, labelPatch(m, 'me', labelId('poster'), 'claude-opus'), 1)
  m = applyPatch(m, { by: 'me', props: { auto: foundLabels(m, [{ key: 'night', by: MODELS.look }, { key: 'nature', by: MODELS.look }]) } }, 1)
  expect(labelsOn(doc, m).map((l) => [l.name, l.by])).toEqual([['Natur', 'ViTamin-S'], ['Stadt', ''], ['Poster', 'claude-opus']])
  m = applyPatch(m, labelPatch(m, 'me', labelId('night')), 1)
  expect(names(m)).toContain('Nacht')
})

test('labels are only found for what they are meant for', () => {
  const id = createOrgCategory(doc, 'me', 'Urlaub', '', ['media'])
  expect(labelsFor(doc, 'org').some((l) => l.id === id)).toBe(false)
  expect(labelsFor(doc, 'org').some((l) => l.name === 'Cafés')).toBe(true)
  expect(names(photo({ auto: auto('outside', 'document') }, { name: 'a.pdf', mime: 'application/pdf' }))).toEqual(['Dokument'])
  setLabelUses(doc, 'me', id, [])
  expect(orgCategories(doc).find((l) => l.id === id)!.uses).toEqual([])
})

test('photos are found by label, in both languages, by other words for it and by colour', () => {
  const m = photo({ auto: auto('outside', 'receipt'), colors: [{ hex: '#ffcc00', share: 0.6 }] })
  const found = (q: string) => searchMedia(doc, [m], q).length === 1
  for (const q of ['draußen', 'outdoors', 'gelb', 'gelbe', 'yellow', 'beleg', '#ffcc00', 'FC0', '#fecb02', 'draußen gelb']) expect(found(q), q).toBe(true)
  for (const q of ['drinnen', 'rot', '#ff0000', 'draußen rot']) expect(found(q), q).toBe(false)
  const by = (...ids: string[]) => filteredMedia(doc, { ...EMPTY_FILTER, tokens: ids.map((k) => ({ k: 'orgCategory' as const, id: labelId(k) })) }, [m]).length
  expect([by('outside'), by('outside', 'yellow'), by('outside', 'red')]).toEqual([1, 1, 0])
})

test('a label only photos can have leaves the people as they are', () => {
  const who = createThing(doc, 'me', 'person', [{ key: 'givenName', value: 'Mira' }])
  const all = (id: string) => filteredIds(doc, { ...EMPTY_FILTER, tokens: [{ k: 'orgCategory', id }] })
  expect(all(labelId('night'))).toContain(who)
  expect(all(labelId('cafes'))).not.toContain(who)
})

const pixels = (...parts: [string, number][]) => parts.flatMap(([hex, count]) => Array.from({ length: count }, () => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).concat(255)).flat())
test('main colours: exact, by how much there is of them, at most five, without what hardly counts', () => {
  expect(mainColors(pixels(['#ffcc00', 600], ['#112233', 390], ['#ff0000', 10]))).toEqual([{ hex: '#ffcc00', share: 0.6 }, { hex: '#112233', share: 0.39 }])
  expect(mainColors(pixels(['#ff0000', 30], ['#00ff00', 28], ['#0000ff', 26], ['#ffffff', 6], ['#000000', 5])).length).toBe(3)
  expect(mainColors(pixels(['#ff0000', 20], ['#00ff00', 19], ['#0000ff', 18], ['#ffffff', 17], ['#000000', 16], ['#ffff00', 15])).length).toBe(5)
  expect(mainColors([255, 0, 0, 0])).toEqual([])
})

test('colours have the name everybody would give them', () => {
  const say = { '#ff0000': 'red', '#8b0000': 'red', '#ff8800': 'orange', '#ffd600': 'yellow', '#00a040': 'green', '#556b2f': 'green', '#2060ff': 'blue', '#87ceeb': 'blue', '#101c40': 'blue', '#8000c0': 'purple', '#ff80c0': 'pink', '#ff1f7a': 'pink', '#8b5a2b': 'brown', '#000000': 'black', '#1a1a1a': 'black', '#ffffff': 'white', '#f5f3ee': 'white', '#808080': 'grey', '#c0c0c0': 'grey', '#5b5552': 'grey' }
  expect(Object.fromEntries(Object.keys(say).map((h) => [h, colorName(h)]))).toEqual(say)
  expect(colorNames([{ hex: '#ff0000', share: 0.5 }, { hex: '#00a040', share: 0.05 }])).toEqual(['red'])
})

test('a colour code is told from a word', () => {
  expect(['#fc0', 'ffcc00', '#BAD', '1a2', 'fff', 'bad', '2026', 'haus', '#12345'].map(parseColor)).toEqual(['#ffcc00', '#ffcc00', '#bbaadd', '#11aa22', '#ffffff', undefined, undefined, undefined, undefined])
  expect(hasColor([{ hex: '#ffcc00', share: 1 }], '#ff8800')).toBe(false)
})

test('a receipt says so', () => {
  expect(isReceipt('brot 2,40\nmilch 1,19\nsumme 3,59')).toBe(true)
  expect(isReceipt('treffen um 18.30')).toBe(false)
})

test('likeness counts equal bits, a vector stays nearly what it was', () => {
  expect(alike(btoa('\x00\xff'), btoa('\x00\xff'))).toBe(1)
  expect(alike(btoa('\x00\xff'), btoa('\x0f\xff'))).toBe(0.75)
  const v = [0.6, -0.8, 0, 0.1], back = unpackVector(packVector(v))
  expect(v.reduce((s, x, i) => s + x * back[i], 0) / Math.hypot(...v)).toBeGreaterThan(0.99)
})

test('a label somebody made themselves turns texts into recipes, by its name or because it says so', () => {
  const doc = new Y.Doc(), own = createOrgCategory(doc, 'me', 'Rezept', '🍲', ['media', 'file']), other = createOrgCategory(doc, 'me', 'Backen', '', ['file'])
  ensurePlaceCategories(doc)
  // no second one beside it; the one for instructions nobody had
  expect(orgCategories(doc).filter((c) => c.guide).map((c) => [c.id, c.guide])).toEqual([['org-category-howto', 'howto'], [own, 'recipe']])
  expect([guideLabelId(doc, 'recipe'), needsPlaceCategories(doc)]).toEqual([own, false])

  const cake = photo({ auto: [{ id: own, by: 'Claude' }] }, { name: 'Kuchen.md', mime: 'text/markdown' }), bread = photo({ labels: [other] })
  const kinds = () => [cake, bread].map((m) => guideLabel(m, guideLabels(doc)))
  expect(kinds()).toEqual(['recipe', undefined])
  setLabelGuide(doc, 'me', other, 'recipe')
  // neither another name nor another use changes what it is for
  renameOrgCategory(doc, 'me', own, 'Aus der Küche')
  setLabelUses(doc, 'me', own, ['media'])
  expect(kinds()).toEqual(['recipe', 'recipe'])
  setLabelGuide(doc, 'me', own, '')
  expect(kinds()).toEqual([undefined, 'recipe'])
  // given by an app that does not know of any list
  expect(guideLabel(photo({ labels: ['org-category-recipe'] }), guideLabels(doc))).toBe('recipe')
})
