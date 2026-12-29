import { describe, expect, it } from 'vitest'
import type { Media } from '@/model/media'
import { addProp, createThing } from '@/model/ops'
import { KIND } from '@/model/schema'
import { fileNames, findIn, foundIn, isSure, linkSource, takenThen, whenOn, type FindOptions } from '@/model/textFind'
import { ME, newBook, org, person, thing } from './book'

const book = await newBook()
person(book, 'Anna Becker')
person(book, 'Mark Sommer')
person(book, 'Mia Berg')
person(book, 'Mia Nowak', 'mia2')
org(book, 'Chor Nordstadt')
org(book, 'DRK')
createThing(book, ME, KIND.event, [{ key: 'title', value: 'Sommerfest der Gärtnerei' }, { key: 'start', value: '2026-07-04' }], 'fest')
createThing(book, ME, KIND.topic, [{ key: 'label', value: 'Olive' }], 'olive')
addProp(book, ME, thing(book, 'anna'), 'tel', { value: '+49 170 1234567' })
addProp(book, ME, thing(book, 'anna'), 'email', { value: 'anna@example.org' })

const find = (text: string, options: FindOptions = {}) =>
  findIn(book, text, options).map((f) => `${f.kind} ${f.words}${f.guess ? '?' : ''}${f.ids.length || f.value ? ` = ${f.kind === 'date' || !f.ids.length ? f.value : f.ids}` : ''}`)
const file = (more: Partial<Media> = {}): Media => ({ id: 'bild', at: 0, by: ME, createdAt: Date.parse('2026-12-24'), name: 'bild.jpg', mime: 'image/jpeg', size: 1, hash: 'h', props: {}, links: [], ...more }) as Media

describe('Namen in einem Text', () => {
  it('findet ganze Namen, auch andersherum, im Genitiv und über zwei Zeilen', () => {
    expect(find('Mit Anna Becker beim Chor Nordstadt')).toEqual(['thing Anna Becker = anna', 'thing Chor Nordstadt = chor-nordstadt'])
    expect(find('BECKER, Anna')).toEqual(['thing BECKER, Anna = anna'])
    expect(find('Anna Beckers Rad')).toEqual(['thing Anna Beckers = anna'])
    expect(find('Einladung\nAnna\nBecker')).toEqual(['thing Anna\nBecker = anna'])
    expect(find('Drei Oliven')).toEqual(['thing Oliven = olive'])
  })
  it('ein Vorname allein ist nur eine Vermutung, außer es ist klar, wer gemeint ist', () => {
    expect(find('Anna war da')).toEqual(['thing Anna? = anna'])
    expect(find('Anna war da', { near: ['anna'] })).toEqual(['thing Anna = anna'])
    expect(find('Anna war da. Anna Becker singt.')).toEqual(['thing Anna = anna', 'thing Anna Becker = anna'])
    expect(findIn(book, 'Mia kommt')[0]).toMatchObject({ guess: true, maybe: ['mia', 'mia2'] })
    expect(find('Mia kommt', { near: ['mia2'] })).toEqual(['thing Mia = mia2'])
  })
  it('meint niemand anderen', () => {
    expect(find('Anna Müller')).toEqual([])
    expect(find('zehn mark')).toEqual([])
    expect(find('Annahme, Beckerei, Drk')).toEqual([])
    expect(find('beim DRK')).toEqual(['thing DRK = drk'])
  })
  it('richtet sich nach dem, was jemand dazu gesagt hat', () => {
    expect(find('Anna war da', { means: { anna: [] } })).toEqual([])
    expect(find('Annas Rad', { means: { anna: [] } })).toEqual([])
    expect(find('Mia und Oma', { means: { mia: ['mia2'], oma: ['anna'] } })).toEqual(['thing Mia = mia2', 'thing Oma = anna'])
    expect(find('Anna Becker', { not: ['anna'] })).toEqual([])
  })
  it('findet andere Dokumente an ihrem Titel', () => {
    const files = [{ id: 'd1', title: 'Protokoll 2026-10-04' }, { id: 'd2', title: 'Satzung' }, { id: 'd3', title: 'Transkript' }, { id: 'd4', title: 'Mietvertrag Garten' }]
    expect(find('Siehe Protokoll 2026-10-04 und Mietvertrag Garten, auch Satzung und Transkript', { files })).toEqual(['thing Protokoll 2026-10-04 = media:d1', 'thing Mietvertrag Garten = media:d4', 'thing Satzung? = media:d2'])
  })
})

describe('Telefon, E-Mail, Datum und Uhrzeit', () => {
  it('findet, wem eine Nummer oder Adresse gehört', () => {
    expect(find('Tel. 0170 / 123 45 67, anna@example.org')).toEqual(['tel 0170 / 123 45 67 = anna', 'email anna@example.org = anna'])
    expect(find('Tel.: +49 (0)30 555 0199')).toEqual(['tel +49 (0)30 555 0199 = +49305550199'])
    expect(find('neu@example.org')).toEqual(['email neu@example.org = neu@example.org'])
  })
  it('hält andere Zahlen nicht für Telefonnummern', () => {
    expect(find('IBAN DE02 1203 0000 0000 2020 51')).toEqual([])
    expect(find('Rechnung 4711-2026-0815, 1.234,50 €')).toEqual([])
  })
  it('liest Daten in mehreren Schreibweisen', () => {
    expect(find('24.12.2026, 2026-12-24, 24/12/2026, December 24, 2026, 3. Mai 2027, 3 May 2027')).toEqual([
      'date 24.12.2026 = 2026-12-24', 'date 2026-12-24 = 2026-12-24', 'date 24/12/2026 = 2026-12-24', 'date December 24, 2026 = 2026-12-24', 'date 3. Mai 2027 = 2027-05-03', 'date 3 May 2027 = 2027-05-03',
    ])
    expect(findIn(book, 'am 24.12.2026')[0].ids).toEqual(['date:day|2026-12-24|'])
  })
  it('ohne Jahr gilt das nächstliegende, „gestern“ zählt ab dem Tag des Texts', () => {
    expect(find('am 3. Januar', { day: '2026-12-29' })).toEqual(['date 3. Januar = 2027-01-03'])
    expect(find('Gestern war es kalt', { day: '2026-12-29' })).toEqual(['date Gestern = 2026-12-28'])
    expect(find('Gestern war es kalt')).toEqual([])
    expect(find('Kapitel 3.5. im Jahr 2026', { day: '2026-12-29' })).toEqual([])
  })
  it('liest Uhrzeiten, aber keine Seitenverhältnisse', () => {
    expect(find('15:42, 14.30 Uhr, 9 Uhr, 3:05 pm, 25:10')).toEqual(['time 15:42 = 15:42', 'time 14.30 Uhr = 14:30', 'time 9 Uhr = 09:00', 'time 3:05 pm = 15:05'])
  })
})

describe('Geschriebener Text', () => {
  it('verknüpft, ohne ein Wort zu ändern, und findet danach nichts zweimal', () => {
    const text = '- 1:12 **Anna Becker:** Am 24.12.2026 um 15:42 im Chor Nordstadt.\n- 2:00 **Mia:** Gut.'
    const linked = linkSource(text, findIn(book, text).filter(isSure))
    expect(linked).toContain('Am @{date:day\\|2026-12-24\\||24.12.2026} um 15:42 im @{chor-nordstadt|Chor Nordstadt}.')
    expect(findIn(book, linked).filter(isSure).filter((f) => f.ids.length && f.kind !== 'time')).toEqual([])
  })
  it('hält den Zeitpunkt vor einer Zeile einer Abschrift nicht für eine Uhrzeit', () => {
    expect(find('- 1:12 **Eva:** Um 9:30.\n- 1:02:03 Ja.\n\n[2:10 Eva] Gut.')).toEqual(['time 9:30 = 09:30'])
  })
  it('lässt in einem Rezept Mengen, Dauern und die Zeilen am Anfang in Ruhe', () => {
    expect(find('---\nArt: Rezept\nVon: Anna Becker\nBacken: 25 Minuten\n---\n\n!@{k7Rm2xP}\n\n## Zutaten\n\n- 1.5 l Milch\n- 500 g Mehl\n\n1. **Backen:** 12-14 Minuten bei 180 Grad, dann 1:30 Std. ruhen.\n')).toEqual([])
  })
  it('weiß, wer spricht', () => {
    const said = foundIn(book, file({ mime: 'text/markdown' }), [{ text: '- 0:01 **Anna Becker:** Ich bin Anna.' }])
    expect(said.map((f) => [f.words, !!f.guess])).toEqual([['Anna Becker', false], ['Anna', false]])
  })
  it('nimmt als Titel nicht, wie eine Kamera ein Foto nennt', () => {
    expect(fileNames([file(), file({ id: 'a', mime: 'text/markdown', name: 'Satzung.md' }), file({ id: 'b', props: { title: 'Am See' } })])).toEqual([{ id: 'a', title: 'Satzung' }, { id: 'b', title: 'Am See' }])
  })
})

describe('Zeit im Bild und Zeit des Bilds', () => {
  const taken = (value: string, more = {}) => file({ props: { dates: [{ id: 'd', label: 'Aufgenommen', value }], ...more } })
  const on = (m: Media, text: string) => whenOn(m, foundIn(book, m, [{ text }]))
  it('sagt, wenn beide verschieden sind', () => {
    expect(on(taken('2026-12-24T17:00'), '24.12.2026 15:42')).toBe('2026-12-24T15:42')
    expect(on(taken('2026-12-24T17:00'), '15:42')).toBe('2026-12-24T15:42')
    expect(on(file(), 'Aufgabe 3. Mai 1998')).toBe('1998-05-03')
    expect(on(taken('2026-12-24T15:43'), '15:42')).toBeUndefined()
  })
  it('hält ein Plakat nicht für den Tag des Fotos', () => {
    expect(on(taken('2026-12-24T17:00'), '31.12.2026 20:00')).toBeUndefined()
    expect(on(taken('2026-12-24T17:00', { camera: 'X' }), '3.5.1998')).toBeUndefined()
    expect(on(taken('2026-12-24T17:00'), '9:00 bis 18:00')).toBeUndefined()
  })
  it('übernimmt sie, und fragt nach einem Nein nicht wieder', () => {
    expect(takenThen(taken('2026-12-24T17:00'), '2026-12-24T15:42', () => 'x')).toEqual([{ id: 'd', label: 'Aufgenommen', value: '2026-12-24T15:42' }])
    expect(on(taken('2026-12-24T17:00', { means: { '2026-12-24T15:42': [] } }), '15:42')).toBeUndefined()
  })
})
