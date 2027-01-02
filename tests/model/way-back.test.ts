import { beforeEach, expect, test, vi } from 'vitest'
import { EMPTY_FILTER, type Token } from '@/model/filter'
import { albumsBefore, movesOn, nextStep, sheetUnder, stepOf, useUi } from '@/state/ui'

vi.hoisted(() => {
  const kept = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) })
  // a computer
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})

/* Where back leads: there is one way for everything that is seen, and from the photos it has to find the albums too. */

const ui = () => useUi.getState()
const only = (...tokens: Token[]) => ({ ...EMPTY_FILTER, tokens })
const anna: Token = { k: 'thing', id: 'anna' }, words: Token = { k: 'text', id: 'Berg' }
const albums = () => albumsBefore(stepOf(ui()), ui().past)

beforeEach(() => ui().set({ mainView: 'contacts', page: null, mini: null, side: 'right', past: [], future: [], narrowed: false, view: 'all', filter: EMPTY_FILTER, photoPage: 'albums', openPhoto: '', history: [] }))

test('Aus einem Album zurück zu den Alben, dann dorthin, wo man vorher war', () => {
  ui().go({ view: 'photos' })
  ui().go({ photoPage: 'all', filter: only(anna) })
  ui().set({ filter: only(anna, words) })
  expect(albums()).toBeNull()
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', photoPage: 'albums', filter: { tokens: [] } })
  ui().goBack()
  expect(ui().mainView).toBe('contacts')
})

test('In den Alben gesucht: zurück zu den Alben, vor zu dem Gefundenen', () => {
  ui().go({ view: 'photos' })
  ui().set({ filter: only(words) })
  expect(albums()).toMatchObject({ photoPage: 'albums' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', filter: { tokens: [] }, past: [{ view: 'contacts' }] })
  ui().goForward()
  expect(ui().filter.tokens).toEqual([words])
  ui().goBack()
  expect(ui().filter.tokens).toEqual([])
})

test('Mit der Suche einer anderen Ansicht in die Fotos gekommen: erst zu den Alben, dann dorthin, wie es war', () => {
  ui().set({ filter: only(anna) })
  ui().go({ view: 'photos' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', filter: { tokens: [] } })
  expect(albums()).toBeNull()
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'contacts', filter: { tokens: [anna] } })
})

test('Zuletzt alle Fotos offen, dann andere Ansichten: aus den Fotos geht es wieder zuerst zu den Alben', () => {
  ui().go({ view: 'photos' })
  ui().go({ photoPage: 'all', filter: EMPTY_FILTER })
  ui().go({ view: 'graph' })
  ui().go({ view: 'photos' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', photoPage: 'albums' })
  ui().goBack()
  expect(ui().mainView).toBe('graph')
})

test('Auf „Fotos“ getippt und dann gesucht, auch in Stapeln und bei einem Foto: immer zu den Alben', () => {
  ui().go({ view: 'photos' })
  ui().go({ photoPage: 'all', filter: EMPTY_FILTER })
  // so macht es toAlbums
  ui().go({ photoPage: 'albums', filter: EMPTY_FILTER })
  ui().set({ filter: only(words) })
  ui().go({ photoPage: 'all', filter: only(words, { k: 'pile', id: 'trip:1' }) })
  ui().show('photo', null)
  ui().goBack()
  expect(ui()).toMatchObject({ openPhoto: '', filter: { tokens: [words, { k: 'pile' }] } })
  ui().goBack()
  expect(ui().filter.tokens).toEqual([words])
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', photoPage: 'albums', filter: { tokens: [] } })
})

test('Die Fotos von jemandem von anderswo geöffnet: zurück dahin', () => {
  ui().go({ view: 'graph' })
  ui().go({ view: 'photos', photoPage: 'all', filter: only(anna) })
  expect(albums()).toBeNull()
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'graph', filter: { tokens: [] } })
})

test('Papierkorb der Fotos: zurück führt wieder heraus', () => {
  ui().go({ view: 'photos' })
  ui().set({ view: 'trash' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', view: 'all', photoPage: 'albums' })
})

test('Alle Fotos ohne einen Weg dorthin: zurück zu den Alben', () => {
  ui().set({ mainView: 'photos', photoPage: 'all' })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'photos', photoPage: 'albums' })
  expect(albums()).toBeNull()
})

/* One way for the big view and what stands small next to it. */

const thing = (id: string) => ({ kind: 'things' as const, ids: [id] })
const seen = () => [ui().mainView, ui().page && (ui().page as { ids: string[] }).ids[0], ui().history.map((s) => ('ids' in s ? s.ids[0] : s.kind)).at(-1) ?? null]

test('Klein geöffnet, groß gemacht, Ansicht gewechselt: alles ein Weg, hin und zurück', () => {
  ui().go({ view: 'graph' })
  ui().open(thing('anna'))
  ui().open(thing('ben'))
  ui().open(thing('ben'), 'page')
  ui().go({ view: 'map', panel: [] })
  const way = [['contacts', null, null], ['graph', null, null], ['graph', null, 'anna'], ['graph', null, 'ben'], ['graph', 'ben', null], ['map', null, null]]
  for (const step of way.toReversed().slice(1)) (ui().goBack(), expect(seen()).toEqual(step))
  for (const step of way.slice(1)) (ui().goForward(), expect(seen()).toEqual(step))
  ui().goBack(2)
  expect(seen()).toEqual(way[2])
  expect(ui().future).toHaveLength(3)
})

test('Schließen führt dahin, wo noch nichts daneben stand, vor öffnet es wieder', () => {
  ui().go({ view: 'graph' })
  ui().open(thing('anna'))
  ui().open(thing('ben'))
  ui().navigate({ kind: 'none' })
  expect(seen()).toEqual(['graph', null, null])
  expect(ui().past).toHaveLength(1)
  ui().goForward()
  expect(seen()).toEqual(['graph', null, 'anna'])
  ui().goBack()
  ui().goBack()
  expect(ui().mainView).toBe('contacts')
})

test('In die nächste Ansicht mitgenommen und dort geschlossen: zurück steht es wieder da', () => {
  ui().go({ view: 'graph' })
  ui().open(thing('anna'))
  ui().go({ view: 'map' })
  expect(seen()).toEqual(['map', null, 'anna'])
  ui().navigate({ kind: 'none' })
  ui().goBack()
  expect(seen()).toEqual(['map', null, 'anna'])
})

test('Was nichts anderes zeigt, ist kein Schritt: bearbeiten, und was man über ein Foto weiß', () => {
  ui().open(thing('anna'), 'page')
  const before = ui().past
  ui().navigate(thing('anna'))
  ui().navigate({ kind: 'none' })
  expect(ui()).toMatchObject({ past: before, future: [] })
  ui().show('photo', null)
  ui().navigate({ kind: 'photo', id: 'photo' })
  expect(ui().past).toHaveLength(before.length + 1)
  // wer auf dem Foto ist, schon
  ui().navigate(thing('ben'))
  ui().navigate({ kind: 'none' })
  expect(ui().openPhoto).toBe('photo')
  expect(seen()[2]).toBe('photo')
  ui().goBack()
  expect(seen()).toEqual(['contacts', 'anna', null])
})

test('Groß und klein getauscht ist ein Schritt, das Kleine geschlossen auch', () => {
  ui().go({ view: 'photos' })
  ui().open(thing('anna'))
  ui().swap()
  expect(ui()).toMatchObject({ page: thing('anna'), mini: 'photos', side: 'left', history: [] })
  ui().closeSmall()
  expect(ui()).toMatchObject({ page: thing('anna'), mini: null })
  ui().goBack()
  expect(ui()).toMatchObject({ page: thing('anna'), mini: 'photos', side: 'left' })
  ui().goBack()
  expect(ui()).toMatchObject({ page: null, mini: null, side: 'right', history: [thing('anna')] })
  ui().goForward()
  expect(ui().mini).toBe('photos')
})

test('Von einem Graphen gibt es nichts Kleines: Was groß wird, steht allein, und zurück ist er wieder da', () => {
  ui().go({ view: 'graph' })
  ui().open(thing('anna'))
  ui().swap()
  expect(ui()).toMatchObject({ page: thing('anna'), mini: null, history: [] })
  ui().goBack()
  expect(ui()).toMatchObject({ mainView: 'graph', page: null, history: [thing('anna')] })
})

test('Klein etwas auf und wieder zu: der Filter bleibt, wie er inzwischen ist', () => {
  ui().go({ view: 'graph' })
  ui().open(thing('anna'))
  ui().set({ filter: only(words) })
  ui().goBack()
  expect(seen()).toEqual(['graph', null, null])
  expect(ui().filter.tokens).toEqual([words])
})

test('Eine gelöschte Seite: weg von ihr, auch wenn zuletzt etwas daneben stand', () => {
  ui().go({ view: 'graph' })
  ui().open(thing('anna'), 'page')
  ui().open(thing('ben'), 'panel')
  ui().leave()
  expect(seen()).toEqual(['graph', null, null])
  expect(ui().past).toHaveLength(1)
})

test('Der eigene Weg des Panels von früher wird Teil des gemeinsamen', () => {
  const old = { ...ui(), mainView: 'map', past: [], history: [thing('anna'), thing('ben')], ahead: [thing('cem')] }
  const now = useUi.persist.getOptions().merge!(old, ui()) as ReturnType<typeof ui>
  expect(now.history).toEqual([thing('ben')])
  expect(now.past.map((s) => s.panel.length)).toEqual([0, 1])
  expect(now).not.toHaveProperty('ahead')
})

test('Im Adressbuch klein daneben; ist dort schon etwas groß offen, geht es groß weiter', () => {
  ui().open(thing('anna'))
  expect(seen()).toEqual(['contacts', null, 'anna'])
  ui().open(thing('anna'), 'page')
  expect(seen()).toEqual(['contacts', 'anna', null])
  ui().open(thing('ben'))
  expect(seen()).toEqual(['contacts', 'ben', null])
  ui().goBack(0)
  expect(seen()).toEqual(['contacts', null, null])
})

test('Das Raster von früher ist jetzt das Adressbuch, auch auf dem Weg zurück', () => {
  const old = { ...ui(), mainView: 'documents', past: [{ ...stepOf(ui()), view: 'documents' }] }
  const now = useUi.persist.getOptions().merge!(old, ui()) as ReturnType<typeof ui>
  expect([now.mainView, now.past.map((s) => s.view)]).toEqual(['contacts', ['contacts']])
})

test('Wischen vom Rand: was sich dabei bewegt', () => {
  const person = (id: string) => ({ kind: 'things' as const, ids: [id] })
  const moves = (dir: 1 | -1) => ((to) => to && movesOn(stepOf(ui()), to, dir))(nextStep(ui(), dir))
  const way = (...steps: (() => void)[]) => steps.forEach((s) => s())
  expect(nextStep(ui(), -1)).toBeNull()
  expect(nextStep(ui(), 1)).toBeNull()
  way(() => ui().go({ page: person('anna') }))
  expect(moves(-1)).toBe('over')
  way(() => ui().show('photo', null))
  ui().set({ history: [] })
  expect(moves(-1)).toBe('over')
  way(() => ui().goBack(), () => ui().goBack())
  expect(moves(1)).toBe('over')
  way(() => ui().goForward(), () => ui().go({ page: person('ben') }))
  expect(moves(-1)).toBe('all')
  way(() => ui().go({ view: 'graph', page: null }))
  expect(moves(-1)).toBe('all')
  way(() => ui().navigate(person('anna')))
  expect(moves(-1)).toBe('sheet-down')
  way(() => ui().navigate(person('ben')))
  expect(moves(-1)).toBe('sheet')
  way(() => ui().goBack(), () => ui().goBack())
  expect(moves(1)).toBe('sheet-up')
  // what is seen under it was narrowed down by something else
  way(() => ui().go({ page: null, view: 'contacts' }), () => ui().go({ page: person('anna'), filter: only(words) }))
  expect(moves(-1)).toBe('all')
})

test('Handy: Ein Termin liegt über jeder Ansicht, und was aus ihm aufgeht, auch', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const person = (id: string) => ({ kind: 'things' as const, ids: [id] }), event = (id: string) => ({ kind: 'event' as const, id })
  ui().set({ mainView: 'events' })
  ui().open(event('party'))
  expect(ui()).toMatchObject({ mainView: 'events', page: null, history: [event('party')], sheetSnap: 'full' })
  ui().open(person('anna'))
  expect([ui().page, ui().history.at(-1)]).toEqual([null, person('anna')])
  ui().goBack()
  expect(ui().history).toEqual([event('party')])
  ui().navigate({ kind: 'none' })
  expect(ui()).toMatchObject({ mainView: 'events', page: null, history: [] })
  // somebody big over the calendar: the event lies over them, and back at them nothing does
  ui().open(person('anna'))
  expect(ui()).toMatchObject({ page: person('anna'), history: [] })
  ui().open(event('party'))
  expect(ui()).toMatchObject({ page: person('anna'), history: [event('party')] })
  ui().open(person('anna'))
  expect(ui()).toMatchObject({ page: person('anna'), history: [] })
  // asked for as the big one, it is that
  ui().open(event('party'), 'page')
  expect(ui()).toMatchObject({ page: event('party'), history: [] })
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})

test('Handy: Ein Foto aus dem Sheet liegt darüber, danach ist es da, wo es war', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  const person = (id: string) => ({ kind: 'things' as const, ids: [id] }), under = () => sheetUnder(ui())
  ui().set({ mainView: 'map' })
  ui().open(person('anna'))
  ui().set({ sheetSnap: 'half' })
  expect(under()).toBeNull()
  ui().show('photo', null)
  expect([under(), ui().history]).toEqual([{ sheet: person('anna'), snap: 'half' }, []])
  expect(movesOn(stepOf(ui()), nextStep(ui(), -1)!, -1)).toBe('over')
  // somebody on the photo, and one of their photos
  ui().open(person('ben'))
  ui().set({ sheetSnap: 'full' })
  expect(under()?.sheet).toEqual(person('anna'))
  ui().show('other', null)
  expect(under()?.sheet).toEqual(person('anna'))
  ui().goBack()
  ui().goBack()
  expect([ui().openPhoto, ui().history]).toEqual(['photo', []])
  ui().goBack()
  expect([under(), ui().openPhoto, ui().history, ui().sheetSnap]).toEqual([null, '', [person('anna')], 'half'])
  expect(movesOn(stepOf(ui()), nextStep(ui(), 1)!, 1)).toBe('over')
  // opened from a view without anything over it
  ui().navigate({ kind: 'none' })
  ui().show('photo', null)
  expect(under()).toBeNull()
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
})
