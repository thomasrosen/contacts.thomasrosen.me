import type * as Y from 'yjs'
import { describe, expect, it } from 'vitest'
import { createEvent, createSubEvent, eventOf, subEvents } from '@/model/events'
import { addProp, setDate } from '@/model/ops'
import { partPlace, programOf } from '@/model/program'
import { ME, newBook, thing } from './book'

const DAY = '2027-05-22'
const info = (doc: Y.Doc, id: string) => eventOf(id, thing(doc, id))

/** An event at the "Vereinsheim" with these parts: title, start, end, place. */
async function day(...parts: [string, string, string?, string?][]) {
  const doc = await newBook(), id = createEvent(doc, ME, undefined, { start: `${DAY}T09:00`, end: '' })
  addProp(doc, ME, thing(doc, id), 'adr', { value: 'Vereinsheim', extra: { locality: 'Köln', country: 'DE' } })
  for (const [title, start, end, place] of parts) {
    const part = createSubEvent(doc, ME, info(doc, id), title)
    setDate(doc, ME, thing(doc, part), 'start', start ? `${DAY}T${start}` : DAY)
    if (end) setDate(doc, ME, thing(doc, part), 'end', `T${end}`)
    if (place) addProp(doc, ME, thing(doc, part), 'adr', { value: place })
  }
  const p = programOf(doc, subEvents(doc, id), info(doc, id))
  return { doc, id, view: p.view, beside: p.beside.map((e) => e.title), stretches: p.stretches.map((s) => (s.split ? Object.fromEntries(s.places.map((x) => [x.name, x.lanes.flat().map((q) => q.e.title)])) : s.places.flatMap((x) => x.lanes.flat().map((q) => q.e.title)))) }
}

describe('Programm eines Termins', () => {
  it('ist eine Linie, solange eins nach dem anderen kommt, auch an verschiedenen Orten', async () => {
    const p = await day(['Eröffnung', '09:00', '10:00'], ['Workshop', '10:00', '11:00', 'Raum 1'], ['Konzert', '12:00'], ['Ausklang', '12:30'])
    expect(p.view).toBe('line')
    expect(p.stretches).toEqual([['Eröffnung'], ['Workshop'], ['Konzert'], ['Ausklang']])
  })
  it('trennt nach Orten nur, wenn an mehreren zugleich etwas ist; ohne Ort gilt der des Haupttermins', async () => {
    const p = await day(['Eröffnung', '09:00', '10:00'], ['Atem', '10:00', '11:30', 'Raum 1'], ['Noten', '10:00', '10:45', 'Raum 2'], ['Technik', '10:45', '11:30', 'Raum 2'], ['Singen', '10:30', '11:00'], ['Essen', '11:30', '13:00'])
    expect(p.view).toBe('columns')
    expect(p.stretches).toEqual([['Eröffnung'], { Vereinsheim: ['Singen'], 'Raum 1': ['Atem'], 'Raum 2': ['Noten', 'Technik'] }, ['Essen']])
  })
  it('zeigt mehr als drei zugleich in Zeilen', async () => {
    const at = (n: number): [string, string, string, string] => [`Workshop ${n}`, '10:00', '11:00', `Raum ${n}`]
    expect((await day(at(1), at(2), at(3))).view).toBe('columns')
    expect((await day(at(1), at(2), at(3), at(4))).view).toBe('rows')
    // four rooms in all, but never more than two at once
    expect((await day(at(1), at(2), ['Später', '11:00', '12:00', 'Raum 3'], ['Auch später', '11:00', '12:00', 'Raum 4'])).view).toBe('columns')
  })
  it('stellt zwei am selben Ort nebeneinander, ohne den Ort zu nennen', async () => {
    const p = await day(['Essen', '19:00', '21:00'], ['Musik', '20:00', '23:00'])
    expect([p.view, p.stretches]).toEqual(['columns', [['Essen', 'Musik']]])
  })
  it('nimmt heraus, was den ganzen Tag nebenher läuft, neben Stunden auch, was keine Uhrzeit hat', async () => {
    const all: [string, string, string?, string?][] = [['Eröffnung', '09:00', '10:00'], ['Ausstellung', '09:00', '17:00', 'Foyer'], ['Aufbau', ''], ['Vortrag', '10:00', '11:00'], ['Essen', '12:00', '13:00'], ['Konzert', '16:00', '18:00']]
    const line = await day(...all), columns = await day(...all, ['Workshop', '10:00', '11:00', 'Raum 1'])
    expect([line.view, line.beside]).toEqual(['line', ['Ausstellung']])
    expect([columns.view, columns.beside]).toEqual(['columns', ['Aufbau', 'Ausstellung']])
  })
  it('nennt einen Raum am selben Ort nur mit seinem Namen', async () => {
    const { doc, id } = await day(['Atem', '10:00', '11:00'])
    const [part] = subEvents(doc, id)
    addProp(doc, ME, part.t, 'adr', { value: 'Vereinsheim', extra: { extended: 'Raum 2', locality: 'Köln', country: 'DE' } })
    expect(partPlace(doc, part, info(doc, id))).toBe('Raum 2')
  })
})
