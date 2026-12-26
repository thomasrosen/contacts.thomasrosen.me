import { describe, expect, it } from 'vitest'
import { FactCalendar, placeOf } from '@/model/factCalendar'
import { sortedFactsOf } from '@/model/factOrder'
import { createFact, isOpen, liveFacts, mediaPage, newDraft, saveFact, draftOf } from '@/model/facts'
import { ME, newBook, person } from './book'

describe('Fakten im Kalender', () => {
  it('stehen dort, wo ihre Zeit ist', () => {
    const at = (start: string, end = start) => {
      const p = placeOf({ start, end })
      return p && [p.days?.join('/') ?? p.yearly ?? '', p.months.join(), p.years.join()].filter(Boolean).join(' ')
    }
    expect(at('2027-01', '2027-03')).toBe('2027-01,2027-02,2027-03')
    expect(at('2026-12', '2027-02')).toBe('2026-12,2027-01,2027-02')
    expect(at('2027-05')).toBe('2027-05')
    expect(at('2027')).toBe('2027')
    expect(at('2027-03-21', '2027-03-31')).toBe('2027-03')
    expect(at('2027-05-03')).toBe('2027-05-03/2027-05-03')
    expect(at('2026-12-28', '2027-01-03')).toBe('2026-12-28/2027-01-03')
    expect(at('2021', '')).toBe('2021')
    expect(at('', '2027-12')).toBe('2027-12')
    expect(at('2019', '2021')).toBe('2019,2020,2021')
    expect(at('1950', '2020')).toBe('1950')
    expect(at('--05-03')).toBe('05-03')
    expect(at('')).toBe(null)
  })

  it('findet sie in einem Zeitraum', async () => {
    const doc = await newBook()
    person(doc, 'Mira Sommer', ME)
    for (const text of ['Mira will Anfang 2027 ins Kino', 'Mira kommt am 3. Mai 2027', 'Mira zieht 2027 um', 'Mira mag Käse']) createFact(doc, ME, { text })
    const facts = new FactCalendar(liveFacts(doc)), n = (from: string, to: string, days = false) => facts.within(from, to, days).length
    expect([n('2027-01-01', '2027-12-31'), n('2027-02-01', '2027-02-28'), n('2027-05-01', '2027-05-31'), n('2027-05-03', '2027-05-03', true), n('2027-02-03', '2027-02-03', true)]).toEqual([3, 1, 1, 1, 0])
    expect(facts.years()).toEqual([2027])
  })

  it('hängen auch an einem Foto oder an zwei Personen', async () => {
    const doc = await newBook()
    person(doc, 'Mira Sommer', ME)
    person(doc, 'Anna Berg')
    person(doc, 'Jonas Winter')
    const photo = mediaPage('foto-1')
    createFact(doc, ME, { draft: newDraft('Das war ein langer Tag', [photo]) })
    createFact(doc, ME, { draft: newDraft('Zusammen im Urlaub', ['anna', 'jonas']) })
    const on = (ids: string[]) => sortedFactsOf(doc, ids, { by: 'relevant', desc: true }, ME)
    const [f] = on([photo])
    expect(f.text).toBe('Das war ein langer Tag')
    expect(isOpen(f)).toBe(false)
    saveFact(doc, ME, f, { ...draftOf(doc, f), text: 'Das war ein sehr langer Tag' })
    expect(on([photo]).map((x) => x.text)).toEqual(['Das war ein sehr langer Tag'])
    expect(on(['anna', 'jonas']).map((x) => x.text)).toEqual(['Zusammen im Urlaub'])
    expect(on(['anna', ME])).toEqual([])
  })
})
