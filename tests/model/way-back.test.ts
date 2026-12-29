import { beforeEach, expect, test } from 'vitest'
import { EMPTY_FILTER, type Token } from '@/model/filter'
import { albumsBefore, stepOf, useUi } from '@/state/ui'

/* Where back leads from the photos: there is only this one button, so it has to find the albums too. */

const ui = () => useUi.getState()
const only = (...tokens: Token[]) => ({ ...EMPTY_FILTER, tokens })
const anna: Token = { k: 'thing', id: 'anna' }, words: Token = { k: 'text', id: 'Berg' }
const albums = () => albumsBefore(stepOf(ui()), ui().past)

beforeEach(() => ui().set({ mainView: 'contacts', page: null, past: [], future: [], narrowed: false, view: 'all', filter: EMPTY_FILTER, photoPage: 'albums', openPhoto: '', history: [] }))

test('Aus einem Album zurück zu den Alben, dann dorthin, wo man vorher war', () => {
  ui().go({ view: 'photos' })
  ui().go({ photoPage: 'all', filter: only(anna) })
  ui().set({ filter: only(anna, words) })
  expect(albums()).toBeNull()
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', photoPage: 'albums', filter: { tokens: [] } })
  ui().goBack()
  expect(ui().mainView).toBe('contacts')
})

test('In den Alben gesucht: zurück zu den Alben, vor zu dem Gefundenen', () => {
  ui().go({ view: 'photos' })
  ui().set({ filter: only(words) })
  expect(albums()).toMatchObject({ photoPage: 'albums' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', filter: { tokens: [] }, past: [{ view: 'contacts' }] })
  ui().goForward()
  expect(ui().filter.tokens).toEqual([words])
  ui().goBack()
  expect(ui().filter.tokens).toEqual([])
})

test('Mit einem Filter in die Fotos gekommen: zurück dahin, woher man kam', () => {
  ui().set({ filter: only(anna) })
  ui().go({ view: 'photos' })
  expect(albums()).toBeNull()
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'contacts', filter: { tokens: [anna] } })
})

test('Papierkorb der Fotos: zurück führt wieder heraus', () => {
  ui().go({ view: 'photos' })
  ui().set({ view: 'trash' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', view: 'all', photoPage: 'albums' })
})

test('Alle Fotos ohne einen Weg dorthin: zurück zu den Alben', () => {
  ui().set({ mainView: 'photos', photoPage: 'all' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', photoPage: 'albums' })
  expect(albums()).toBeNull()
})
