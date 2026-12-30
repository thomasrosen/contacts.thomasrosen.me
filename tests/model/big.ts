import type * as Y from 'yjs'
import { addToEvent, createEvent } from '@/model/events'
import { createFact } from '@/model/facts'
import { addLink, addProp, createThing, mergeThings, setDate, setVal } from '@/model/ops'
import { KIND } from '@/model/schema'
import invented from '../invented.json' with { type: 'json' }
import { coupleCategory, thing } from './book'

const GIVEN = [...new Set(invented.people.map((p) => p.name.split(' ')[0]))], FAMILY = [...new Set(invented.people.map((p) => p.name.split(' ').slice(1).join(' ')))]
const TOWNS = invented.towns.map(({ locality, region, country }) => ({ locality, region, country })), ORGS = invented.organisations.map((o) => o.name)
const THINGS = ['Marmelade', 'Oliven', 'Schach', 'Fahrräder', 'Pfannkuchen']

/**
 * An address book of the size of a real one after some years, made of the names in tests/invented.json with
 * numbers behind them: people with addresses, birthdays and nicknames, organisations, families, couples, friends,
 * places, events, people that were merged, and facts. For whatever only gets slow or wrong when there is a lot.
 * `me` writes all of it and is somebody in it.
 */
export function bigBook(doc: Y.Doc, me: string, size = 1) {
  const n = (x: number) => Math.round(x * size)
  const people: string[] = [me], orgs: string[] = []
  doc.transact(() => {
    for (let i = 1; i < n(270); i++) {
      const id = createThing(doc, me, KIND.person, [{ key: 'givenName', value: GIVEN[i % GIVEN.length] }, { key: 'familyName', value: `${FAMILY[i % FAMILY.length]}${Math.floor(i / GIVEN.length) || ''}` }])
      people.push(id)
      if (i % 2 === 0) addProp(doc, me, thing(doc, id), 'adr', { value: '', label: 'Zuhause', extra: { street: 'Musterweg', houseNumber: String(i), postalCode: String(10000 + i), ...TOWNS[i % TOWNS.length] } })
      if (i % 7 === 0) addProp(doc, me, thing(doc, id), 'adr', { value: '', label: 'Arbeit', extra: { street: `Hauptstraße`, houseNumber: String(i), ...TOWNS[(i + 1) % TOWNS.length], end: '2020' } })
      if (i % 3 === 0) addProp(doc, me, thing(doc, id), 'date', { label: 'Geburtstag', value: `19${50 + (i % 50)}-03-${10 + (i % 18)}` })
      if (i % 5 === 0) addProp(doc, me, thing(doc, id), 'nickname', { value: `${GIVEN[i % GIVEN.length]}i` })
    }
    for (let i = 0; i < n(150); i++) {
      const id = createThing(doc, me, KIND.org, [{ key: 'name', value: `${ORGS[i % ORGS.length]} ${i + 1}` }])
      orgs.push(id)
      if (i % 2 === 0) addProp(doc, me, thing(doc, id), 'adr', { value: '', extra: { street: 'Beispielallee', houseNumber: String(i + 1), ...TOWNS[i % TOWNS.length] } })
    }
    const couple = coupleCategory(doc), N = people.length
    for (let i = 0; i < n(700); i++) {
      const a = people[(i * 7) % N], b = people[(i * 13 + 5) % N]
      if (i % 4 === 0) addLink(doc, me, a, orgs[i % orgs.length], 'member-of', 'ab')
      else if (i % 4 === 1) addLink(doc, me, people[i % N], people[(i + 40) % N], 'parent', 'ab')
      else if (a === b) continue
      else if (i % 4 === 2) addLink(doc, me, a, b, couple)
      else addLink(doc, me, me, b, 'knows')
    }
    for (let i = 0; i < n(75); i++) createThing(doc, me, KIND.place, [{ key: 'name', value: `Aussichtspunkt ${i + 1}` }, { key: 'geo', value: `52.${100 + i},13.${100 + i}` }])
    for (let i = 0; i < n(25); i++) {
      const e = thing(doc, createEvent(doc, me))
      setVal(doc, me, e, 'title', `Sommerfest ${i + 1}`)
      setDate(doc, me, e, 'start', `20${10 + (i % 15)}-0${1 + (i % 9)}-1${i % 9}`)
      addToEvent(doc, me, e, 'guest', people[i % N])
    }
    for (let i = 0; i < n(15); i++) mergeThings(doc, me, [people[10 + i], createThing(doc, me, KIND.person, [{ key: 'givenName', value: GIVEN[i % GIVEN.length] }, { key: 'familyName', value: 'Doppelt' }])])
  })
  for (let i = 0; i < n(40); i++) {
    const text = [`${GIVEN[i % GIVEN.length]} ${FAMILY[i % FAMILY.length]} war ${2000 + (i % 25)} in ${TOWNS[i % TOWNS.length].locality} und mag ${THINGS[i % THINGS.length]}.`, `War bis zum Geburtstag seiner Mutter in ${TOWNS[i % TOWNS.length].locality}`, `Mag keine ${THINGS[i % THINGS.length]}`][i % 3]
    createFact(doc, me, { text, about: [people[1 + (i % (people.length - 1))]] })
  }
  return { people, orgs }
}
