import { describe, expect, it } from 'vitest'
import { whenText, readWhen } from '@/model/factWhen'
import { createFact, liveFacts } from '@/model/facts'
import { sortFacts, sortedFactsOf } from '@/model/factOrder'
import { createThing, displayName, getThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { date, ME, newBook, person } from './book'

/** a Saturday */
const TODAY = new Date(2026, 11, 26)
const read = (text: string) => {
  const w = readWhen(text, TODAY)
  return w ? `${text.slice(w.from, w.to)}: ${w.start ?? ''}/${w.end ?? ''}` : ''
}

describe('Zeitangaben in Fakten', () => {
  const cases: [string, string][] = [
    ['Mira würde gerne den Narnia-Film, der Anfang 2027 rauskommt, schauen', 'Anfang 2027: 2027-01/2027-03'],
    ['Kommt Ende März 2027', 'Ende März 2027: 2027-03-21/2027-03-31'],
    ['Mitte des Jahres 2027 zieht Anna um', 'Mitte des Jahres 2027: 2027-05/2027-08'],
    ['Seit Mitte 2020 in Bonn', 'Seit Mitte 2020: 2020-05/'],
    ['bis Ende 2027 in Elternzeit', 'bis Ende 2027: /2027-12'],
    ['Jonas wohnt seit 2021 in Bonn', 'seit 2021: 2021/'],
    ['wohnt seit drei Jahren in Bonn', 'seit drei Jahren: 2023/'],
    ['studierte von 2019 bis 2021', '2019 bis 2021: 2019/2021'],
    ['Anna hat am 3. Mai Geburtstag', '3. Mai: --05-03/--05-03'],
    ['Anna kommt am 3. Mai', '3. Mai: 2027-05-03/2027-05-03'],
    ['geboren am 3.5.1990', '3.5.1990: 1990-05-03/1990-05-03'],
    ['3. bis 5. Mai 2027 in Rom', '3. bis 5. Mai 2027: 2027-05-03/2027-05-05'],
    ['Sommer 2027 nach Rom', 'Sommer 2027: 2027-06/2027-08'],
    ['Winter 2026/27 im Süden', 'Winter 2026/27: 2026-12/2027-02'],
    ['nächsten Sommer nach Rom', 'nächsten Sommer: 2027-06/2027-08'],
    ['letzten Sommer in Rom', 'letzten Sommer: 2026-06/2026-08'],
    ['will im Januar ins Kino', 'Januar: 2027-01/2027-01'],
    ['fährt im Januar gern Ski', ''],
    ['Anfang nächsten Jahres ins Kino', 'Anfang nächsten Jahres: 2027-01/2027-03'],
    ['nächste Woche ins Kino', 'nächste Woche: 2026-12-28/2027-01-03'],
    ['will in drei Wochen los', 'in drei Wochen: 2027-01-11/2027-01-17'],
    ['Morgen gehts los, am Morgen', ''],
    ['geht morgen ins Kino', 'morgen: 2026-12-27/2026-12-27'],
    ['will nächsten Montag los', 'nächsten Montag: 2026-12-28/2026-12-28'],
    ['Q1 2027 fertig', 'Q1 2027: 2027-01/2027-03'],
    ['verdient 2000 Euro', ''],
    ['mag Marmelade', ''],
    ['Straße 5, Ärzte kommen 2028', '2028: 2028/2028'],
  ]
  for (const [text, expected] of cases) it(text, () => expect(read(text)).toBe(expected))

  it('schreibt Zeiträume kurz', () => {
    expect(whenText({ start: '2027-01', end: '2027-03' })).toBe('Jan. – März 2027')
    expect(whenText({ start: '2027-03-21', end: '2027-03-31' })).toBe('21. – 31. März 2027')
    expect(whenText({ start: '2026-12', end: '2027-02' })).toBe('Dez. 2026 – Feb. 2027')
    expect(whenText({ start: '2021' })).toBe('seit 2021')
  })
})

describe('Fakten nach Relevanz', () => {
  const iso = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10)
  const by = (doc: Awaited<ReturnType<typeof newBook>>) => liveFacts(doc).map((f) => f.text)

  it('versteht Person, Thema und Zeitraum', async () => {
    const doc = await newBook()
    person(doc, 'Mira Sommer', ME)
    person(doc, 'Jonas Winter')
    createFact(doc, ME, { text: 'Jonas würde gerne den Narnia-Film, der Anfang 2027 rauskommt, schauen' })
    const [f] = liveFacts(doc)
    expect(f.about).toEqual(['jonas'])
    expect(f.stance).toBe('wish')
    expect(f.links.map((l) => displayName(getThing(doc, l.ids[0])))).toEqual(['Jonas Winter', 'Narnia'])
    expect([f.start, f.end]).toEqual(['2027-01', '2027-03'])
  })

  it('zeigt oben, was bald ansteht, was dazu gehört und wen man trifft', async () => {
    const doc = await newBook()
    for (const [name, id] of [['Mira Sommer', ME], ['Jonas Winter', 'jonas'], ['Anna Berg', 'anna'], ['Ben Klein', 'ben']]) person(doc, name, id)
    const d = iso(5).split('-').reverse().map(Number).join('.')
    for (const text of ['Jonas mag Narnia', 'Jonas kennt Anna aus der Schule', `Jonas will am ${d} den Film Narnia schauen`, 'Jonas mag Käse', 'Jonas mochte 2019 Techno', 'Jonas kennt Ben']) createFact(doc, ME, { text })
    const event = createThing(doc, ME, KIND.event, [{ key: 'title', value: 'Brunch' }, { key: 'guest', value: ME }, { key: 'guest', value: 'anna' }, { key: 'guest', value: 'jonas' }], 'e')
    date(doc, event, 'Beginn', iso(2))
    const order = sortedFactsOf(doc, ['jonas'], { by: 'relevant', desc: true }, ME).map((f) => f.text)
    expect(order.slice(0, 3).sort()).toEqual(['Jonas kennt Anna aus der Schule', 'Jonas mag Narnia', `Jonas will am ${d} den Film Narnia schauen`].sort())
    expect(sortFacts(doc, liveFacts(doc), { by: 'text', desc: false }, ME).map((f) => f.text)).toEqual(by(doc).sort((a, b) => a.localeCompare(b, 'de')))
    expect(sortedFactsOf(doc, ['jonas'], { by: 'relevant', desc: false }, ME).map((f) => f.text)).toEqual(order.reverse())
  })

  it('zeigt vor einem Geburtstag, was sich jemand wünscht', async () => {
    const doc = await newBook()
    for (const [name, id] of [['Mira Sommer', ME], ['Jonas Winter', 'jonas'], ['Anna Berg', 'anna']]) person(doc, name, id)
    date(doc, 'anna', 'Geburtstag', `1990${iso(6).slice(4)}`)
    for (const text of ['Anna wünscht sich eine Lampe', 'Jonas wünscht sich ein Fahrrad']) createFact(doc, ME, { text })
    expect(sortFacts(doc, liveFacts(doc), { by: 'relevant', desc: true }, ME)[0].text).toBe('Anna wünscht sich eine Lampe')
  })

  it('bleibt schnell', async () => {
    const doc = await newBook()
    person(doc, 'Mira Sommer', ME)
    doc.transact(() => {
      for (let i = 0; i < 300; i++) person(doc, `Name${i} Berg`, `p${i}`)
      for (let i = 0; i < 2000; i++) createThing(doc, ME, KIND.fact, [{ key: 'text', value: `Name${i % 300} will Anfang 2027 Ding ${i}` }, { key: 'about', value: `p${i % 300}` }])
    })
    const facts = liveFacts(doc), t1 = performance.now()
    sortFacts(doc, facts, { by: 'relevant', desc: true }, ME)
    expect(performance.now() - t1).toBeLessThan(1000)
  })
})
