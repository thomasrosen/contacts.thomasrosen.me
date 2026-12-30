import { expect, test } from 'vitest'
import * as Y from 'yjs'
import { areasCalled } from '@/model/areaNames'
import { changeArea, createArea } from '@/model/areas/list'
import { viewAs } from '@/model/areas/rights'
import { intoArea } from '@/model/areas/route'
import { MAIN } from '@/model/areas/scope'
import { EMPTY_FILTER, filteredIds, tokenLabel } from '@/model/filter'
import type { Media } from '@/model/media'
import { filteredMedia } from '@/model/mediaFilter'
import { addProp } from '@/model/ops'
import { tokenFor } from '@/model/search'
import { understand } from '@/model/searchMatch'
import { printQuery } from '@/model/searchLanguage'
import { org, person, thing } from './book'

/* Only what is in an area: `area:` in the language of the search, by name or by id. */

function book() {
  const doc = new Y.Doc()
  createArea(doc, 'anna', {}, MAIN)
  const family = createArea(doc, 'anna', { names: { 'de-DE': 'Familie', 'en-GB': 'Family' }, lang: 'de-DE' }, 'fam')
  const choir = createArea(doc, 'anna', { name: 'Stadtchor' }, 'chor')
  viewAs(doc, { user: 'anna' })
  person(doc, 'Laura Müller')
  intoArea(doc, family, () => person(doc, 'Clara Becker'))
  intoArea(doc, choir, () => (person(doc, 'Selma Vogt'), org(doc, 'Stadtchor Nord')))
  // only a phone number of hers is in the family's area
  intoArea(doc, family, () => addProp(doc, 'anna', thing(doc, 'selma'), 'tel', { value: '+49 30 23125001', label: 'Privat' }))
  return { doc, family, choir }
}
const left = (doc: Y.Doc, formal: string) => filteredIds(doc, { ...EMPTY_FILTER, showOrgs: true, tokens: [{ k: 'query', id: formal }] }).sort()

test('an area leaves who has something in it, found by its id or one of its names', () => {
  const { doc } = book()
  expect(left(doc, 'area:fam')).toEqual(['clara', 'selma'])
  expect(left(doc, 'area:"Family"')).toEqual(['clara', 'selma'])
  expect(left(doc, 'area:"Stadtchor"')).toEqual(['selma', 'stadtchor-nord'])
  expect(left(doc, 'area:fam|chor')).toEqual(['clara', 'selma', 'stadtchor-nord'])
  expect(left(doc, 'area:fam area:chor')).toEqual(['selma'])
  expect(left(doc, '-area:fam')).toEqual(['laura', 'stadtchor-nord'])
  // nobody calls an area so
  expect(left(doc, 'area:"Garten"')).toEqual([])
})

test('it is understood as a sentence and said with the name the area has now', () => {
  const { doc, family } = book()
  expect(printQuery(understand(doc, 'Personen im Bereich Familie').q!)).toBe('kind:person area:"Familie"')
  const chip = tokenFor(doc, { key: 'area', values: [family] })
  expect(chip).toEqual({ k: 'query', id: 'area:"fam"' })
  expect(tokenLabel(doc, chip)).toBe('im Bereich Familie')
  changeArea(doc, family, { name: 'Verwandte' })
  expect(tokenLabel(doc, chip)).toBe('im Bereich Verwandte')
  expect(areasCalled(doc, 'verw')).toEqual([family])
  // the first area is called by the app
  expect(areasCalled(doc, 'Adressbuch')).toEqual([MAIN])
})

test('photos and files are left by the areas they lie in; without one they are in the first', () => {
  const { doc, family } = book()
  const file = (id: string, areas?: string[]) => ({ id, name: `${id}.jpg`, mime: 'image/jpeg', size: 1, hash: id, createdAt: 1, createdBy: 'anna', updatedAt: 1, ready: true, props: areas ? { areas } : {}, links: [] }) as unknown as Media
  const list = [file('a'), file('b', [family]), file('c', [MAIN, family])]
  const ids = (formal: string) => filteredMedia(doc, { ...EMPTY_FILTER, tokens: [{ k: 'query', id: formal }] }, list).map((m) => m.id)
  expect(ids('area:fam')).toEqual(['b', 'c'])
  expect(ids(`area:${MAIN}`)).toEqual(['a', 'c'])
  expect(ids('-area:fam')).toEqual(['a'])
})
