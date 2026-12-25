import { expect, it } from 'vitest'
import { addLink, addProp, displayName, linksOf, liveThings, propsOf, propValue, setVal, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { exportVCards } from '@/model/vcard'
import { applyPlans, matchCard, parseFile, planFor, SURE } from '@/model/vcardImport'
import { date, membership, ME, newBook, org, person, thing } from './book'

const card = (...lines: string[]) => ['BEGIN:VCARD', 'VERSION:3.0', ...lines, 'END:VCARD'].join('\r\n')

it('bringt einen Export in einem leeren Adressbuch vollständig zurück', async () => {
  const doc = await newBook()
  person(doc, 'Anna Becker')
  person(doc, 'Ben Krüger')
  org(doc, 'Verein')
  addProp(doc, ME, thing(doc, 'anna'), 'tel', { value: '0151 1', label: 'Mobil' })
  addProp(doc, ME, thing(doc, 'anna'), 'note', { value: 'Eins, zwei; drei\nvier', text: true })
  date(doc, 'anna', 'Geburtstag', '1990-10-04')
  addLink(doc, ME, 'anna', 'ben', 'knows')
  membership(doc, 'anna', 'verein', { role: 'Kasse' })

  const other = await newBook()
  applyPlans(other, ME, parseFile(exportVCards(doc)).map((c) => ({ ...planFor(other, c), target: 'new' })))
  const people = new Map(liveThings(other, KIND.person).map(([id, t]) => [displayName(t), { id, t }]))
  expect([...people.keys()].sort()).toEqual(['Anna Becker', 'Ben Krüger'])
  const { t } = people.get('Anna Becker')!
  expect(val(t, 'tel')).toBe('0151 1')
  expect(val(t, 'note')).toBe('Eins, zwei; drei\nvier')
  expect(propsOf(t, 'date').map(([, p]) => [p.get('label'), propValue(p)])).toEqual([['Geburtstag', '1990-10-04']])
})

it('findet den passenden Kontakt und ergänzt nur, was fehlt', async () => {
  const doc = await newBook()
  person(doc, 'Anna Becker')
  person(doc, 'Hanna Bäcker')
  setVal(doc, ME, thing(doc, 'anna'), 'tel', '0151 / 234 567')
  const [c] = parseFile(card('N:Becker;Anna;;;', 'FN:Anna Becker', 'TEL;TYPE=CELL:+49151234567', 'EMAIL:anna@example.org'))
  const [best] = matchCard(doc, c)
  expect(best.id).toBe('anna')
  expect(best.score).toBeGreaterThanOrEqual(SURE)
  const plan = planFor(doc, c)
  expect(plan.target).toBe('anna')
  applyPlans(doc, ME, [plan])
  expect(propsOf(thing(doc, 'anna'), 'tel').map(([, p]) => propValue(p))).toEqual(['0151 / 234 567'])
  expect(val(thing(doc, 'anna'), 'email')).toBe('anna@example.org')
  expect(liveThings(doc, KIND.person)).toHaveLength(2)
})

it('liest alte Dateien mit Umlauten (vCard 2.1)', () => {
  const [c] = parseFile('BEGIN:VCARD\r\nVERSION:2.1\r\nN;CHARSET=UTF-8;ENCODING=QUOTED-PRINTABLE:M=C3=BCller;J=C3=B6rg;;;\r\nEND:VCARD')
  expect(c.name).toBe('Jörg Müller')
})

it('verbindet mit der Firma aus der Karte', async () => {
  const doc = await newBook()
  org(doc, 'Bäckerei')
  const [done] = applyPlans(doc, ME, [planFor(doc, parseFile(card('N:Lang;David;;;', 'FN:David Lang', 'ORG:Bäckerei;', 'TITLE:Bäcker'))[0])])
  expect(done.created).toBe(true)
  const [l] = linksOf(doc, done.id)
  expect([l.to === 'bäckerei' || l.from === 'bäckerei', val(l.t, 'role')]).toEqual([true, 'Bäcker'])
})
