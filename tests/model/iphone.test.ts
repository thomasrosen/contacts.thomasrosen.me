import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { applyEvent, createFromICS, eventData, matchGuestEmails, readICS, standIn, toICS, type Extras, type Mails } from '@/model/caldav'
import { applyCard, createFromCard, modelOf, parseVCard, toVCard } from '@/model/carddav'
import { createEvent, eventOf, eventPeople, eventPlace } from '@/model/events'
import { addProp, displayName, historyOf, linksOf, liveThings, propsOf, propValue, setDate, setVal, val } from '@/model/ops'
import { KIND } from '@/model/schema'
import { content, date, membership, ME, newBook, org, person, thing } from './book'

let doc: Y.Doc
beforeEach(async () => {
  doc = await newBook()
  person(doc, 'Anna Becker')
  person(doc, 'Ben Krüger')
})
const anna = () => thing(doc, 'anna')
const values = (key: string, who = 'anna') => propsOf(thing(doc, who), key).map(([, p]) => [p.get('label') ?? '', propValue(p)])

describe('Kontakte auf dem iPhone', () => {
  beforeEach(() => {
    org(doc, 'Bäckerei; Müller, Söhne', 'baeckerei')
    membership(doc, 'anna', 'baeckerei', { role: 'Chefin' }, 'works-at')
    addProp(doc, ME, anna(), 'tel', { value: '+49 151 1234', label: 'Mobil', comment: 'nur abends' })
    addProp(doc, ME, anna(), 'tel', { value: '0228 99', label: 'Werkstatt' })
    addProp(doc, ME, anna(), 'email', { value: 'anna@example.org', label: 'Privat' })
    addProp(doc, ME, anna(), 'url', { value: 'https://example.org/a,b', label: 'Webseite' })
    addProp(doc, ME, anna(), 'adr', { value: 'Bei Oma', label: 'Privat', extra: { street: 'Hauptstraße', houseNumber: '5a', postalCode: '50667', locality: 'Köln', country: 'DE', neighbourhood: 'Altstadt' } })
    addProp(doc, ME, anna(), 'social', { value: 'annabecker', label: 'Instagram' })
    addProp(doc, ME, anna(), 'note', { value: 'Mag Tee,\nkeinen Kaffee; 😀', text: true })
    date(doc, 'anna', 'Geburtstag', '--10-04')
    date(doc, 'anna', 'Jahrestag', '2015-06-01')
    date(doc, 'anna', 'Umzug', '2019')
  })
  /** The card as the iPhone has it, edited there and sent back. */
  const edit = (change: (card: string) => string) => {
    const card = toVCard('anna', modelOf(doc, 'anna', anna()))
    const sent = change(card)
    applyCard(doc, 'ben', 'anna', parseVCard(card), parseVCard(sent))
  }

  it('ändern nichts, wenn das iPhone die Karte unverändert zurückschickt', () => {
    const before = content(doc)
    edit((card) => card)
    expect(content(doc)).toEqual(before)
  })

  it('zeigen alles, was dort Platz hat', () => {
    const card = toVCard('anna', modelOf(doc, 'anna', anna())).replaceAll('\r\n ', '')
    expect(card).toContain('N:Becker;Anna;;;')
    expect(card).toContain('ORG:Bäckerei\\; Müller\\, Söhne;')
    expect(card).toContain('TITLE:Chefin')
    expect(card).toContain('TEL;type=CELL:+49 151 1234')
    expect(card).toContain('X-ABLabel:Werkstatt')
    expect(card).toContain('Hauptstraße 5a;Köln;;50667;Deutschland')
    expect(card).toContain('BDAY;X-APPLE-OMIT-YEAR=1604;value=date:1604-10-04')
    expect(card).not.toContain('2019') // only a year: the iPhone has no place for it
    for (const line of card.split('\r\n')) expect(line).not.toContain('\n')
  })

  it('übernehmen nur, was dort geändert wurde', () => {
    edit((card) => card.replace('+49 151 1234', '+49 151 5678').replace('N:Becker;Anna', 'N:Becker;Anne'))
    expect(displayName(anna())).toBe('Anne Becker')
    expect(values('tel')).toEqual([['Mobil', '+49 151 5678'], ['Werkstatt', '0228 99']])
    const tel = propsOf(anna(), 'tel')[0][1]
    expect(tel.get('comment')).toBe('nur abends')
    expect(tel.get('updatedBy')).toBe('ben')
    expect(historyOf(tel).map((h) => h.value)).toEqual(['+49 151 1234'])
    expect(values('date')).toEqual([['Geburtstag', '--10-04'], ['Jahrestag', '2015-06-01'], ['Umzug', '2019']])
    expect(propsOf(anna(), 'adr')[0][1].get('neighbourhood')).toBe('Altstadt')
  })

  it('verlieren nichts, was gleichzeitig in der App geändert wurde', () => {
    const card = toVCard('anna', modelOf(doc, 'anna', anna()))
    addProp(doc, ME, anna(), 'email', { value: 'neu@example.org' })
    setVal(doc, ME, anna(), 'familyName', 'Wolf')
    applyCard(doc, 'ben', 'anna', parseVCard(card), parseVCard(card.replace('N:Becker;Anna', 'N:Becker;Anne')))
    expect(displayName(anna())).toBe('Anne Wolf')
    expect(values('email')).toHaveLength(2)
  })

  it('löschen, umbenennen und ergänzen einzelne Einträge', () => {
    edit((card) => card.replace('EMAIL;type=INTERNET;type=HOME:anna@example.org\r\n', '').replace('X-ABLabel:Werkstatt', 'X-ABLabel:Laden').replace('END:VCARD', 'TEL;type=WORK:110\r\nEND:VCARD'))
    expect(values('email')).toEqual([])
    expect(values('tel')).toEqual([['Mobil', '+49 151 1234'], ['Laden', '0228 99'], ['Arbeit', '110']])
  })

  it('kommen auch neu vom iPhone', () => {
    createFromCard(doc, ME, 'NEU-1', parseVCard('BEGIN:VCARD\r\nVERSION:3.0\r\nN:Lang;David;;;\r\nFN:David Lang\r\nTEL;type=CELL;type=pref:0151\r\nEND:VCARD\r\n'))
    expect(displayName(thing(doc, 'NEU-1'))).toBe('David Lang')
    expect(values('tel', 'NEU-1')).toEqual([['Mobil', '0151']])
    expect(linksOf(doc, 'NEU-1')).toEqual([])
  })
})

describe('Termine auf dem iPhone', () => {
  const mails: Mails = { idOf: (m) => ({ 'anna@example.org': 'anna' })[m], mailOf: (id) => ({ anna: 'anna@example.org' })[id] }
  const viewer = { id: 'anna', name: 'Anna Becker', mail: 'anna@example.org' }
  let id: string
  beforeEach(() => {
    id = createEvent(doc, ME, { id: 'anna', role: 'guest' })
    setVal(doc, ME, thing(doc, id), 'title', 'Konzert')
    setDate(doc, ME, thing(doc, id), 'start', '2026-12-22T21:00')
  })
  const t = () => thing(doc, id)
  const file = (extras: Extras = {}) => toICS(id, eventData(doc, id, t(), mails, extras)!, viewer)
  const edit = (change: (ics: string) => string) => {
    const data = eventData(doc, id, t(), mails, {})!, before = toICS(id, data, viewer)
    return applyEvent(doc, 'anna', id, mails, data, before, readICS(change(before)), {})
  }

  it('ändern nichts, wenn der Kalender sie unverändert zurückschickt', () => {
    addProp(doc, ME, t(), 'adr', { value: 'Philharmonie', extra: { locality: 'Köln', country: 'DE' } })
    addProp(doc, ME, t(), 'note', { value: 'Karten; zwei, Reihe 5\nPünktlich', text: true })
    addProp(doc, ME, t(), 'guest', { value: 'ben' })
    const before = content(doc)
    edit((ics) => ics)
    expect(content(doc)).toEqual(before)
  })

  it('stehen dort zur Uhrzeit am Ort, ohne Ende eine Stunde lang', () => {
    expect(file()).toContain('DTSTART:20261222T210000\r\n')
    expect(file()).toContain('DTEND:20261222T220000\r\n')
  })

  it('bleiben ohne Ende, auch wenn sie verschoben werden', () => {
    edit((ics) => ics.replace('DTSTART:20261222T21', 'DTSTART:20261223T19').replace('DTEND:20261222T22', 'DTEND:20261223T20'))
    const { start, end } = eventOf(id, t())
    expect([start, end]).toEqual(['2026-12-23T19:00', ''])
  })

  it('ganztägig nennt die Datei den Tag danach als Ende, die App den letzten', () => {
    setDate(doc, ME, t(), 'start', '2026-12-24')
    setDate(doc, ME, t(), 'end', '2026-12-26')
    expect(file()).toContain('DTEND;VALUE=DATE:20261227')
    edit((ics) => ics.replace('DTEND;VALUE=DATE:20261227', 'DTEND;VALUE=DATE:20261228'))
    expect(eventOf(id, t()).end).toBe('2026-12-27')
  })

  it('ohne bekannten Tag sind sie nicht im Kalender', () => {
    for (const start of ['2026', '2026-12', '--12-24', '']) {
      setDate(doc, ME, t(), 'start', start)
      expect(eventData(doc, id, t(), mails, {})).toBe(null)
    }
  })

  it('erkennen Gäste ohne E-Mail-Adresse wieder und entfernen nur, wer entfernt wurde', () => {
    addProp(doc, ME, t(), 'guest', { value: 'ben' })
    expect(file().replaceAll('\r\n ', '')).toContain(standIn('ben', 'Ben Krüger'))
    edit((ics) => ics.replaceAll('\r\n ', '').split('\r\n').filter((l) => !l.includes('ben.krueger')).join('\r\n'))
    expect(eventPeople(doc, t(), 'guest').map((p) => p.id)).toEqual(['anna'])
  })

  it('heben fremde Adressen auf, bis sie jemandem gehören', () => {
    edit((ics) => ics.replace('END:VEVENT', 'ORGANIZER:mailto:anna@example.org\r\nATTENDEE;CN="Clara":mailto:clara@example.org\r\nEND:VEVENT'))
    expect(propsOf(t(), 'guestEmail').map(([, p]) => propValue(p))).toEqual(['clara@example.org'])
    matchGuestEmails(doc, { idOf: (m) => (m === 'clara@example.org' ? 'ben' : undefined), mailOf: () => undefined })
    expect(propsOf(t(), 'guestEmail')).toEqual([])
    expect(eventPeople(doc, t(), 'guest').map((p) => p.id).sort()).toEqual(['anna', 'ben'])
  })

  it('kommen auch neu vom iPhone, mit Zeitzone und Ort', () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:x', 'SUMMARY:Essen', 'DTSTART:20260701T180000Z', 'DTEND:20260701T200000Z', 'LOCATION:Hauptstraße 5\\, 50667 Köln', 'RRULE:FREQ=WEEKLY', 'BEGIN:VALARM', 'TRIGGER:-PT1H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n')
    const read = readICS(ics)
    expect(read.own).toContain('TRIGGER:-PT1H')
    createFromICS(doc, 'anna', 'neu', mails, read)
    const e = eventOf('neu', thing(doc, 'neu'))
    expect([e.title, e.start, e.end]).toEqual(['Essen', '2026-07-01T20:00', '2026-07-01T22:00'])
    expect(eventPlace(e.t)).toContain('50667 Köln')
    expect(val(e.t, 'rrule')).toBe('FREQ=WEEKLY')
    expect(eventPeople(doc, e.t, 'guest').map((p) => p.id)).toEqual(['anna'])
    expect(liveThings(doc, KIND.event)).toHaveLength(2)
  })

  it.each(['', 'BEGIN:VCALENDAR\r\nEND:VCALENDAR', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20260230\r\nEND:VEVENT\r\nEND:VCALENDAR'])('nehmen keine kaputten Dateien an', (ics) => expect(() => readICS(ics)).toThrow())
})
