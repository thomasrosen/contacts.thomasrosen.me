import { expect, test } from 'vitest'
import { GRID_DEFAULTS, GRID_VIEWS, kindsChanged, lookOf, partsChanged, takeOld, type OldGrid } from '@/model/gridViews'
import { DEFAULT_SORT } from '@/model/gridOrder'
import { DOC_KINDS } from '@/model/media'

/* What address book, files, notes and recipes begin with, and what a device kept before they had settings of their own (src/model/gridViews.ts). */

test('Jede Ansicht beginnt mit ihrem eigenen, Adressbuch, Notizen und Fakten als Liste', () => {
  expect(GRID_VIEWS.map((v) => [v, GRID_DEFAULTS[v].parts.join(), GRID_DEFAULTS[v].kinds.length, GRID_DEFAULTS[v].as])).toEqual([
    ['contacts', 'person,org', 0, 'list'],
    ['files', 'recipe', DOC_KINDS.length, 'tiles'],
    ['notes', 'note', 0, 'list'],
    ['recipes', 'recipe', 0, 'tiles'],
    ['facts', 'fact', 0, 'list'],
  ])
  for (const v of GRID_VIEWS) expect([partsChanged(v, lookOf(v)), kindsChanged(v, lookOf(v))]).toEqual([0, 0])
  // what is switched off counts like what is switched on
  expect(partsChanged('contacts', lookOf('contacts', { parts: ['org', 'event'] }))).toBe(2)
})

test('Was ein Gerät vorher gespeichert hat, gilt weiter, wenn es jemand gewählt hatte', () => {
  const asAtFirst: OldGrid = { gridAs: 'list', gridAcross: 3, gridBy: 'none', gridSort: { ...DEFAULT_SORT }, docStacks: true, docsBy: 'date', docsHidden: [], partsHidden: [], partsFolded: [], recipeAcross: 2, recipeSort: { by: 'name', desc: false } }
  expect(takeOld(asAtFirst)).toEqual({})
  expect(asAtFirst).toEqual({})
  expect(takeOld({ gridAs: 'tiles', gridAcross: 4, gridSort: { by: 'name', desc: false }, docStacks: false, docsHidden: ['image', 'video'], partsHidden: ['org'], recipeSort: { by: 'added', desc: true } })).toEqual({
    contacts: { as: 'tiles', across: 4, sort: { by: 'name', desc: false }, stacks: false },
    files: { stacks: false, kinds: ['pdf', 'table', 'text', 'audio', 'file'] },
    recipes: { sort: { by: 'created', desc: true } },
  })
})
