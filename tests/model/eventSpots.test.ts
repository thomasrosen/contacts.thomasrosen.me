import { describe, expect, it } from 'vitest'
import { eventSpots, placesAsked } from '@/model/eventSpots'
import { EMPTY_FILTER, tokenLabel, type Token } from '@/model/filter'
import { mapPeople, mapSpots } from '@/model/onMap'
import { addProp, createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { DEFAULT_MAP_SHOW } from '@/state/ui'
import { ME, newBook, person, thing } from './book'

describe('Nur die Orte eines Termins auf der Karte', () => {
  const event = (doc: Parameters<typeof person>[0], title: string, geo: string, start: string, partOf = '') =>
    createThing(doc, ME, KIND.event, [{ key: 'title', value: title }, { key: 'date', label: 'Beginn', value: start }, ...(geo ? [{ key: 'adr', value: `Ort ${title}`, extra: { geo } }] : []), ...(partOf ? [{ key: 'partOf', value: partOf }] : [])])

  it('zeigt den Ort und die Subtermine, an einer gemeinsamen Stelle den Ort', async () => {
    const doc = await newBook(), fest = event(doc, 'Fest', '52.5,13.4', '2027-02-03')
    const lake = event(doc, 'Baden', '52.6,13.5', '2027-02-03T10:00', fest)
    event(doc, 'Essen', '52.7,13.6', '2027-02-03T12:00', fest)
    event(doc, 'Kaffee', '52.7,13.6', '2027-02-03T15:00', fest)
    event(doc, 'Woanders', '48.1,11.5', '2027-02-03T15:00')
    const { spots, seen } = eventSpots(doc, fest)
    expect(spots.map((s) => [s.at, s.e?.id])).toEqual([[[13.4, 52.5], undefined], [[13.5, 52.6], lake], [[13.6, 52.7], undefined]])
    expect(seen).toHaveLength(4)
    expect(eventSpots(doc, 'weg')).toEqual({ spots: [], seen: [] })
  })
  it('lässt dann alles andere weg', async () => {
    const doc = await newBook(), anna = person(doc, 'Anna'), fest = event(doc, 'Fest', '52.5,13.4', '2027-02-03')
    addProp(doc, ME, thing(doc, anna), 'adr', { value: '', label: 'Zuhause', extra: { geo: '52.5,13.4' } })
    const token: Token = { k: 'thing', id: fest, role: 'at' }, only = { ...EMPTY_FILTER, tokens: [token] }
    expect(placesAsked(only)).toBe(fest)
    expect(tokenLabel(doc, token)).toBe('Orte: Fest')
    expect(mapPeople(doc, EMPTY_FILTER, DEFAULT_MAP_SHOW).places.length).toBe(1)
    expect(mapPeople(doc, only, DEFAULT_MAP_SHOW).places).toEqual([])
    expect(mapSpots(doc, only, DEFAULT_MAP_SHOW)).toEqual([])
  })
})
