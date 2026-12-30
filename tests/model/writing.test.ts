import * as Y from 'yjs'
import { beforeAll, describe, expect, test } from 'vitest'
import { ACTIONS, runAction, type Context, type Library } from '@/api'
import { ALL } from '@/api/permissions'
import { knownNames } from '@/model/factNames'
import { createFact, liveFacts, newDraft, readDraft } from '@/model/facts'
import { createThing, setVal, softDeleteThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { bigBook } from './big'
import { newBook, thing } from './book'

/*
 * While something is written, the lists the app keeps (all names, places, facts, families) must not be made anew
 * for every word that is read in between. With a real address book that took a server more than the 30 seconds
 * it has for one request: no fact could be added through the API any more, and a batch lost its other steps
 * with it. A fact took 14 to 32 seconds here before; the limits below leave room for slow machines.
 */

const SLOW = 3000
const nothing = () => Promise.reject(new Error('no library here'))
const library: Library = { all: () => [], change: nothing, add: nothing, text: nothing, versions: nothing, mentions: async () => [], reading: async () => [], dated: async () => [], piles: async () => [], write: nothing, exif: nothing, data: nothing, cut: nothing }
const took = async (f: () => unknown) => {
  const from = performance.now()
  await f()
  return performance.now() - from
}

describe('In einem großen Adressbuch', () => {
  let doc: Y.Doc, me: string, people: string[]
  beforeAll(async () => {
    doc = await newBook()
    me = createThing(doc, 'sam', KIND.person, [{ key: 'givenName', value: 'Sam' }, { key: 'familyName', value: 'Winter' }])
    people = bigBook(doc, me).people
  })
  const c = (): Context => ({ doc, user: me, library, may: (p) => ALL.includes(p) })

  test('ist ein neuer Fakt sofort da, auch einer mit Verwandten, Ort und Zeit', async () => {
    for (const input of [{ text: 'Ist viel unterwegs', about: [people[3]] }, { text: 'Anna Becker und Max sind mit Selma und seiner Mutter in Berlin unterwegs' }, { text: 'Ist an Silvester 2026 auf 2027 mit seinem Freund in Köln', about: [people[7]] }]) {
      let made: { id?: string } = {}
      expect(await took(async () => (made = (await runAction(ACTIONS, c(), 'create_fact', input)) as typeof made)), input.text).toBeLessThan(SLOW)
      expect(liveFacts(doc).some((f) => f.id === made.id)).toBe(true)
    }
  })

  test('ist ein geänderter Fakt sofort da', async () => {
    const { id } = (await runAction(ACTIONS, c(), 'create_fact', { text: 'Mag Schach', about: [people[4]] })) as { id: string }
    expect(await took(() => runAction(ACTIONS, c(), 'change_fact', { id, text: 'Mag Schach und war 2019 mit seiner Mutter in Hamburg' }))).toBeLessThan(SLOW)
  })

  test('wird auch mitten im Schreiben nicht alles für jedes Wort neu berechnet', async () => {
    const ms = await took(() =>
      doc.transact(() => {
        createThing(doc, me, KIND.topic, [{ key: 'label', value: 'Pfannkuchen mit Marmelade' }])
        readDraft(doc, me, newDraft('Anna Becker und Max sind mit Selma und seiner Mutter in Berlin unterwegs'))
        // one inside the other, as when several are added at once
        createFact(doc, me, { text: 'Ist wieder in Hamburg', about: [people[5]] })
      }),
    )
    expect(ms).toBeLessThan(SLOW)
  })
})

test('Was mitten im Schreiben gelesen wird, stimmt nach jedem Schritt', async () => {
  const doc = await newBook()
  const me = createThing(doc, 'sam', KIND.person, [{ key: 'givenName', value: 'Sam' }, { key: 'familyName', value: 'Beispiel' }])
  bigBook(doc, me, 0.05)
  const named = (name: string) => knownNames(doc).some((k) => k.name === name)
  doc.transact(() => {
    const before = liveFacts(doc).length
    // nothing was written in between: the same list, not one made anew
    expect(liveFacts(doc)).toBe(liveFacts(doc))
    const id = createFact(doc, me, { text: 'Sam Beispiel mag Pfannkuchen' })
    expect(liveFacts(doc)).toHaveLength(before + 1)
    expect(liveFacts(doc).find((f) => f.id === id)?.about).toEqual([me])
    softDeleteThing(doc, me, id)
    expect(liveFacts(doc)).toHaveLength(before)
    expect(named('Nele Beispiel')).toBe(false)
    setVal(doc, me, thing(doc, me), 'givenName', 'Nele')
    expect(named('Nele Beispiel')).toBe(true)
  })
  // and afterwards, when the usual memory is back
  expect(named('Nele Beispiel')).toBe(true)
  expect(named('Sam Beispiel')).toBe(false)
})
