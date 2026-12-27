import { expect, it } from 'vitest'
import { addToken, EMPTY_FILTER, LOOSE, type Token } from '@/model/filter'
import { applyPatch, type Media } from '@/model/media'
import { filteredMedia, makersOf } from '@/model/mediaFilter'
import { softDeleteThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { ME, newBook, person } from './book'

const photo = (id: string, on: string[], madeBy?: string[]) => ({ id, name: id, mime: 'image/jpeg', props: { madeBy }, links: on.map((thing) => ({ id: thing, thing })) }) as unknown as Media

it('zeigt von einer Person, worauf sie ist und was sie gemacht hat', async () => {
  const doc = await newBook()
  person(doc, 'Anna A')
  person(doc, 'Ben B')
  const list = [photo('auf', ['anna']), photo('gemacht', ['ben'], ['ben', 'anna']), photo('leer', [], ['ben']), photo('alt', [])]
  const found = (...tokens: Token[]) => filteredMedia(doc, tokens.reduce(addToken, EMPTY_FILTER), list).map((m) => m.id)
  expect(found({ k: 'thing', id: 'anna' })).toEqual(['auf', 'gemacht'])
  expect(found({ k: 'thing', id: 'anna' }, { k: 'thing', id: 'ben' })).toEqual(['gemacht'])
  expect(found({ k: 'thing', id: 'anna', role: 'on' })).toEqual(['auf'])
  expect(found({ k: 'thing', id: 'anna', role: 'made' })).toEqual(['gemacht'])
  // a name finds whatever has to do with them
  expect(found({ k: 'text', id: 'anna' })).toEqual(['auf', 'gemacht'])
  expect(found({ k: 'query', id: 'with:"Anna"' })).toEqual(['auf'])
  expect(found({ k: 'query', id: 'made:"Anna"' })).toEqual(['gemacht'])
  expect(found({ k: 'query', id: 'is:unassigned' })).toEqual(['leer', 'alt'])
  // whoever made it is not on it
  expect(found({ k: 'kind', id: LOOSE })).toEqual(['leer', 'alt'])
  expect(found({ k: 'kind', id: KIND.person })).toEqual(['auf', 'gemacht'])
  softDeleteThing(doc, ME, 'anna')
  expect(makersOf(doc, list[1])).toEqual(['ben'])
  expect(applyPatch(list[2], { by: ME, props: { madeBy: [] } }, 1).props.madeBy).toBeUndefined()
})
