import { expect, it } from 'vitest'
import { EMPTY_FILTER } from '@/model/filter'
import { dotsOf, facesAt, isBare, type Taken } from '@/model/mapDots'
import { mapPeople, mapSpots } from '@/model/onMap'
import { addAddress, addOrgCategory, addressAtSpot, createPlace, linkToOrg, type LngLat } from '@/model/places'
import { getThing, setVal } from '@/model/ops'
import { useUi } from '@/state/ui'
import { addInvented, date, ME, newBook, thing } from './book'

const show = useUi.getState().mapShow
const east = ([x, y]: LngLat, m: number): LngLat => [x + m / 67_800, y]
const HERE: LngLat = [13.4, 52.5]

async function book() {
  const doc = await newBook()
  addInvented(doc)
  for (const id of ['selma', 'ömer', 'yuki', 'bäckerei']) expect(getThing(doc, id)).toBeTruthy()
  const at = (who: string, geo: LngLat, label = '', more: Record<string, string> = {}) => addAddress(doc, ME, who, { ...addressAtSpot(doc, ME, { geo }), ...more }, label)
  /** What stands on the map of these. */
  const seen = (...ids: string[]) => {
    const { places, spots } = mapPeople(doc, { ...EMPTY_FILTER }, show), mine = places.filter((p) => p.ids.some((id) => ids.includes(id)))
    const faces = mine.filter((p) => facesAt(doc, p).length), rest = mine.filter((p) => !faces.includes(p))
    const taken = spots.map((s): Taken => ({ key: `sign:${s.id}`, at: s.at, orgs: [s.id], keys: [s.key] }))
    return { faces: faces.map((p) => ({ at: p.at, ids: facesAt(doc, p) })), ...dotsOf(doc, rest, [], taken) }
  }
  return { doc, at, seen }
}

it('Personen stehen mit Bild nur an jedem Wohnort und jeder Arbeit von heute, sonst ist es ein Punkt', async () => {
  const { doc, at, seen } = await book()
  at('selma', HERE, 'Lived')
  at('selma', east(HERE, 1000)) // no label: they live there
  at('selma', east(HERE, 2000), 'Work')
  at('selma', east(HERE, 3000), 'Lived', { end: '2020' })
  at('selma', east(HERE, 4000), 'Born')
  at('selma', east(HERE, 5000), 'Visited')
  at('selma', east(HERE, 6000), 'Work', { start: '2999' })
  at('selma', east(HERE, 7000), 'Want to go')
  const { faces, dots } = seen('selma')
  expect(faces.map((f) => Math.round((f.at[0] - HERE[0]) * 67.8))).toEqual([0, 1, 2])
  expect(dots.map((d) => Math.round((d.at[0] - HERE[0]) * 67.8))).toEqual([3, 4, 5, 6])

  // who moved out does not stand beside who lives there now
  at('yuki', HERE, 'Lived', { end: '2019' })
  expect(seen('selma', 'yuki').faces[0].ids).toEqual(['selma'])
  date(doc, 'selma', 'Todestag', '2024-02-02')
  expect(seen('selma').faces).toEqual([])
})

it('Wo schon das Zeichen derselben Sache steht, kommt kein Punkt dazu', async () => {
  const { doc, at, seen } = await book()
  at('bäckerei', HERE)
  at('ömer', east(HERE, 3), 'Visited')
  at('ömer', east(HERE, 40), 'Visited') // the house next door
  expect(seen('ömer').dots.map((d) => Math.round((d.at[0] - HERE[0]) * 67_800))).toEqual([40])
  expect([...seen('ömer').hidden.values()]).toEqual(['sign:bäckerei'])
  // the bakery itself was meant, only a bit beside it
  at('yuki', east(HERE, 60), 'Visited', { ...linkToOrg(doc, 'bäckerei'), place: '' })
  expect(seen('yuki').dots).toEqual([])
})

it('Ein Punkt hat die Farbe des Orts, sonst die des Labels, sonst keine', async () => {
  const { doc, seen } = await book()
  const address = { street: 'Hauptstraße', houseNumber: '5', locality: 'Berlin', country: 'DE' }
  const id = createPlace(doc, ME, { parts: address, geo: HERE })
  addAddress(doc, ME, 'ömer', address, 'Visited')
  const mark = () => seen('ömer').dots[0].mark
  expect(mark()).not.toContain('#')
  setVal(doc, ME, thing(doc, 'address-label-visited'), 'color', '#ff9500')
  expect(mark()).toContain('#ff9500')
  setVal(doc, ME, thing(doc, 'org-category-parks'), 'color', '#34c759')
  addOrgCategory(doc, ME, thing(doc, id), 'org-category-parks')
  expect(mark()).toContain('#34c759')

  // alone it is a dot, too, until it gets a name
  const place = () => mapSpots(doc, EMPTY_FILTER, show).find((x) => x.p.id === id)!
  expect(isBare(doc, place().p)).toBe(true)
  expect(dotsOf(doc, [], [place()], []).dots).toMatchObject([{ place: id, mark: mark() }])
  createPlace(doc, ME, { name: 'Vereinsheim', geo: east(HERE, 500) })
  expect(mapSpots(doc, EMPTY_FILTER, show).filter((x) => !isBare(doc, x.p)).map((x) => x.title)).toEqual(['Vereinsheim'])
})
