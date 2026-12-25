import { describe, expect, it } from 'vitest'
import { areaAround, areaId, areaText, inArea, parseArea } from '@/model/area'
import { addToken, EMPTY_FILTER, filteredEvents, filteredIds, filterActive, type Filter } from '@/model/filter'
import { createEvent, liveEvents } from '@/model/events'
import type { Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { mapPeople, mapSpots } from '@/model/onMap'
import { addAddress, addressAtSpot, createPlace, type LngLat } from '@/model/places'
import { useUi } from '@/state/ui'
import { ME, newBook, org, person } from './book'

const HERE: LngLat = [13.4, 52.5], NEXT_DOOR: LngLat = [13.4006, 52.5002], FAR: LngLat = [7.1, 50.7]
const circle = (m: number): Filter => addToken(EMPTY_FILTER, { k: 'area', id: areaId({ at: HERE, m }) })

describe('Umkreis', () => {
  it('umfasst alle Stellen, auch nachdem er aufgeschrieben wurde', () => {
    for (const spots of [[HERE], [HERE, NEXT_DOOR], [HERE, FAR], [HERE, NEXT_DOOR, [13.39, 52.51] as LngLat]]) {
      const area = parseArea(areaId(areaAround(spots)))
      expect(spots.every((p) => inArea(area, p))).toBe(true)
    }
    expect(inArea(areaAround([HERE, NEXT_DOOR]), FAR)).toBe(false)
  })
  it('nennt runde Entfernungen', () => {
    expect(areaText(areaId(areaAround([HERE])))).toBe('Umkreis 30 m')
    expect(areaText('13.4,52.5,2500')).toBe('Umkreis 2,5 km')
  })
  it('gibt es im Filter nur einmal', () => {
    const f = addToken(circle(100), { k: 'area', id: '7,50,30' })
    expect(f.tokens).toEqual([{ k: 'area', id: '7,50,30' }])
    expect(filterActive(f)).toBe(true)
  })
  it('lässt Personen, Organisationen, Orte, Termine und Fotos von dort übrig', async () => {
    const doc = await newBook()
    for (const [name, spots] of [['Anna A', [HERE, FAR]], ['Ben B', [NEXT_DOOR]], ['Cleo C', [FAR]], ['Dora D', []]] as const) {
      person(doc, name)
      for (const geo of spots) addAddress(doc, ME, name.split(' ')[0].toLowerCase(), addressAtSpot(doc, ME, { geo: [...geo] }))
    }
    org(doc, 'Mokka')
    addAddress(doc, ME, 'mokka', addressAtSpot(doc, ME, { geo: HERE }))
    const pond = createPlace(doc, ME, { name: 'Teich', geo: HERE })
    createPlace(doc, ME, { name: 'Berg', geo: FAR })
    const party = createEvent(doc, ME), trip = createEvent(doc, ME)
    addAddress(doc, ME, party, addressAtSpot(doc, ME, { geo: HERE }))
    addAddress(doc, ME, trip, addressAtSpot(doc, ME, { geo: FAR }))

    expect(filteredIds(doc, circle(100)).sort()).toEqual(['anna', 'ben', 'mokka'])
    expect(filteredIds(doc, circle(30)).sort()).toEqual(['anna', 'mokka'])
    expect(filteredEvents(doc, circle(100), liveEvents(doc)).map((e) => e.id)).toEqual([party])

    // on the map: only at the address that is there, not at the other ones
    const show = useUi.getState().mapShow
    expect(mapPeople(doc, circle(100), show).places.every((p) => inArea({ at: HERE, m: 100 }, p.at))).toBe(true)
    expect(mapPeople(doc, EMPTY_FILTER, show).places.some((p) => p.ids.includes('anna') && !inArea({ at: HERE, m: 100 }, p.at))).toBe(true)
    const spots = mapSpots(doc, circle(100), show).map((x) => x.p)
    expect(spots.map((p) => p.id)).toContain(pond)
    expect(spots.map((p) => p.name)).not.toContain('Berg')

    const photo = (id: string, geo?: string) => ({ id, name: id, props: { geo }, links: [] }) as unknown as Media
    expect(filteredMedia(doc, circle(100), [photo('da', '52.50010,13.40010'), photo('weg', '50.7,7.1'), photo('ohne')]).map((m) => m.id)).toEqual(['da'])
  })
})
