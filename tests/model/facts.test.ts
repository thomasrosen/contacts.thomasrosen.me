import { describe, expect, it } from 'vitest'
import { checkFacts } from '@/model/aiTasks'
import { joinLocal } from '@/model/factLocal'
import { joinReadings, openFacts, toRead } from '@/model/factAi'
import { askAboutOld, askFacts, createFact, draftOf, isOpen, linkWords, liveFacts, moveDraft, newDraft, opinionsOf, readByRules, saveFact, suggestionsOf, type Fact } from '@/model/facts'
import { addLink, displayName, getThing, removeProp, propsOf } from '@/model/ops'
import { coupleCategory, ME, newBook, org, parent, person } from './book'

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
const again = (doc: Doc, f: Fact) => liveFacts(doc).find((x) => x.id === f.id)!
/** "Eltern: vera, uwe", "?" where nobody is sure, nothing after the colon where nobody knows */
const links = (f: Fact) => f.links.map((l) => `${l.words || '-'}: ${l.ids.map((id) => displayName(getThing(f.t.doc!, id))).join(', ')}${l.guess ? ' ?' : ''}`)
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

  it('nimmt bei gleichen Namen den wahrscheinlichsten und fragt nach', async () => {
    const doc = await book()
    const f = add(doc, 'Ben mag Kuchen')
    expect(f.about).toHaveLength(1)
    expect(isOpen(f)).toBe(true)
    const ben = f.links.find((l) => l.words === 'Ben')!
    saveFact(doc, ME, f, linkWords(draftOf(doc, f), { from: ben.at, to: ben.at + 3 }, ['ben2']))
    expect(opinions(doc, 'ben2')).toEqual(['like Kuchen'])
    expect(opinions(doc, 'ben1')).toEqual([])
    expect(isOpen(again(doc, f))).toBe(false)
  })

  it('beantwortet Fragen und schlägt den Geburtstag vor', async () => {
    const doc = await book()
    add(doc, 'Anna mag Marmelade')
    add(doc, 'Jonas mag keine Marmelade')
    expect(askFacts(doc, 'Wer mag Marmelade?', ME).people).toEqual(['anna'])
    expect(suggestionsOf(doc, add(doc, 'Anna hat am 3. Mai 1990 Geburtstag')).map((s) => s.value)).toEqual(['1990-05-03'])
  })
})

describe('Personen ohne Namen', () => {
  const open: [string, string[]][] = [
    ['Seine Eltern wohnen in Köln', ['Seine: ', 'Eltern: ', 'Köln: Köln']],
    ['Der Chef mag Kaffee', ['Chef: ', 'Kaffee: Kaffee']],
    ['Annas Nachbarin spielt Klavier', ['Annas: Anna Berg', 'Nachbarin: ', 'Klavier: Klavier']],
    ['Die beste Freundin von Jonas mag Tee', ['Freundin: ', 'Jonas: Jonas Winter', 'Tee: Tee']],
    ['Meine Kollegen mögen Kuchen', ['Kollegen: ', 'Kuchen: Kuchen']],
  ]
  for (const [text, expected] of open)
    it(text, async () => {
      const f = add(await book(), text)
      expect(links(f)).toEqual(expected)
      expect(isOpen(f)).toBe(true)
    })

  it('fragt nicht, wo nur steht, was jemand ist', async () => {
    const doc = await book()
    for (const text of ['Anna arbeitet als Lehrerin in Bonn', 'Jonas ist Arzt', 'Thomas mag Käse', 'Das kann sein, Anna mag Käse']) expect(add(doc, text).links.filter((l) => !l.ids.length || l.guess), text).toEqual([])
  })

  it('kennt Verwandte', async () => {
    const doc = await book()
    person(doc, 'Vera Berg')
    person(doc, 'Uwe Berg')
    parent(doc, { parent: 'vera', child: 'anna' })
    expect(links(add(doc, 'Annas Eltern mögen Wein'))).toEqual(['Annas: Anna Berg', 'Eltern: Vera Berg ?', 'Wein: Wein'])
    parent(doc, { parent: 'uwe', child: 'anna' })
    const f = add(doc, 'Annas Eltern mögen Wein')
    expect(links(f)).toEqual(['Annas: Anna Berg', 'Eltern: Vera Berg, Uwe Berg', 'Wein: Wein'])
    expect([...f.about].sort()).toEqual(['uwe', 'vera'])
    expect(isOpen(f)).toBe(false)
    addLink(doc, ME, 'anna', 'jonas', coupleCategory(doc), 'ab')
    expect(links(add(doc, 'Annas Partner mag Bier'))[1]).toBe('Partner: Jonas Winter')
  })

  it('weiß auf einer Seite, wer mit „sein“ gemeint ist, und danach vermutlich auch', async () => {
    const doc = await book()
    const f = add(doc, 'Seine Lieblingsfarbe ist Blau', ['jonas'])
    expect(links(f)[0]).toBe('Seine: Jonas Winter')
    expect(f.about).toEqual(['jonas'])
    expect(links(add(doc, 'Er mag Käse'))[0]).toBe('Er: Jonas Winter ?')
  })

  it('verbindet Wörter mit mehreren Personen und merkt sich, was keine Verbindung ist', async () => {
    const doc = await book()
    const text = 'Seine Eltern mögen Käse'
    let d = linkWords(newDraft(text), { from: 6, to: 12 }, ['anna', 'jonas'])
    d = linkWords(d, { from: 0, to: 5 }, ['ben1'])
    d = linkWords(d, { from: 19, to: 23 }, [])
    const id = createFact(doc, ME, { draft: d })
    const f = liveFacts(doc).find((x) => x.id === id)!
    expect(links(f)).toEqual(['Seine: Ben Klein', 'Eltern: Anna Berg, Jonas Winter'])
    expect(f.about).toEqual(['anna', 'jonas'])
    // the words move, the rest stays
    const next = `Ich weiß: ${text}`
    saveFact(doc, ME, f, moveDraft(draftOf(doc, f), next, (p) => p + 10))
    expect(links(again(doc, f))).toEqual(['Ich: Mira Sommer', 'Seine: Ben Klein', 'Eltern: Anna Berg, Jonas Winter'])
  })

  it('verbindet einen Satz auch ohne Wörter', async () => {
    const doc = await book()
    const f = add(doc, 'Mal wieder anrufen')
    expect(isOpen(f)).toBe(true)
    saveFact(doc, ME, f, { ...draftOf(doc, f), on: ['anna'] })
    expect(isOpen(again(doc, f))).toBe(false)
    expect(again(doc, f).about).toEqual(['anna'])
  })

  it('fragt bei älteren Fakten einmal nach', async () => {
    const doc = await book()
    const f = add(doc, 'Annas Bruder mag Käse')
    for (const m of f.mentions) if (!m.id) removeProp(doc, ME, f.t, m.propId)
    for (const [id] of propsOf(f.t, 'asks')) removeProp(doc, ME, f.t, id)
    expect(isOpen(again(doc, f))).toBe(false)
    askAboutOld(doc, ME)
    askAboutOld(doc, ME)
    expect(links(again(doc, f))).toEqual(['Annas: Anna Berg', 'Bruder: ', 'Käse: Käse'])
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
    const r = joinReadings(f.text, rules, answer, (id) => !['anna', 'ben1'].includes(id))
    expect(r.about).toEqual(['ben1', 'anna'])
    expect(r.mentions.map((m) => [m.words, m.thing ?? m.id ?? 'offen', m.stance ?? ''])).toEqual([['Ben', 'ben1', ''], ['Anna', 'anna', ''], ['Reis', 'Reis', ''], ['Nudeln', 'Nudel', 'dislike']])
  })

  it('fragt nach Personen, die nur die AI erkannt hat', () => {
    const text = 'Annas liebster Yogalehrer mag Tee'
    const [answer] = checkFacts({ facts: [{ n: 1, stance: 'like', mentions: [{ words: 'Annas', known: 0, person: true }, { words: 'Yogalehrer', known: 0, thing: '', person: true }], about: ['Yogalehrer'] }] }, [{ id: 'x', text, writer: '', known: [] }], 'x')
    const r = joinReadings(text, { stance: '', about: [], mentions: [{ words: 'Annas', at: 0, id: 'anna' }] }, answer)
    expect(r.mentions.map((m) => [m.words, m.id ?? '', !!m.ask])).toEqual([['Annas', 'anna', false], ['Yogalehrer', '', true]])
  })
})

describe('Das Modell auf dem Gerät', () => {
  const span = (text: string, words: string, kind: 'person' | 'org' | 'place' | 'thing') => ({ kind, from: text.indexOf(words), to: text.indexOf(words) + words.length, sure: 0.9 })
  it('ergänzt, was die Regeln nicht kennen, und ändert sonst nichts', () => {
    const text = 'Annas beste Kletterfreundin zieht mit der Bande nach Bonn'
    const r = joinLocal(
      text,
      { stance: 'does', about: ['anna'], mentions: [{ words: 'Annas', at: 0, id: 'anna' }, { words: 'Bande', at: text.indexOf('Bande'), thing: 'Bande' }, { words: 'Bonn', at: text.indexOf('Bonn'), thing: 'Bonn' }] },
      { spans: [span(text, 'Annas beste Kletterfreundin', 'person'), span(text, 'der Bande', 'person'), span(text, 'Bonn', 'place')], stance: 'like', sure: 0.99 },
      [],
    )
    expect(r.stance).toBe('does')
    expect(r.mentions.map((m) => [m.words, m.id ?? m.thing ?? '?', m.broader ?? ''])).toEqual([['Annas', 'anna', ''], ['Kletterfreundin', '?', ''], ['Bande', '?', ''], ['Bonn', 'Bonn', 'Ort']])
  })
})
