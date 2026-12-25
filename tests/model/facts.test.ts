import { describe, expect, it } from 'vitest'
import { checkFacts } from '@/model/aiTasks'
import { joinReadings, openFacts, toRead } from '@/model/factAi'
import { askFacts, chooseMention, createFact, liveFacts, opinionsOf, readByRules, suggestionsOf } from '@/model/facts'
import { displayName, getThing } from '@/model/ops'
import { ME, newBook, org, person } from './book'

async function book() {
  const doc = await newBook()
  person(doc, 'Mira Sommer', ME)
  person(doc, 'Anna Berg')
  person(doc, 'Jonas Winter')
  person(doc, 'Ben Klein', 'ben1')
  person(doc, 'Ben Groß', 'ben2')
  org(doc, 'Radwerkstatt Nord')
  return doc
}
type Doc = Awaited<ReturnType<typeof book>>
const add = (doc: Doc, text: string, about?: string[]) => {
  const id = createFact(doc, ME, { text, about })
  return liveFacts(doc).find((f) => f.id === id)!
}
const opinions = (doc: Doc, who: string) => opinionsOf(doc, who).map((o) => `${o.stance} ${displayName(getThing(doc, o.id))}`)

describe('Fakten lesen ohne AI', () => {
  const sure: [string, string, string[]][] = [
    ['Anna mag Käse, aber hasst Oliven', 'anna', ['like Käse', 'dislike Oliven']],
    ['Marmelade mag Anna gar nicht', 'anna', ['dislike Marmelade']],
    ['Anna trinkt gern Kaffee und mag keinen Tee', 'anna', ['like Kaffee', 'dislike Tee']],
    ['Anna ist allergisch gegen Nüsse', 'anna', ['avoid Nüsse']],
    ['Anna kriegt von Erdbeeren Ausschlag', 'anna', ['avoid Erdbeeren']],
    ['Anna schwärmt von Lissabon', 'anna', ['like Lissabon']],
    ['Anna macht einen Bogen um Clowns', 'anna', ['dislike Clowns']],
    ['Anna geht gern wandern', 'anna', ['like Wandern']],
    ['Ich spiele Klavier', ME, ['can Klavier']],
  ]
  for (const [text, who, expected] of sure)
    it(text, async () => {
      const doc = await book()
      const f = add(doc, text)
      expect(f.about).toEqual([who])
      expect(opinions(doc, who)).toEqual(expected)
      expect(readByRules(doc, f).unsure).toBeUndefined()
    })

  it('weiß, wann ein Satz unklar ist', async () => {
    const doc = await book()
    for (const text of ['Anna isst lieber Reis als Nudeln', 'Früher mochte Anna Techno', 'Anna kocht gern', 'Ich weiß nicht, ob Anna Käse mag', 'Anna verzichtet auf Zucker', 'Anna isst alles außer Fisch']) add(doc, text)
    for (const text of ['Anna mag Käse', 'Jonas arbeitet seit 2021 bei Radwerkstatt Nord', 'Anna hat am 3. Mai 1990 Geburtstag', 'Ben mag Kuchen']) add(doc, text)
    expect(openFacts(doc, ME).map((o) => o.fact.text).sort()).toEqual(['Anna isst alles außer Fisch', 'Anna isst lieber Reis als Nudeln', 'Anna kocht gern', 'Anna verzichtet auf Zucker', 'Früher mochte Anna Techno', 'Ich weiß nicht, ob Anna Käse mag'])
    expect(openFacts(doc, 'anna')).toEqual([])
  })

  it('lässt einen Namen offen, den mehrere haben', async () => {
    const doc = await book()
    const f = add(doc, 'Ben mag Kuchen')
    expect(f.about).toEqual([])
    chooseMention(doc, ME, f, f.mentions.find((m) => m.words === 'Ben')!.propId, 'ben2')
    expect(opinions(doc, 'ben2')).toEqual(['like Kuchen'])
  })

  it('beantwortet Fragen und schlägt den Geburtstag vor', async () => {
    const doc = await book()
    add(doc, 'Anna mag Marmelade')
    add(doc, 'Jonas mag keine Marmelade')
    expect(askFacts(doc, 'Wer mag Marmelade?', ME).people).toEqual(['anna'])
    expect(suggestionsOf(doc, add(doc, 'Anna hat am 3. Mai 1990 Geburtstag')).map((s) => s.value)).toEqual(['1990-05-03'])
  })
})

describe('Antworten der AI', () => {
  it('schickt nur Namen mit, die im Satz stehen', async () => {
    const doc = await book()
    add(doc, 'Anna isst lieber Reis als Nudeln')
    const item = toRead(doc, openFacts(doc, ME)[0])
    expect(item.writer).toBe('Mira Sommer')
    expect(item.known.map((k) => k.name).sort()).toEqual(['Anna Berg', 'Nudeln', 'Reis'])
  })

  it('verbindet beides: Personen von den Regeln, Bedeutung von der AI', async () => {
    const doc = await book()
    const f = add(doc, 'Ben und Anna essen lieber Reis als Nudeln')
    const rules = readByRules(doc, f)
    const [answer] = checkFacts({ facts: [{ n: 1, stance: 'like', mentions: [{ words: 'Ben', known: 0, thing: 'Ben' }, { words: 'Reis', known: 0, thing: 'Reis', broader: 'Getreide' }, { words: 'Nudeln', known: 0, thing: 'Nudel', stance: 'dislike' }], about: ['Ben', 'Anna'], start: '', end: '' }] }, [{ id: f.id, text: f.text, writer: '', known: [] }], 'x')
    const r = joinReadings(f.text, rules, answer, (id) => id !== 'anna')
    expect(r.about).toEqual(['anna'])
    expect(r.mentions.map((m) => [m.words, m.thing ?? m.id ?? 'offen', m.stance ?? ''])).toEqual([['Ben', 'offen', ''], ['Anna', 'anna', ''], ['Reis', 'Reis', ''], ['Nudeln', 'Nudel', 'dislike']])
  })
})
