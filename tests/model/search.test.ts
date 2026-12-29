import { describe, expect, it } from 'vitest'
import { askFacts, liveFacts, narrowFacts } from '@/model/facts'
import { EMPTY_FILTER, filteredIds, tokenLabel } from '@/model/filter'
import { nameRank } from '@/model/fuzzy'
import { addLink, addProp, setCore, setVal, softDeleteThing } from '@/model/ops'
import { parseTemplate, readProfile } from '@/model/profileTemplate'
import { asTokens, completions, searchAll } from '@/model/search'
import { understand } from '@/model/searchMatch'
import { addInvented, membership, ME, newBook, org, parent, person, thing } from './book'

describe('Namen finden', () => {
  it.each(['thomas', 'THOM', 'Müller', 'muller', 'thoam', 'tomas', 'müler', 'mül tho', 'thomas müller'])('„%s“ findet Thomas Müller', (q) => expect(nameRank(['Thomas Müller'], q)).not.toBe(null))
  it.each(['anna', 'tom hanks', 'xyz', 'mal'])('„%s“ findet ihn nicht', (q) => expect(nameRank(['Thomas Müller'], q)).toBe(null))
  it('Genaues steht vor Ungefährem', () => {
    const rank = (name: string) => nameRank([name], 'anna')!
    expect(rank('Anna Becker')).toBeLessThan(rank('Becker Hanna'))
  })
})

describe('Suche und Filter', async () => {
  const doc = await newBook()
  for (const p of ['Anna Becker', 'Ben Krüger', 'Clara Becker', 'Weg Becker']) person(doc, p)
  org(doc, 'Beckerei')
  parent(doc, { parent: 'anna', child: 'clara' })
  addLink(doc, ME, 'anna', 'ben', 'knows')
  membership(doc, 'ben', 'beckerei')
  setCore(doc, 'ben', true)
  addProp(doc, ME, thing(doc, 'ben'), 'note', { value: 'spielt Schach', text: true })
  softDeleteThing(doc, ME, 'weg')
  const ids = (f: Partial<typeof EMPTY_FILTER>, opts = {}) => filteredIds(doc, { ...EMPTY_FILTER, ...f }, opts).sort()

  it('findet Personen und Organisationen, Gelöschtes nicht', () => {
    const found = searchAll(doc, 'becker')
    // Ben has nothing of it in the name: only through whom Ben knows, so last
    expect(found.people.slice(0, 2).sort()).toEqual(['anna', 'clara'])
    expect(found.people.slice(2)).toEqual(['ben'])
    expect(found.orgs).toEqual(['beckerei'])
  })
  it('filtert nach Name, Kategorie, Kern, Art und Text', () => {
    expect(ids({})).toEqual(['anna', 'beckerei', 'ben', 'clara'])
    expect(ids({ query: 'becker' })).toEqual(['anna', 'beckerei', 'clara'])
    expect(ids({ categories: ['knows'] })).toEqual(['anna', 'ben'])
    expect(ids({ coreOnly: true })).toEqual(['ben'])
    expect(ids({ tokens: [{ k: 'kind', id: 'org' }] })).toEqual(['beckerei'])
    expect(ids({ tokens: [{ k: 'text', id: 'schach' }] })).toEqual(['ben'])
    expect(ids({ tokens: [{ k: 'family', id: 'clara' }] })).toEqual(['anna', 'clara'])
  })
  it('zeigt im Graphen Organisationen nur auf Wunsch und im Papierkorb nur Gelöschtes', () => {
    expect(ids({}, { graph: true })).toEqual(['anna', 'ben', 'clara'])
    expect(ids({ showOrgs: true }, { graph: true })).toContain('beckerei')
    expect(ids({}, { trash: true })).toEqual(['weg'])
  })
})

describe('Suche durch Verknüpfungen', async () => {
  const doc = await newBook()
  const { facts, events } = addInvented(doc)
  const find = (q: string) => searchAll(doc, q)
  const people = (q: string) => find(q).people.sort()

  it('findet, was nur verknüpft ist, und die Sache selbst zuerst', () => {
    const found = find('Berlin')
    expect(found.order[0]).toBe('places')
    expect(found.areas[0].name).toBe('Berlin')
    expect(found.facts.map((f) => f.id)).toContain(facts.museum)
    expect(found.people[0]).toBe('laura')
    expect(narrowFacts(doc, liveFacts(doc), [{ k: 'text', id: 'berlin' }]).map((f) => f.id)).toEqual([facts.museum])
    expect(askFacts(doc, 'berlin', ME).facts.map((f) => f.id)).toEqual([facts.museum])
  })
  it('stellt nach vorn, worauf mehrere Wörter passen', () => {
    expect(find('Laura Berlin').people.slice(0, 2)).toEqual(['laura', 'laura-m'])
    expect(find('Stadtchor').orgs).toEqual(['stadtchor', 'stadtchor-nord', 'stadtchor-süd'])
    expect(find('Stadtchor Nord').orgs[0]).toBe('stadtchor-nord')
    expect(find('Vorstand Stadtchor').people[0]).toBe('selma')
  })
  it('verzeiht Tippfehler', () => {
    expect(find('beriln').areas[0].name).toBe('Berlin')
    expect(find('Luara').people.slice(0, 2).sort()).toEqual(['laura', 'laura-m'])
    expect(find('xyzzy').order).toEqual([])
  })
  it('findet Umbenanntes unter dem neuen Namen, auch in Fakten', () => {
    setVal(doc, ME, thing(doc, 'laura'), 'familyName', 'Lindner')
    expect(find('Lindner').people[0]).toBe('laura')
    expect(find('Lindner').facts.map((f) => f.id)).toContain(facts.marmelade)
    setVal(doc, ME, thing(doc, 'laura'), 'familyName', 'Neumann')
  })
  it('zeigt zuerst, was zur offenen Ansicht gehört, wenn nichts klar besser passt', () => {
    expect(searchAll(doc, 'Vorstand tolles').order[0]).toBe('people')
    expect(searchAll(doc, 'Vorstand tolles', { here: ['facts'] }).order[0]).toBe('facts')
    expect(searchAll(doc, 'Berlin', { here: ['facts'] }).order[0]).toBe('places')
  })
  it('versteht Orte, Zeiten, Namen und Verbindungen', () => {
    expect(people('Personen in Köln')).toEqual(['anna', 'clara'])
    expect(find('Personen in Köln').people[0]).toBe('clara')
    expect(people('Personen, die in Köln wohnen')).toEqual(['clara'])
    expect(people('Personen in Köln 2019')).toEqual(['anna', 'clara'])
    expect(people('Personen in Hamburg 2019')).toEqual([])
    expect(people('Personen in Nordrhein-Westfalen oder Berlin')).toEqual(['anna', 'clara', 'laura'])
    expect(people('Personen, die im Mai Geburtstag haben')).toEqual(['anna', 'laura'])
    expect(people('people born before 1990')).toEqual(['anna', 'erika'])
    expect(people('Personen über 30 Jahre')).toEqual(['anna', 'erika', 'max'])
    expect(people('gestorben 2020')).toEqual(['ada'])
    expect(people('Personen A bis C')).toEqual(['ada', 'anna', 'clara'])
    expect(people('Personen O*')).toEqual(['ömer'])
    expect(people('Familie von Clara')).toEqual(['anna', 'clara'])
    expect(people('Mitglied von Stadtchor')).toEqual([])
    expect(people('Mitglied von Stadtchor Nord')).toEqual(['selma'])
    expect(people('Personen ohne Köln')).not.toContain('clara')
    expect(find('Termine mit Clara').events.map((e) => e.id)).toEqual([events.sommerfest])
    expect(find('Termine Sommer 2024').events.map((e) => e.id)).toEqual([events.sommerfest])
    expect(find('Termine 2023').events).toEqual([])
    expect(find('Geburtstage im November').days[0].who).toEqual(['clara'])
    expect(find('Fakten mit Laura Neumann').facts.map((f) => f.id)).toEqual([facts.marmelade])
  })
  it('macht daraus Filter für alle Ansichten', () => {
    const { q, plain } = understand(doc, 'Personen in Köln 2019 Becker')
    const { tokens } = asTokens(doc, q, plain)
    expect(tokens).toEqual([{ k: 'kind', id: 'person' }, { k: 'query', id: 'in:"Köln"' }, { k: 'query', id: 'date:2019' }, { k: 'text', id: 'Becker' }])
    expect(filteredIds(doc, { ...EMPTY_FILTER, tokens }).sort()).toEqual(['anna', 'clara'])
    expect(tokens.map((t) => tokenLabel(doc, t))).toEqual(['Personen', 'in Köln', '2019', '„Becker“'])
  })
  it('schlägt Namen vor, die weitergehen', () => {
    expect(completions(doc, 'Fotos mit Cla')).toEqual(['Fotos mit Clara Becker'])
    expect(completions(doc, 'Personen in Berl')).toEqual(['Personen in Berlin'])
    expect(completions(doc, 'Cla')).toEqual([])
  })
})

describe('Vorlagen für Online-Profile', () => {
  it('gehen in beide Richtungen', () => {
    expect(readProfile('instagram.com/%', 'annabecker')).toMatchObject({ user: 'annabecker', url: 'https://instagram.com/annabecker' })
    expect(readProfile('instagram.com/%', 'https://www.instagram.com/annabecker/?hl=de')).toMatchObject({ user: 'annabecker', isUrl: true })
    expect(readProfile('(?<L>[a-z-]+).wikipedia.org/wiki/(?<U>[^/?#]+)', 'https://en.m.wikipedia.org/wiki/Bonn')).toMatchObject({ user: 'Bonn', lang: 'en' })
  })
  it('melden Fehler statt abzustürzen', () => {
    for (const bad of ['x.org/(?<U>[', 'x.org/(?<Q>a)', '(((']) expect(() => parseTemplate(bad)).not.toThrow()
    expect(parseTemplate('x.org/(?<Q>a)').error).toBeTruthy()
  })
})
