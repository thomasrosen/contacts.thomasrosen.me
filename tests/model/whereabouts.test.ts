import { beforeEach, describe, expect, test } from 'vitest'
import type * as Y from 'yjs'
import type { LngLat } from '@/model/geoData'
import { circleAround, inOrder, placesInOrder } from '@/model/gridOrder'
import { addLink, addProp, setCore, softDeleteThing } from '@/model/ops'
import { createPlace } from '@/model/places'
import { whereabouts } from '@/model/whereabouts'
import { addInvented, ME, newBook, thing } from './book'

/* Where things are, to group by place and to sort by distance (src/model/whereabouts.ts). */

const BERLIN: LngLat = [13.4, 52.52]
let doc: Y.Doc, ids: ReturnType<typeof addInvented>
const title = (id: string) => whereabouts(doc)(id).title
const km = (id: string) => {
  const { metres } = whereabouts(doc, { here: BERLIN })(id)
  return metres === undefined ? undefined : Math.round(metres / 1000)
}
beforeEach(async () => {
  doc = await newBook()
  ids = addInvented(doc)
})

describe('Wo etwas ist', () => {
  test('Stadt, in der jemand jetzt wohnt; ohne Stadt das Land', () => {
    expect([title('anna'), title('laura'), title('max')]).toEqual(['Hamburg', 'Berlin', 'München'])
    addProp(doc, ME, thing(doc, 'yuki'), 'adr', { value: '', label: 'Zuhause', extra: { country: 'FR' } })
    expect(title('yuki')).toBe('Frankreich')
    // only written down
    addProp(doc, ME, thing(doc, 'sam'), 'adr', { value: 'Berlin', label: 'Zuhause' })
    expect([title('sam'), km('sam')]).toEqual(['Berlin', 0])
  })

  test('ein Punkt ohne Adresse: die Stadt daneben, sonst das Land', () => {
    const at = (geo: LngLat) => title(createPlace(doc, ME, { geo }))
    expect([at([13.42, 52.5]), at([2.5, 47])]).toEqual(['Berlin', 'Frankreich'])
  })

  test('wer nichts sagt, steht bei seinen Verbindungen, aber nie bei Kernmitgliedern', () => {
    // nobody is connected
    expect(whereabouts(doc, { here: BERLIN })('nele')).toEqual({ title: '' })
    addLink(doc, ME, 'nele', 'max', 'knows', 'ab')
    addLink(doc, ME, 'nele', 'laura', 'knows', 'ab')
    addLink(doc, ME, 'nele', 'erika', 'knows', 'ab')
    // most of them are there; and the nearest where it is about distance
    expect(title('nele')).toBe('München')
    expect(whereabouts(doc, { here: BERLIN })('nele').title).toBe('Berlin')
    expect(km('nele')).toBe(0)
    setCore(doc, 'laura', true)
    expect(km('nele')).toBe(km('max'))
    setCore(doc, 'max', true)
    setCore(doc, 'erika', true)
    expect(whereabouts(doc, { here: BERLIN })('nele')).toEqual({ title: '' })
    // they themselves are where they live
    expect(km('laura')).toBe(0)
  })

  test('kennt jemand nur das Land, zählt für die Entfernung, wer verbunden ist', () => {
    addProp(doc, ME, thing(doc, 'yuki'), 'adr', { value: '', label: 'Zuhause', extra: { country: 'FR' } })
    const alone = km('yuki')!
    addLink(doc, ME, 'yuki', 'laura', 'knows', 'ab')
    expect(alone).toBeGreaterThan(500)
    expect([title('yuki'), km('yuki')]).toEqual(['Frankreich', 0])
  })

  test('Termine, Tasks und Fakten: eigener Ort, sonst Gäste, Termin, Genannte', () => {
    expect(title(ids.facts.museum)).toBe('Berlin')
    expect(title(ids.facts.marmelade)).toBe('Berlin')
    expect([title(ids.events.sommerfest), title(ids.events.chorprobe)]).toEqual(['Köln', ''])
    addProp(doc, ME, thing(doc, ids.events.chorprobe), 'adr', { value: '', extra: { locality: 'Hamburg', country: 'DE' } })
    expect([title(ids.events.chorprobe), title(ids.tasks.noten)]).toEqual(['Hamburg', 'Hamburg'])
    expect(title(ids.tasks.raum)).toBe('')
    // somebody thrown away says nothing any more
    softDeleteThing(doc, ME, 'clara')
    expect(title(ids.events.sommerfest)).toBe('')
  })
})

test('Überschriften nach Ort: nach Name oder nach dem Nächsten, Unbekannt immer hinten', () => {
  const places = [{ title: '' }, { title: 'Köln', metres: 300 }, { title: 'Ulm' }, { title: 'Berlin', metres: 900 }], in_ = (by: 'name' | 'date' | 'distance', desc: boolean) => placesInOrder(places, { by, desc }).map((p) => p.title)
  expect(in_('name', false)).toEqual(['Berlin', 'Köln', 'Ulm', ''])
  expect(in_('name', true)).toEqual(['Ulm', 'Köln', 'Berlin', ''])
  // the newest first says nothing about towns
  expect(in_('date', true)).toEqual(['Berlin', 'Köln', 'Ulm', ''])
  expect(in_('distance', false)).toEqual(['Köln', 'Berlin', 'Ulm', ''])
  expect(in_('distance', true)).toEqual(['Berlin', 'Köln', 'Ulm', ''])
  expect(inOrder([5, 0, 2], { by: 'distance', desc: false }, (n) => ({ distance: n || undefined }))).toEqual([2, 5, 0])
  expect([0, 1000, 1001, 700_000].map(circleAround)).toEqual([1000, 1000, 2000, 1_000_000])
})
