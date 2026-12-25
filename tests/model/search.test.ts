import { describe, expect, it } from 'vitest'
import { EMPTY_FILTER, filteredIds } from '@/model/filter'
import { nameRank } from '@/model/fuzzy'
import { addLink, addProp, setCore, softDeleteThing } from '@/model/ops'
import { parseTemplate, readProfile } from '@/model/profileTemplate'
import { searchAll } from '@/model/search'
import { membership, ME, newBook, org, parent, person, thing } from './book'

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
    expect(found.people.sort()).toEqual(['anna', 'clara'])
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
