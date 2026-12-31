import { describe, expect, it } from 'vitest'
import { others, PARTS } from '@/model/everything'
import { EMPTY_FILTER, type Filter } from '@/model/filter'
import { softDeleteThing } from '@/model/ops'
import { createPlace } from '@/model/places'
import { KIND } from '@/model/schema'
import invented from '../invented.json' with { type: 'json' }
import { addInvented, ME, newBook } from './book'

/** The invented address book, with its places too; the things are those its facts name. */
const book = async () => {
  const doc = await newBook()
  addInvented(doc)
  const places = Object.fromEntries(invented.places.map((p) => [p.id, createPlace(doc, ME, { name: p.name })]))
  return { doc, places }
}
const only = (f: Partial<Filter>): Filter => ({ ...EMPTY_FILTER, ...f })
const names = (doc: Awaited<ReturnType<typeof book>>['doc'], f: Filter = EMPTY_FILTER) => {
  const o = others(doc, f)
  return { places: o.places.map((p) => p.name), events: o.events.map((e) => e.title), facts: o.facts.map((x) => x.text), topics: o.topics.map((t) => t.name) }
}
const text = (id: string) => invented.facts.find((f) => f.id === id)!.text

describe('Alles im Adressbuch: was Liste und Raster neben Kontakten und Dateien zeigen', () => {
  it('kennt jede Art genau einmal, Kontakte zuerst und Dateien zuletzt', () => {
    expect(new Set(PARTS).size).toBe(PARTS.length)
    expect(PARTS.slice(0, 2)).toEqual(['person', 'org'])
    expect(PARTS.at(-1)).toBe('file')
  })

  it('zeigt ohne Suche alle Orte, Termine, Fakten und Dinge: Orte und Dinge nach Namen, Termine die neuesten zuerst', async () => {
    const { doc, places } = await book()
    const all = names(doc)
    expect(all.places).toEqual(['Probenraum', 'Vereinsheim'])
    expect(all.events).toEqual(['Chorprobe', 'Sommerfest'])
    expect(all.topics).toEqual(['Marmelade', 'Museum'])
    expect(all.facts.sort()).toEqual(invented.facts.map((f) => f.text).sort())
    softDeleteThing(doc, ME, places.probenraum)
    expect(names(doc).places).toEqual(['Vereinsheim'])
  })

  it('zeigt mit jemandem gesucht nur, womit die Person zu tun hat', async () => {
    const { doc } = await book()
    const clara = names(doc, only({ tokens: [{ k: 'thing', id: 'clara' }] }))
    expect(clara.events).toEqual(['Sommerfest'])
    expect(clara.facts).toEqual([])
    const laura = names(doc, only({ tokens: [{ k: 'thing', id: 'laura' }] }))
    expect(laura.events).toEqual([])
    expect(laura.facts).toEqual([text('marmelade')])
    // nobody lives at these places
    expect(laura.places).toEqual([])
  })

  it('zeigt nichts davon im Papierkorb und wenn nur nach Personen oder Organisationen gefragt ist', async () => {
    const { doc } = await book()
    const empty = { places: [], events: [], tasks: [], facts: [], topics: [] }
    expect(others(doc, EMPTY_FILTER, { trash: true })).toEqual(empty)
    expect(others(doc, only({ tokens: [{ k: 'kind', id: KIND.person }] }))).toEqual(empty)
  })

  it('findet beim Tippen und mit Wörtern gesucht nach dem Namen', async () => {
    const { doc } = await book()
    expect(names(doc, only({ query: 'Probenraum' })).places).toEqual(['Probenraum'])
    const found = names(doc, only({ tokens: [{ k: 'text', id: 'Chorprobe' }] }))
    expect(found.events).toEqual(['Chorprobe'])
    expect(found.places).toEqual([])
  })
})
