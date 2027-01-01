import { expect, test } from 'vitest'
import { pileThings } from '@/model/pileThings'
import { createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { ME, newBook, org, person } from './book'

test('alles im Adressbuch kommt auf Stapel, mit dem, womit es zu tun hat', async () => {
  const doc = await newBook(), anna = person(doc, 'Anna'), verein = org(doc, 'Stadtchor')
  const feier = createThing(doc, ME, KIND.event, [{ key: 'title', value: 'Feier' }, { key: 'date', label: 'Beginn', value: '2025-05-03T18:00' }, { key: 'guest', value: anna }])
  const offen = createThing(doc, ME, KIND.event, [{ key: 'title', value: 'Irgendwann' }])
  const { things, linked } = pileThings(doc), of = (id: string) => things.find((t) => t.id === id)!
  expect(of(anna)).toMatchObject({ type: 'person', day: false, dateless: true })
  expect(of(verein).type).toBe('org')
  expect(of(feier)).toMatchObject({ type: 'event', day: true, title: 'Feier' })
  expect(of(feier).tags).toEqual(expect.arrayContaining([`on:${feier}`, `on:${anna}`]))
  expect(of(offen).dateless).toBe(true)
  expect(linked.get(feier)).toEqual([feier])
})
