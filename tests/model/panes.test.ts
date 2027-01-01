import { expect, it } from 'vitest'
import type { Selection } from '../../src/context'
import { chooseView, openPage, openView, swapped, type Pane, type Panes } from '../../src/state/panes'

/* What stands where on a computer (src/state/panes.ts). */

const person = (id: string): Selection => ({ kind: 'things', ids: [id] })
const event = (id: string): Selection => ({ kind: 'event', id })
const rules = { same: (a: Selection, b: Selection) => JSON.stringify(a) === JSON.stringify(b), canBeBig: (s: Selection) => s.kind !== 'pair' }
const list: Pane = { view: 'contacts' }, map: Pane = { view: 'map' }, anna: Pane = { page: person('anna') }, ben: Pane = { page: person('ben') }, party: Pane = { page: event('party') }
const alone = (big: Pane): Panes => ({ big, small: null, side: 'right' })

it('a person opens small at the right, the next one in its place', () => {
  const one = openPage(alone(list), person('anna'), 'big', rules)
  expect(one).toEqual({ big: list, small: anna, side: 'right' })
  expect(openPage(one, person('ben'), 'big', rules)).toEqual({ big: list, small: ben, side: 'right' })
  expect(openPage(one, event('party'), 'small', rules)).toEqual({ big: list, small: party, side: 'right' })
})

it('made big, the list moves to the left, and back again', () => {
  const big = swapped({ big: list, small: anna, side: 'right' })
  expect(big).toEqual({ big: anna, small: list, side: 'left' })
  expect(swapped(big)).toEqual({ big: list, small: anna, side: 'right' })
})

it('from the small list the big one changes, whatever kind it is', () => {
  const p: Panes = { big: anna, small: list, side: 'left' }
  expect(openPage(p, person('ben'), 'small', rules)).toEqual({ ...p, big: ben })
  expect(openPage(p, event('party'), 'small', rules)).toEqual({ ...p, big: party })
})

it('what does not fit comes in at the right and pushes the left one out', () => {
  const p = openPage({ big: anna, small: list, side: 'left' }, event('party'), 'big', rules)
  expect(p).toEqual({ big: anna, small: party, side: 'right' })
  // and a person opens where there is one already
  expect(openPage(p, person('ben'), 'small', rules)).toEqual({ big: ben, small: party, side: 'right' })
  // what is only ever small never becomes the big one
  expect(openPage({ big: anna, small: list, side: 'left' }, { kind: 'pair', a: 'a', b: 'b' }, 'small', rules).small).toEqual({ page: { kind: 'pair', a: 'a', b: 'b' } })
})

it('a map opens big, next to where it was asked for, and is used again while it can be seen', () => {
  const p = openView({ big: list, small: anna, side: 'right' }, 'map', 'small')
  expect(p).toEqual({ big: map, small: anna, side: 'left' })
  expect(openView(p, 'map', 'small')).toBe(p)
  const turned = swapped(p)
  expect(turned).toEqual({ big: anna, small: map, side: 'right' })
  expect(openView(turned, 'map', 'big')).toBe(turned)
})

it('a view from the menu is the big one', () => {
  expect(chooseView({ big: anna, small: list, side: 'left' }, 'contacts', true)).toEqual({ big: list, small: anna, side: 'right' })
  expect(chooseView({ big: list, small: anna, side: 'right' }, 'graph', true)).toEqual({ big: { view: 'graph' }, small: anna, side: 'right' })
  expect(chooseView({ big: anna, small: list, side: 'left' }, 'graph', true)).toEqual({ big: { view: 'graph' }, small: anna, side: 'left' })
  expect(chooseView({ big: list, small: anna, side: 'right' }, 'photos', false)).toEqual({ big: { view: 'photos' }, small: null, side: 'left' })
})

it('asked for as the big one, it is that', () => {
  expect(openPage(alone(list), person('anna'), 'big', rules, true)).toEqual({ big: anna, small: list, side: 'left' })
  expect(openPage({ big: list, small: anna, side: 'right' }, person('anna'), 'big', rules, true)).toEqual({ big: anna, small: list, side: 'left' })
})
