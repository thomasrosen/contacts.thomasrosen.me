import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { createEvent, createSubEvent, deleteEvent, endOf, eventOf, eventsOf, eventsOnDay, firstAndLastDay, isUpcoming, joinWhen, laterDays, liveEvents, mainEventOf, moveEvents, newestFirst, ownEvents, restoreEvent, searchEvents, splitWhen, subEvents, whenText } from '@/model/events'
import { addLink, addProp, isDeleted, setDate, setDetail, setVal } from '@/model/ops'
import { eventType } from '@/model/ownHolidays'
import { specialDays, specialDaysOf } from '@/model/specialDays'
import { relevantPeople } from '@/model/together'
import { coupleCategory, date, membership, ME, newBook, org, person, thing } from './book'

let doc: Y.Doc
beforeEach(async () => {
  doc = await newBook()
  person(doc, 'Anna Becker')
  person(doc, 'Ben Krüger')
})
function event(title: string, start: string, end = '') {
  const id = createEvent(doc, ME)
  setVal(doc, ME, thing(doc, id), 'title', title)
  setDate(doc, ME, thing(doc, id), 'start', start)
  if (end) setDate(doc, ME, thing(doc, id), 'end', end)
  return id
}
const info = (id: string) => eventOf(id, thing(doc, id))

describe('Termine', () => {
  it('sind normale Termine, auch wenn früher „Reise“ dabeistand', () => {
    const id = event('Party', '2026-01-01')
    setVal(doc, ME, thing(doc, id), 'eventType', 'trip')
    expect(eventType(thing(doc, id))).toBe('')
  })

  it.each(['2015', '2015-12-05', '2015-12-05T22:00', 'T22:00', 'T22', 'TXX:30', '--12-05T22:00'])('„%s“ bleibt beim Lesen und Schreiben gleich', (s) => {
    const { date, time } = splitWhen(s)
    expect(joinWhen(date, time)).toBe(s)
  })

  it('legt ein Ende nach Mitternacht auf den nächsten Tag', () => {
    expect(endOf(info(event('Party', '2026-12-31T21:00', 'T03:00')))).toBe('2027-01-01T03:00')
    expect(endOf(info(event('Essen', '2026-12-31T18:00', 'T20:00')))).toBe('2026-12-31T20:00')
  })

  it('sortiert das Neueste nach oben, ohne Datum nach unten', () => {
    for (const [title, start] of [['a', '2020'], ['b', ''], ['c', '2026-05-01T10:00'], ['d', '2026-05-01T09:00']]) event(title, start)
    expect(liveEvents(doc).sort(newestFirst).map((e) => e.title)).toEqual(['c', 'd', 'a', 'b'])
  })

  it('weiß, was noch kommt', () => {
    const now = new Date('2026-06-15T12:00')
    expect(['2026-06-16', '2026-06-15T11:00', '2026-06-14', '2027', '2026'].map((s) => isUpcoming(info(event('x', s)), now))).toEqual([true, true, false, true, false]) // without an end it goes on until the end of its day
    expect(isUpcoming(info(event('läuft', '2026-06-15T11:00', '2026-06-15T13:00')), now)).toBe(true)
  })

  it('zeigt am Tag alles, was an ihm war', () => {
    event('Nacht', '2026-12-31T21:00', 'T03:00')
    event('Mittag', '2027-01-01T12:00')
    expect(eventsOnDay(doc, '2027-01-01').map((e) => e.title).sort()).toEqual(['Mittag', 'Nacht'])
  })

  it('findet jedes getippte Wort in Titel, Ort und Leuten', () => {
    const id = event('Sommerfest', '2026-07-04')
    addProp(doc, ME, thing(doc, id), 'guest', { value: 'ben' })
    addProp(doc, ME, thing(doc, id), 'adr', { value: 'Café Mokka' })
    event('Winterfest', '2026-12-04')
    const found = (q: string) => searchEvents(doc, liveEvents(doc), q).map((e) => e.title)
    expect(found('fest kruger')).toEqual(['Sommerfest'])
    expect(found('cafe juli')).toEqual(['Sommerfest'])
    expect(found('fest')).toHaveLength(2)
    expect(whenText(info(id))).toContain('2026')
  })
})

describe('Tage eines Termins', () => {
  const e = (start: string, end = '') => ({ start, end, startApprox: '', endApprox: '' })
  it('zählen auch, wenn er sie nur zum Teil berührt', () => {
    expect(firstAndLastDay(e('2026-12-31T20:00', 'T03:00'))).toEqual(['2026-12-31', '2027-01-01'])
    expect(firstAndLastDay(e('2026-12-31T20:00', 'T00:00'))).toEqual(['2026-12-31', '2026-12-31'])
    expect(firstAndLastDay(e('2026-12-31T20:00'))).toEqual(['2026-12-31', '2026-12-31'])
    expect(firstAndLastDay(e('2026-12'))).toBeUndefined()
    expect(laterDays(e('2026-12-30', '2027-01-01'))).toEqual(['2026-12-31', '2027-01-01'])
    expect(laterDays(e('2026-12-30'))).toEqual([])
  })
  it('stehen bei langen Terminen nur am Anfang jedes Monats', () => {
    expect(laterDays(e('2026-11-10', '2027-02-03'))).toEqual(['2026-12-01', '2027-01-01', '2027-02-01'])
  })
})

describe('Subtermine', () => {
  let main: string, part: string
  beforeEach(() => {
    main = event('Festival', '2026-07-03T16:00', '2026-07-05T20:00')
    part = createSubEvent(doc, ME, info(main), 'Einlass')
    setDate(doc, ME, thing(doc, part), 'start', '2026-07-03T15:00')
  })

  it('gehören zum Haupttermin und stehen nicht für sich in der Liste', () => {
    expect(subEvents(doc, main).map((e) => e.id)).toEqual([part])
    expect(ownEvents(doc, liveEvents(doc)).map((e) => e.id)).toEqual([main])
  })
  it('lassen sich mit verschieben', () => {
    moveEvents(doc, ME, [info(main), info(part)], 7)
    expect([info(main).start, info(main).end, info(part).start]).toEqual(['2026-07-10T16:00', '2026-07-12T20:00', '2026-07-10T15:00'])
  })
  it('werden mit gelöscht und wiederhergestellt', () => {
    deleteEvent(doc, ME, main, true)
    expect(isDeleted(thing(doc, part))).toBe(true)
    restoreEvent(doc, ME, main)
    expect(subEvents(doc, main)).toHaveLength(1)
  })
  it('zwei Termine, die Teil voneinander sind, verschwinden nicht', () => {
    setVal(doc, ME, thing(doc, main), 'partOf', part)
    expect([main, part].filter((id) => !mainEventOf(doc, info(id)))).toHaveLength(1)
  })
})

describe('Besondere Tage', () => {
  const now = new Date('2026-06-15T12:00')
  const days = () => specialDays(doc, now).map((d) => `${d.start} ${d.title}: ${d.what}`).sort()

  it('kennt Geburtstage, das letzte und das nächste Mal, mit Alter', () => {
    date(doc, 'anna', 'Geburtstag', '1990-10-04')
    date(doc, 'ben', 'Geburtstag', '--02-29')
    expect(days()).toEqual(['2026-03-01 Ben Krüger: Geburtstag', '2025-10-04 Anna Becker: 35. Geburtstag', '2026-10-04 Anna Becker: 36. Geburtstag', '2027-03-01 Ben Krüger: Geburtstag'].sort())
  })
  it('hört nach dem Tod mit den Geburtstagen auf', () => {
    date(doc, 'anna', 'Geburtstag', '1930-10-04')
    date(doc, 'anna', 'Todestag', '2020-01-02')
    expect(days()).toEqual(['2026-01-02 Anna Becker: 6. Todestag', '2027-01-02 Anna Becker: 7. Todestag'])
  })
  it('zeigt den Jahrestag eines Paars einmal, nach der Trennung nicht mehr', () => {
    const l = addLink(doc, ME, 'anna', 'ben', coupleCategory(doc))
    setDetail(doc, ME, thing(doc, l), 'start', '2020-09-01')
    date(doc, 'anna', 'Jahrestag', '2020-09-01')
    expect(days()).toEqual(['2025-09-01 Anna Becker & Ben Krüger: 5. Jahrestag', '2026-09-01 Anna Becker & Ben Krüger: 6. Jahrestag'])
    setDetail(doc, ME, thing(doc, l), 'end', '2021')
    expect(days()).toEqual([])
  })
  const inYear = (year: number) => specialDaysOf(doc, year).map((d) => d.what)
  it('zeigt Tage ohne Jahr nur zu Lebzeiten, „nameday“ auf Deutsch', () => {
    date(doc, 'anna', 'nameday', '2001-07-26')
    date(doc, 'anna', 'Geburtstag', '1930-08-04')
    date(doc, 'anna', 'Todestag', '2020-07-25')
    date(doc, 'ben', 'Namenstag', '--12-26')
    expect(inYear(1921)).toEqual([])
    expect(inYear(1930)).toEqual(['Geburt', 'Namenstag'])
    expect(inYear(1931)).toEqual(['Namenstag', '1. Geburtstag', 'Namenstag'])
    expect(inYear(2020)).toEqual(['Todestag', 'Namenstag'])
  })
  it('zeigt den Hochzeitstag, solange einer der beiden lebt und sie nicht getrennt sind', () => {
    const l = addLink(doc, ME, 'anna', 'ben', coupleCategory(doc))
    setDetail(doc, ME, thing(doc, l), 'start', '1960-09-01')
    date(doc, 'anna', 'Todestag', '2000-03-01')
    const yearly = (year: number) => inYear(year).filter((what) => what.endsWith('Jahrestag'))
    expect(yearly(1959)).toEqual([])
    expect(yearly(2010)).toEqual(['50. Jahrestag'])
    // ended by the death
    setDetail(doc, ME, thing(doc, l), 'end', '2000-03-01')
    expect(yearly(2010)).toEqual(['50. Jahrestag'])
    date(doc, 'ben', 'Todestag', '2015')
    expect([yearly(2015), yearly(2016)]).toEqual([['55. Jahrestag'], []])
    // separated before
    setDetail(doc, ME, thing(doc, l), 'end', '1990')
    expect([yearly(1990), yearly(1991)]).toEqual([['30. Jahrestag'], []])
  })
})

it('Relevante Personen: gemeinsame Termine und Organisationen, solange sich die Zeiten berühren', () => {
  for (const p of ['Clara', 'David']) person(doc, p)
  org(doc, 'Verein')
  membership(doc, 'anna', 'verein', { start: '2010', end: '2015' })
  membership(doc, 'ben', 'verein', { start: '2012' })
  membership(doc, 'clara', 'verein', { start: '2018' })
  const id = event('Party', '2026-01-01')
  for (const who of ['anna', 'ben', 'david']) addProp(doc, ME, thing(doc, id), 'guest', { value: who })
  expect(relevantPeople(doc, 'anna', []).map((p) => [p.id, p.together.orgs.length, p.together.events])).toEqual([['ben', 1, 1], ['david', 0, 1]])
  addLink(doc, ME, 'anna', 'ben', 'knows')
  expect(relevantPeople(doc, 'anna', []).map((p) => p.id)).toEqual(['david'])
  expect(eventsOf(doc, 'anna').map((e) => e.event.title)).toEqual(['Party'])
})
