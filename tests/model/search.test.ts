import { describe, expect, it } from 'vitest'
import { addToEvent, createEvent } from '@/model/events'
import { askFacts, createFact, liveFacts, narrowFacts } from '@/model/facts'
import { EMPTY_FILTER, filteredIds, tokenLabel } from '@/model/filter'
import { nameRank } from '@/model/fuzzy'
import { addLink, addProp, setCore, setDate, setVal, softDeleteThing } from '@/model/ops'
import { parseTemplate, readProfile } from '@/model/profileTemplate'
import { asTokens, completions, searchAll } from '@/model/search'
import { understand } from '@/model/searchMatch'
import { date, membership, ME, newBook, org, parent, person, thing } from './book'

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
  for (const p of ['Thomas Krause', 'Thomas Müller', 'Anna Becker', 'Clara Becker', 'Selma Vogt', 'Ada Stern', 'Ömer Demir']) person(doc, p, p.toLowerCase().split(' ').pop() === 'becker' ? p.split(' ')[0].toLowerCase() : p.split(' ').pop()!.toLowerCase())
  org(doc, 'Volt')
  org(doc, 'Volt Sachsen')
  const home = (who: string, locality: string, more: Record<string, string> = {}) => addProp(doc, ME, thing(doc, who), 'adr', { value: '', label: 'Zuhause', extra: { locality, country: 'DE', ...more } })
  home('krause', 'Hoyerswerda', { region: 'Sachsen' })
  home('clara', 'Berlin', { region: 'Berlin' })
  home('anna', 'Berlin', { region: 'Berlin', end: '2020' })
  home('anna', 'Hamburg', { region: 'Hamburg', start: '2021' })
  membership(doc, 'vogt', 'volt-sachsen', { role: 'Vorstand' })
  addLink(doc, ME, 'anna', 'krause', 'knows')
  parent(doc, { parent: 'anna', child: 'clara' })
  date(doc, 'anna', 'Geburtstag', '1980-05-04')
  date(doc, 'krause', 'Geburtstag', '--05-20')
  date(doc, 'clara', 'Geburtstag', '2005-11-30')
  date(doc, 'stern', 'Todestag', '2020-02-02')
  const there = createFact(doc, ME, { text: 'Dort gibt es ein tolles Museum', about: ['adr:locality|DE|Hoyerswerda'] })
  const said = createFact(doc, ME, { text: 'Thomas Krause mag Marmelade', about: ['krause'] })
  const party = createEvent(doc, ME)
  setVal(doc, ME, thing(doc, party), 'title', 'Sommerfest')
  setDate(doc, ME, thing(doc, party), 'start', '2024-07-05')
  addToEvent(doc, ME, thing(doc, party), 'guest', 'clara')
  const find = (q: string) => searchAll(doc, q)
  const people = (q: string) => find(q).people.sort()

  it('findet, was nur verknüpft ist, und die Sache selbst zuerst', () => {
    const found = find('Hoyerswerda')
    expect(found.order[0]).toBe('places')
    expect(found.areas[0].name).toBe('Hoyerswerda')
    expect(found.facts.map((f) => f.id)).toContain(there)
    expect(found.people[0]).toBe('krause')
    expect(narrowFacts(doc, liveFacts(doc), [{ k: 'text', id: 'hoyerswerda' }]).map((f) => f.id)).toEqual([there])
    expect(askFacts(doc, 'hoyerswerda', ME).facts.map((f) => f.id)).toEqual([there])
  })
  it('stellt nach vorn, worauf mehrere Wörter passen', () => {
    expect(find('Thomas Hoyerswerda').people.slice(0, 2)).toEqual(['krause', 'müller'])
    expect(find('Volt').orgs).toEqual(['volt', 'volt-sachsen'])
    expect(find('Volt Sachsen').orgs[0]).toBe('volt-sachsen')
    expect(find('Vorstand Volt').people[0]).toBe('vogt')
  })
  it('verzeiht Tippfehler', () => {
    expect(find('hoyerswreda').areas[0].name).toBe('Hoyerswerda')
    expect(find('Thoams').people.slice(0, 2).sort()).toEqual(['krause', 'müller'])
    expect(find('xyzzy').order).toEqual([])
  })
  it('findet Umbenanntes unter dem neuen Namen, auch in Fakten', () => {
    setVal(doc, ME, thing(doc, 'krause'), 'familyName', 'Lindner')
    expect(find('Lindner').people[0]).toBe('krause')
    expect(find('Lindner').facts.map((f) => f.id)).toContain(said)
    setVal(doc, ME, thing(doc, 'krause'), 'familyName', 'Krause')
  })
  it('zeigt zuerst, was zur offenen Ansicht gehört, wenn nichts klar besser passt', () => {
    expect(searchAll(doc, 'Vorstand tolles').order[0]).toBe('people')
    expect(searchAll(doc, 'Vorstand tolles', { here: ['facts'] }).order[0]).toBe('facts')
    expect(searchAll(doc, 'Hoyerswerda', { here: ['facts'] }).order[0]).toBe('places')
  })
  it('versteht Orte, Zeiten, Namen und Verbindungen', () => {
    expect(people('Personen in Berlin')).toEqual(['anna', 'clara'])
    expect(find('Personen in Berlin').people[0]).toBe('clara')
    expect(people('Personen, die in Berlin wohnen')).toEqual(['clara'])
    expect(people('Personen in Berlin 2019')).toEqual(['anna', 'clara'])
    expect(people('Personen in Hamburg 2019')).toEqual([])
    expect(people('Personen in Sachsen oder Hamburg')).toEqual(['anna', 'krause'])
    expect(people('Personen, die im Mai Geburtstag haben')).toEqual(['anna', 'krause'])
    expect(people('people born before 1990')).toEqual(['anna'])
    expect(people('Personen über 30 Jahre')).toEqual(['anna'])
    expect(people('gestorben 2020')).toEqual(['stern'])
    expect(people('Personen A bis C')).toEqual(['anna', 'clara', 'stern'])
    expect(people('Personen O*')).toEqual(['demir'])
    expect(people('Familie von Clara')).toEqual(['anna', 'clara'])
    expect(people('Mitglied von Volt')).toEqual([])
    expect(people('Mitglied von Volt Sachsen')).toEqual(['vogt'])
    expect(people('Personen ohne Berlin')).not.toContain('clara')
    expect(find('Termine mit Clara').events.map((e) => e.id)).toEqual([party])
    expect(find('Termine Sommer 2024').events.map((e) => e.id)).toEqual([party])
    expect(find('Termine 2023').events).toEqual([])
    expect(find('Geburtstage im November').days[0].who).toEqual(['clara'])
    expect(find('Fakten mit Thomas Krause').facts.map((f) => f.id)).toEqual([said])
  })
  it('macht daraus Filter für alle Ansichten', () => {
    const { q, plain } = understand(doc, 'Personen in Berlin 2019 Becker')
    const { tokens } = asTokens(doc, q, plain)
    expect(tokens).toEqual([{ k: 'kind', id: 'person' }, { k: 'query', id: 'in:"Berlin"' }, { k: 'query', id: 'date:2019' }, { k: 'text', id: 'Becker' }])
    expect(filteredIds(doc, { ...EMPTY_FILTER, tokens }).sort()).toEqual(['anna', 'clara'])
    expect(tokens.map((t) => tokenLabel(doc, t))).toEqual(['Personen', 'in Berlin', '2019', '„Becker“'])
  })
  it('schlägt Namen vor, die weitergehen', () => {
    expect(completions(doc, 'Fotos mit Cla')).toEqual(['Fotos mit Clara Becker'])
    expect(completions(doc, 'Personen in Hoy')).toEqual(['Personen in Hoyerswerda'])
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
