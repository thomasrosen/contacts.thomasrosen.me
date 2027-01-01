import { beforeEach, describe, expect, it } from 'vitest'
import type * as Y from 'yjs'
import { applyEvent, createFromICS, eventData, matchGuestEmails, readICS, standIn, toICS, type Extras, type Mails } from '@/model/caldav'
import { applyCard, createFromCard, modelOf, parseVCard, toVCard } from '@/model/carddav'
import { createEvent, eventOf, eventPeople, eventPlace } from '@/model/events'
import { addProp, displayName, historyOf, linksOf, liveThings, propsOf, propValue, setDate, setVal, val } from '@/model/ops'
import { applyReminder, createFromReminder, readReminder, taskData, toReminder } from '@/model/reminders'
import { KIND } from '@/model/schema'
import { assignTask, createTask, setTaskDate, setTaskDone, subTasks, taskOf } from '@/model/tasks'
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

describe('Was auf dem iPhone nicht mehr gilt', () => {
  const adr = (label: string, locality: string, extra: Record<string, string> = {}) => addProp(doc, ME, anna(), 'adr', { label, extra: { locality, country: 'DE', ...extra } })
  const card = () => toVCard('anna', modelOf(doc, 'anna', anna()))
  const model = () => parseVCard(card())
  const send = (before: string, change: (note: string) => string) => {
    const next = parseVCard(before)
    next.note = change(next.note)
    applyCard(doc, 'ben', 'anna', parseVCard(before), next)
  }
  const note = () => propsOf(anna(), 'note').map(([, p]) => propValue(p))[0]
  beforeEach(() => {
    addProp(doc, ME, anna(), 'tel', { value: '0151 1', label: 'Mobil', extra: { start: '2015', end: '2020', endApprox: '-2' } })
    addProp(doc, ME, anna(), 'tel', { value: '0151 2', label: 'Mobil', extra: { start: '2020' } })
    addProp(doc, ME, anna(), 'tel', { value: '0151 3', extra: { end: '2999' } })
    addProp(doc, ME, anna(), 'email', { value: 'alt@example.org', label: 'Arbeit', extra: { end: '2019' } })
    addProp(doc, ME, anna(), 'note', { value: 'Mag Tee\nund Kuchen', text: true })
  })

  it('steht nur noch am Ende der Notiz', () => {
    const m = model()
    expect(m.lists.tel.map((e) => e.value)).toEqual(['0151 2', '0151 3'])
    expect(m.lists.email).toEqual([])
    expect(m.note).toBe('Mag Tee\nund Kuchen\n\nAlte Telefonnummern:\n0151 1 (Mobil, 2015 – 2018…2020)\n\nAlte E-Mail-Adressen:\nalt@example.org (Arbeit, bis 2019)')
  })

  it('kommt von dort nicht zurück und geht hier nicht verloren', () => {
    const before = content(doc)
    send(card(), (n) => n)
    expect(content(doc)).toEqual(before)
    applyCard(doc, 'ben', 'anna', parseVCard(card()), parseVCard(card().replace('0151 2', '0151 22')))
    expect(values('tel').map(([, v]) => v)).toEqual(['0151 1', '0151 22', '0151 3'])
    expect(note()).toBe('Mag Tee\nund Kuchen')
  })

  it.each<[string, (n: string) => string, string]>([
    ['davor', (n) => n.replace('und Kuchen', 'und Kuchen\nund Kekse'), 'Mag Tee\nund Kuchen\nund Kekse'],
    ['geändert', (n) => n.replace('Tee', 'Kaffee'), 'Mag Kaffee\nund Kuchen'],
    ['danach', (n) => `${n}\n\nRuft gern an`, 'Mag Tee\nund Kuchen\n\nRuft gern an'],
    ['danach in derselben Zeile', (n) => `${n} ruft gern an`, 'Mag Tee\nund Kuchen\n\nruft gern an'],
    ['dazwischen', (n) => n.replace('\n\nAlte E-Mail', '\nWichtig\n\nAlte E-Mail'), 'Mag Tee\nund Kuchen\n\nWichtig'],
    ['davor und danach', (n) => `Neu\n${n}\nEnde`, 'Neu\nMag Tee\nund Kuchen\n\nEnde'],
    ['im Angehängten', (n) => n.replace('0151 1 ', '0151 12 '), 'Mag Tee\nund Kuchen'],
    ['Angehängtes gelöscht', () => 'Mag Tee\nund Kuchen', 'Mag Tee\nund Kuchen'],
    ['eigenes gelöscht', (n) => n.replace('Mag Tee\nund Kuchen\n\n', ''), ''],
    ['alles gelöscht', () => '', ''],
    ['alles ersetzt', () => 'Ganz neu', 'Ganz neu'],
  ])('lässt in der Notiz nur, was dort selbst geschrieben wurde: %s', (_, change, own) => {
    send(card(), change)
    expect(note()).toBe(own)
    expect(values('tel')).toHaveLength(3)
  })

  it('stört auch ohne eigene Notiz nicht', () => {
    setVal(doc, ME, anna(), 'note', '')
    send(card(), (n) => n)
    expect(note()).toBe('')
    send(card(), (n) => `Hallo\n${n}`)
    expect(note()).toBe('Hallo')
  })

  it('bleibt hier, wenn das iPhone noch eine Karte von früher hat', () => {
    // as cards were before: every number, and only their own note
    const m = modelOf(doc, 'anna', anna()), old = toVCard('anna', { ...m, note: 'Mag Tee\nund Kuchen', added: '', lists: { ...m.lists, tel: [{ value: '0151 1', label: 'Mobil' }, ...m.lists.tel] } })
    const before = content(doc)
    send(old, (n) => n)
    expect(content(doc)).toEqual(before)
    applyCard(doc, 'ben', 'anna', parseVCard(old), parseVCard(old.replace('0151 1', '0151 11')))
    expect(values('tel').map(([, v]) => v)).toEqual(['0151 11', '0151 2', '0151 3'])
  })

  it('Adressen: nur wo jemand jetzt wohnt und arbeitet, sonst die Städte, zuerst die mit der längsten Zeit', () => {
    adr('Lived', 'Bonn', { start: '2018', end: '2019' })
    adr('Lived', 'Hamburg', { start: '1990', end: '2012', street: 'Hafenallee' })
    adr('Lived', 'Köln', { start: '2019' })
    adr('Lived', 'Bonn', { start: '2012', end: '2018' })
    adr('Work', 'Köln', { start: '2020' })
    adr('Visited', 'Rom', { country: 'IT', start: '2020-05' })
    adr('Visited', 'Paris', { country: 'FR', start: '2021-05-01', end: '2021-05-09' })
    adr('Visited', 'Rom', { country: 'IT' })
    const m = model()
    expect(m.lists.adr.map((e) => [e.label, e.parts?.locality])).toEqual([['Lived', 'Köln'], ['Arbeit', 'Köln']])
    const days = (Date.now() - Date.UTC(2019, 0, 1)) / 86_400_000
    expect(days).toBeGreaterThan(7 * 366)
    expect(m.note.split('\n\n').at(-1)).toBe('Lived: Hamburg, Köln, Bonn\nVisited: Paris, Rom')
  })

  it('Adressen: wer umzieht, hat dort die neue, und die alte kommt nicht weg', () => {
    adr('Privat', 'Bonn', { end: '2020' })
    adr('Privat', 'Köln')
    applyCard(doc, 'ben', 'anna', parseVCard(card()), parseVCard(card().replaceAll('Köln', 'Berlin')))
    expect(propsOf(anna(), 'adr').map(([, p]) => p.get('locality'))).toEqual(['Bonn', 'Berlin'])
  })

  it('Standorte von Organisationen stehen alle da, solange es sie gibt', () => {
    org(doc, 'Bäckerei', 'baeckerei')
    for (const [locality, end] of [['Köln', ''], ['Bonn', ''], ['Trier', '2010']]) addProp(doc, ME, thing(doc, 'baeckerei'), 'adr', { label: 'Filiale', extra: { locality, end } })
    const m = modelOf(doc, 'baeckerei', thing(doc, 'baeckerei'))
    expect(m.lists.adr.map((e) => e.parts?.locality)).toEqual(['Köln', 'Bonn'])
    expect(m.note).toBe('Filiale: Bonn, Köln, Trier')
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

describe('Tasks in der Erinnerungen-App', () => {
  let id: string
  beforeEach(() => (id = createTask(doc, ME, { title: 'Kuchen backen', due: '2026-12-22T18:00' })))
  const task = () => taskOf(id, thing(doc, id))
  const data = (of = id) => taskData(doc, of, thing(doc, of), () => undefined)
  const file = (of = id) => toReminder(of, data(of), 'anna').replaceAll('\r\n ', '')
  const edit = (change: (ics: string) => string, of = id) => applyReminder(doc, 'anna', of, data(of), readReminder(change(file(of))))

  it('ändern nichts, wenn das iPhone sie unverändert zurückschickt', () => {
    addProp(doc, ME, thing(doc, id), 'note', { value: '**Mehl**; Eier, Zucker\nOfen vorheizen', text: true })
    const step = createTask(doc, ME, { title: 'Teig kneten', main: id })
    const before = content(doc)
    for (const of of [id, step]) edit((ics) => ics, of)
    expect(content(doc)).toEqual(before)
  })

  it('erinnern zur Uhrzeit, bis jemand dort etwas anderes einstellt', () => {
    expect(file()).toContain('DUE:20261222T180000\r\n')
    expect(file()).toContain('TRIGGER;VALUE=DATE-TIME:20261222T170000Z')
    setTaskDate(doc, ME, thing(doc, id), 'due', '2026-07-01T18:00')
    expect(file()).toContain('TRIGGER;VALUE=DATE-TIME:20260701T160000Z')
    expect(toReminder(id, data(), 'anna', { due: '2026-07-01T18:00', lines: [] })).not.toContain('VALARM')
    expect(toReminder(id, data(), 'anna', { due: '2026-06-30T18:00', lines: [] })).toContain('VALARM')
    setTaskDate(doc, ME, thing(doc, id), 'due', '2026-12-22')
    expect(file()).toContain('DUE;VALUE=DATE:20261222\r\n')
    expect(file()).not.toContain('VALARM')
  })

  it('erinnern nur, wer verantwortlich ist, auch über den Task darüber', () => {
    const step = createTask(doc, ME, { title: 'Teig kneten', main: id, due: '2026-12-22T16:00' })
    assignTask(doc, ME, thing(doc, id), 'ben')
    for (const of of [id, step]) {
      expect(toReminder(of, data(of), 'ben')).toContain('VALARM')
      expect(toReminder(of, data(of), 'anna')).not.toContain('VALARM')
    }
    assignTask(doc, ME, thing(doc, step), 'anna')
    expect(toReminder(step, data(step), 'anna')).toContain('VALARM')
    expect(toReminder(step, data(step), 'ben')).not.toContain('VALARM')
  })

  it('behalten ein ungefähres Datum, das es dort nicht gibt', () => {
    setTaskDate(doc, ME, thing(doc, id), 'due', '2026-12')
    expect(file()).not.toContain('DUE')
    edit((ics) => ics.replace('Kuchen backen', 'Torte backen'))
    expect([task().title, task().due]).toEqual(['Torte backen', '2026-12'])
    edit((ics) => ics.replace('STATUS', 'DUE;VALUE=DATE:20261224\r\nSTATUS'))
    expect(task().due).toBe('2026-12-24')
  })

  it('Unter-Tasks nennen ihren Task, ohne dass er im Titel landet', () => {
    const step = createTask(doc, ME, { title: 'Teig kneten', main: id })
    expect(file(step)).toContain('SUMMARY:Teig kneten (Kuchen backen)')
    edit((ics) => ics.replace('Teig kneten', 'Teig ausrollen'), step)
    expect(subTasks(doc, id).map((x) => x.title)).toEqual(['Teig ausrollen'])
  })

  it('werden dort abgehakt und wieder geöffnet', () => {
    edit((ics) => ics.replace('STATUS:NEEDS-ACTION', 'STATUS:COMPLETED\r\nCOMPLETED:20261222T170000Z'))
    expect(task().done).toBe('2026-12-22T17:00:00.000Z')
    expect(file()).toContain('COMPLETED:20261222T170000Z')
    edit((ics) => ics.replace(/STATUS:COMPLETED|PERCENT.*\r\n|COMPLETED:2.*\r\n/g, ''))
    expect(task().done).toBe('')
  })

  it('überschreiben nicht, was gleichzeitig in der App geändert wurde', () => {
    const had = data()
    setTaskDone(doc, ME, id, true)
    applyReminder(doc, 'anna', id, had, readReminder(toReminder(id, had, 'anna').replace('20261222T180000', '20261223T180000')))
    expect([task().due, !!task().done]).toEqual(['2026-12-23T18:00', true])
  })

  it('kommen auch neu vom iPhone', () => {
    const ics = ['BEGIN:VCALENDAR', 'BEGIN:VTODO', 'UID:x', 'CREATED:20261220T233000Z', 'SUMMARY:Blumen gießen', 'DESCRIPTION:Nur\\, wenn es trocken ist', 'DUE;TZID=Europe/Berlin:20261224T090000', 'PRIORITY:1', 'RRULE:FREQ=WEEKLY', 'BEGIN:VALARM', 'TRIGGER;VALUE=DATE-TIME:20261224T080000Z', 'END:VALARM', 'END:VTODO', 'END:VCALENDAR'].join('\r\n')
    const read = readReminder(ics), extras = createFromReminder(doc, 'anna', 'neu', read, () => undefined), t = thing(doc, 'neu')
    expect(taskOf('neu', t)).toMatchObject({ title: 'Blumen gießen', due: '2026-12-24T09:00', created: '2026-12-21', done: '' })
    expect(val(t, 'note')).toBe('Nur, wenn es trocken ist')
    const back = toReminder('neu', taskData(doc, 'neu', t, () => extras), 'anna', { due: read.task.due, lines: read.alarms })
    for (const line of ['UID:x', 'PRIORITY:1', 'RRULE:FREQ=WEEKLY', 'DTSTART:20261224T090000', 'TRIGGER;VALUE=DATE-TIME:20261224T080000Z']) expect(back).toContain(`${line}\r\n`)
  })

  it.each(['', 'BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nDTSTART:20261224\r\nEND:VEVENT\r\nEND:VCALENDAR', 'BEGIN:VCALENDAR\r\nBEGIN:VTODO\r\nDUE:20260230\r\nEND:VTODO\r\nEND:VCALENDAR'])('nehmen keine kaputten Dateien an', (ics) => expect(() => readReminder(ics)).toThrow())
})
