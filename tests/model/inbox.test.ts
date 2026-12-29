import { expect, test } from 'vitest'
import { dropPatch, nameWorth, originalsIn, spare, withCopy } from '@/model/copies'
import { answer, noteItems, openItems, pastItems, tidyBook, tidyFiles } from '@/model/inbox'
import { applyPatch, type Media } from '@/model/media'
import { mergeThings } from '@/model/ops'
import { getRoots } from '@/model/schema'
import { ME, newBook, person } from './book'

const file = (more: Partial<Media> = {}): Media => ({ id: 'vertrag1', seq: 1, name: 'scan0001.pdf', mime: 'application/pdf', size: 9, hash: 'x'.repeat(64), ready: true, preview: 'none', createdAt: 10, createdBy: 'anna', updatedAt: 10, updatedBy: 'anna', props: {}, links: [], ...more })

test('Dieselbe Datei unter anderem Namen ist ein Original mehr; jedes geht zu löschen, nur das letzte nicht', () => {
  const copies = withCopy(file(), { name: 'Mietvertrag Musterweg.pdf', at: 20, by: 'ben' }, 'c1')!, m = file({ props: { copies } })
  expect(withCopy(m, { name: 'SCAN0001.pdf', at: 30, by: 'ben' }, 'c2')).toBeUndefined()
  expect(originalsIn(m).map((o) => o.name)).toEqual(['scan0001.pdf', 'Mietvertrag Musterweg.pdf'])
  // the name that says nothing goes, and it is called like the other one
  expect(spare(m)!.id).toBe('')
  const now = applyPatch(m, dropPatch(m, '', 'anna', 40)!, 40)
  expect([now.name, now.props.copies]).toEqual(['Mietvertrag Musterweg.pdf', undefined])
  expect(dropPatch(now, '', 'anna', 50)).toBeUndefined()
  expect(spare(now)).toBeUndefined()
  // on the disk of an archive it is only marked, until that one has heard of it
  const there = file({ props: { copies: [{ ...copies[0], on: 'mac' }] } }), off = applyPatch(there, dropPatch(there, 'c1', 'anna', 40)!, 40)
  expect(off.props.copies).toEqual([{ ...copies[0], on: 'mac', gone: { by: 'anna', at: 40 } }])
  expect(originalsIn(off)).toHaveLength(1)
})

test('Wie viel ein Dateiname sagt', () => {
  const order = ['Mietvertrag Musterweg 2024.pdf', 'Vertrag.pdf', 'Vertrag (1).pdf', 'IMG_20240501_1200.jpg', 'IMG_1234.jpg']
  expect([...order].sort((a, b) => nameWorth(b) - nameWorth(a))).toEqual(order)
  expect(nameWorth('4f1d2c3b-aaaa-bbbb-cccc-1234567890ab.pdf')).toBe(0)
})

test('Vorschläge stehen nach Datum da, bis jemand sie überspringt oder erledigt; der Verlauf bleibt', async () => {
  const doc = await newBook()
  person(doc, 'Anna Muster', 'anna1')
  person(doc, 'Anna Muster', 'anna2')
  const m = file({ props: { copies: [{ id: 'c1', name: 'Mietvertrag.pdf', at: 20, by: 'ben' }] } })
  const items = () => openItems(doc, [...tidyBook(doc), ...tidyFiles(doc, [m], [])])
  const first = items()
  expect(first.map((i) => i.sort)).toEqual(['double', 'copies'])
  noteItems(doc, first)
  // since when stays, whatever changes
  m.props.copies![0].at = 99
  expect(items()[1].since).toBe(20)

  answer(doc, 'ben', first[1].key, 'skipped')
  expect(items().map((i) => i.sort)).toEqual(['double'])
  mergeThings(doc, ME, first[0].ids)
  answer(doc, 'anna', first[0].key, 'done')
  expect(items()).toEqual([])
  expect(pastItems(doc).map((p) => [p.sort, p.how, p.by]).sort()).toEqual([['copies', 'skipped', 'ben'], ['double', 'done', 'anna']])

  // brought back, and one more original is something new
  answer(doc, 'ben', first[1].key)
  expect(items().map((i) => [i.sort, i.since])).toEqual([['copies', 20]])
  answer(doc, 'ben', first[1].key, 'skipped')
  m.props.copies!.push({ id: 'c2', name: 'Noch einer.pdf', at: 120, by: 'ben' })
  expect(items()).toHaveLength(1)
  expect(getRoots(doc).inbox.size).toBe(2)
})
