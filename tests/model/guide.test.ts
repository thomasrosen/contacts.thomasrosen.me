import { describe, expect, it } from 'vitest'
import { durationsIn, findInGuide, guideIn, guideKind, guideTime, mediaInGuide, namesOfNeed, needsIn, needsOf, sourcesInGuide, topOf } from '@/model/guide'
import { mentionsIn, withoutMarks } from '@/model/writtenText'

const CAKE = `---
Art: Rezept
Portionen: 4
Vorbereitung: 20 Minuten
Backen: 1 Stunde
Quelle: @{f1}, @{f2}
---

Von Oma.

!@{cover}

## Zutaten

- 500 g Mehl

### Für den Guss

- Zucker

## Zubereitung

1. **Teig kneten:** 10 Minuten kneten.
   Dann ruhen lassen.

   !@{a|So sieht er aus}
2. Backen.

!@{b}

3. **Abkühlen**
   Etwa 1 Stunde.

!@{c}

Schmeckt auch kalt.

## Tipps

- Mit Sahne
`

describe('Ein Rezept', () => {
  it('von woanders sagt oben, was es ist', () => {
    expect(guideKind(CAKE)).toBe('recipe')
    expect(guideKind('---\ntype: "instructions"\n---')).toBe('howto')
    for (const none of ['', 'Art: Rezept', '---\nArt: Brief\n---\nHallo', '---\n\nText\n\n---\n']) expect(guideKind(none)).toBeUndefined()
  })
  it('hat Angaben, Zutaten und Schritte mit ihren Bildern', () => {
    const g = guideIn(CAKE, 'recipe')!
    expect(g.details.map((d) => d.label)).toEqual(['Portionen', 'Vorbereitung', 'Backen'])
    expect(sourcesInGuide(g).map((m) => m.ids[0])).toEqual(['f1', 'f2'])
    expect([g.cover, g.intro]).toEqual(['cover', [{ t: 'details', details: g.details }, { t: 'text', text: 'Von Oma.' }, { t: 'media', ids: ['cover'] }]])
    expect(g.needs.map((p) => p.title)).toEqual(['Zutaten', 'Für den Guss'])
    expect(g.parts.map((p) => p.title)).toEqual(['Zubereitung', 'Tipps'])
    expect(g.parts[0].steps).toEqual([
      { n: 1, title: 'Teig kneten', blocks: [{ t: 'text', text: '10 Minuten kneten.\nDann ruhen lassen.' }, { t: 'media', ids: ['a'], words: 'So sieht er aus' }] },
      { n: 2, blocks: [{ t: 'text', text: 'Backen.' }, { t: 'media', ids: ['b'] }] },
      { n: 3, title: 'Abkühlen', blocks: [{ t: 'text', text: 'Etwa 1 Stunde.' }, { t: 'media', ids: ['c'] }, { t: 'text', text: 'Schmeckt auch kalt.' }] },
    ])
    expect(mediaInGuide(g)).toEqual(['cover', 'a', 'b', 'c'])
    expect(guideTime(g)).toBe(80 * 60)
  })
  it('geht auch ohne Überschriften, und mit Schritten als Überschriften', () => {
    const g = guideIn('# Toast\n- Brot\n- Käse\n\n1. Rösten\n1. Essen', 'recipe')!
    expect([g.title, g.needs.length, g.parts[0].steps.map((s) => s.n)]).toEqual(['Toast', 1, [1, 2]])
    const h = guideIn('## Material\n- Dübel\n## Aufbau\n### Schritt 1: Bohren\nLangsam.\n\n- gerade halten\n### Schritt 2: Schrauben\n!@{x}', 'howto')!
    expect(h.needs.map((p) => p.title)).toEqual(['Material'])
    expect(h.parts.flatMap((p) => p.steps).map((s) => [s.n, s.title, s.blocks.length])).toEqual([[1, 'Bohren', 2], [2, 'Schrauben', 1]])
    // nur Zutaten, noch keine Schritte
    const i = guideIn('## Zutaten\n- Ei\n## Text\nHallo', 'recipe')!
    expect([i.needs.map((p) => p.title), i.parts.map((p) => p.title)]).toEqual([['Zutaten'], ['Text']])
  })
  it('hat Angaben und Quelle auch einfach im Text', () => {
    const g = guideIn('# Brot\n\n**Portionen:** 2\nBacken: 1 Stunde\nRuhe:\n\nWichtig: Der Teig darf auf keinen Fall zu lange ruhen, sonst fällt er im Ofen zusammen.\n\n## Zutaten\n\nFür den Teig:\n\n- Mehl\n\n## Zubereitung\n\n1. Backen.\n\nQuelle: @{f1}\n', 'recipe')
    expect(g.details).toEqual([{ label: 'Portionen', value: '2' }, { label: 'Backen', value: '1 Stunde' }])
    expect([g.source, g.intro.length, g.needs[0].before.length, g.parts[0].steps[0].blocks]).toEqual(['@{f1}', 2, 2, [{ t: 'text', text: 'Backen.' }]])
  })
  it('hat Zutaten auch ohne Überschrift und eine Zubereitung ohne Nummern', () => {
    const g = guideIn('# Ecken\n\nVon Mira.\n\n**Teig:**\n\n- Mehl\n\n**Belag:**\n\n- Nüsse\n\n## Zubereitung\n\nBacken.\n\nKühlen.', 'recipe')
    expect([g.intro.length, g.needs[0].before.map((b) => b.t), g.parts.map((p) => [p.title, p.before.length])]).toEqual([1, ['text', 'list', 'text', 'list'], [['Zubereitung', 2]]])
  })
  it('ordnet so, wie es beim Schreiben aussieht', () => {
    const g = guideIn('# Test\n\nHallo\nWelt\n\nPortionen: 4\nBacken: 20 Minuten\noder länger\nRuhe:\n\n## Zutaten\n\n- Ei\n- Mehl\nZeile\nnoch eine\n\nWort\n- Salz\n\n## Zubereitung\n\n1. Rühren\n\nLange.\n\n2. Backen\n\nKurz.\n', 'recipe')
    // Angaben bleiben an ihrer Stelle, auch mit Wörtern dazwischen
    expect(g.intro).toEqual([{ t: 'text', text: 'Hallo\nWelt' }, { t: 'details', details: g.details }, { t: 'text', text: 'oder länger\nRuhe:' }])
    expect(guideTime(g)).toBe(20 * 60)
    // was ganz links steht, gehört nicht zum Punkt darüber
    expect(g.needs[0].before.map((b) => (b.t === 'list' ? b.items.length : b.t === 'text' && b.text))).toEqual([2, 'Zeile\nnoch eine', 'Wort', 1])
    // alles bis zur nächsten Zahl gehört zum Schritt, auch beim letzten
    expect(g.parts[0].steps.map((s) => s.blocks.length)).toEqual([2, 2])
  })
  it('braucht keine Zeichen', () => {
    const g = guideIn('Pfannkuchen\n\nZutaten für 2:\n250 g Mehl\n3 Eier\nSalz\n\nZubereitung\nAlles verrühren.\n\nTipps:\nMit Zimt.', 'recipe')
    expect([g.title, g.loose, g.needs.map((p) => [p.title, needsIn(g).map((n) => n.names[0])]), g.parts.map((p) => [p.title, p.before])]).toEqual(['Pfannkuchen', true, [['Zutaten für 2', ['Mehl', 'Eier', 'Salz']]], [['Zubereitung', [{ t: 'text', text: 'Alles verrühren.' }]], ['Tipps', [{ t: 'text', text: 'Mit Zimt.' }]]]])
    expect(guideIn('Ein Satz ist kein Titel.\n\nZutaten sind Wörter in einem Satz.', 'recipe')).toEqual({ kind: 'recipe', details: [], intro: [expect.anything(), expect.anything()], needs: [], parts: [] })
  })
  it('kommt mit einem Text ohne alles zurecht', () => {
    expect(guideIn('', 'recipe')).toEqual({ kind: 'recipe', details: [], intro: [], needs: [], parts: [] })
    expect(guideIn('---\nHallo du\n---\nText', 'recipe').parts[0].title).toBe('Hallo du')
  })
})

const SOUP = '!@{pic}\n\n# Suppe\n\nWärmt an @{ada|kalten} Abenden.\n\nPortionen: 4\nDauer: 40 Minuten\n\nVon Oma.\n\n## Zutaten\n\n- 1 Kürbis\n- 2 Zwiebeln\n\n### Zum Bestreuen\n\n- Kerne\n\n## Zubereitung\n\n### Schneiden\n\nKürbis und Zwiebeln würfeln.\n\n!@{a|So klein}\n\n### Kochen\n\nDen Kürbis 20 Minuten kochen.\n\n#### Mit Deckel\n\nSonst spritzt es.\n\n## Anrichten\n\n### Servieren\n\nKerne darüber.\n\n## Tipps\n\n### Aufbewahren\n\nHält drei Tage.\n'
describe('Schritte als Überschriften', () => {
  const g = guideIn(SOUP, 'recipe')
  it('stehen auf der dritten Ebene und zählen durch', () => {
    expect(g.parts.map((p) => [p.title, p.steps.map((s) => `${s.n} ${s.title}`)])).toEqual([['Zubereitung', ['1 Schneiden', '2 Kochen']], ['Anrichten', ['3 Servieren']], ['Tipps', []], ['Aufbewahren', []]])
    expect(g.parts[0].steps[0].blocks).toEqual([{ t: 'text', text: 'Kürbis und Zwiebeln würfeln.' }, { t: 'media', ids: ['a'], words: 'So klein' }])
    expect(g.parts[0].steps[1].blocks[1]).toEqual({ t: 'text', text: '**Mit Deckel**' })
    // unter den Zutaten sind sie keine
    expect(g.needs.map((p) => p.title)).toEqual(['Zutaten', 'Zum Bestreuen'])
  })
  it('sind keine, wenn Nummern darunter stehen', () => {
    const h = guideIn('## Zubereitung\n### Teig\n1. Rühren\n2. Ruhen\n### Backen\nEine Stunde.\n### Guss\n1. Mischen', 'recipe')
    expect(h.parts.map((p) => [p.title, p.steps.map((s) => s.n)])).toEqual([['Zubereitung', []], ['Teig', [1, 2]], [undefined, [3]], ['Guss', [4]]])
  })
  it('haben ein Titelbild und eine Beschreibung darüber', () => {
    expect([g.title, g.cover]).toEqual(['Suppe', 'pic'])
    expect(topOf(g)).toEqual({ about: 'Wärmt an @{ada|kalten} Abenden.', portions: '4', details: [], rest: [{ t: 'text', text: 'Von Oma.' }] })
  })
  it('zeigen Tabellen, auch als Zutaten', () => {
    const h = guideIn('## Zutaten\n\n| Menge | Zutat |\n| --- | :-- |\n| 500 g | @{m|Mehl} |\n| 2 | Eier |\n\n## Zubereitung\n\n### Rühren\n\nMehl und Eier.', 'recipe')
    expect(h.needs[0].before).toEqual([{ t: 'table', head: ['Menge', 'Zutat'], rows: [['500 g', '@{m|Mehl}'], ['2', 'Eier']] }])
    expect(needsOf(h.parts[0].steps[0], needsIn(h)).length).toBe(2)
  })
  it('findet die Suche nach Nummer, Zutat und Wort', () => {
    const at = (q: string) => findInGuide(g, q).map((f) => f.place)
    expect([at('Schritt 3'), at('2'), at('schritt 9'), at('Schritte')]).toEqual([['step 3'], ['step 2'], [], ['step 1', 'step 2', 'step 3']])
    // eine Zutat: wo sie steht und jeder Schritt, der sie braucht
    expect([at('Kürbis'), at('kern'), at('Zwieb')]).toEqual([['needs 0', 'step 1', 'step 2'], ['needs 1', 'step 3'], ['needs 0', 'step 1']])
    expect(findInGuide(g, 'spritzt')).toMatchObject([{ place: 'step 2', text: expect.stringContaining('Sonst spritzt es.') }])
    expect([at('drei Tage'), at('xyz'), at('')]).toEqual([['part 3'], [], []])
  })
})

describe('Was ein Schritt braucht', () => {
  it('heißt so, wie es in der Liste steht, ohne Menge und Beiwerk', () => {
    const names = (s: string) => namesOfNeed(s).join('+')
    expect(['500 g Mehl', '1 Hokkaido-Kürbis (etwa 1 kg)', '2 große Zwiebeln, fein gehackt', 'Salz und Pfeffer', '1 Prise Salz', '½ TL Zimt', '25–30 Stück Datteln', 'etwas Öl zum Braten', '1 Pck. Backpulver', 'Mehl Type 405', '2 EL Crème fraîche', 'nach Belieben', '130 g Zucker, 1 Pck. Vanillezucker'].map(names)).toEqual(['Mehl', 'Hokkaido-Kürbis', 'Zwiebeln', 'Salz+Pfeffer', 'Salz', 'Zimt', 'Datteln', 'Öl', 'Backpulver', 'Mehl', 'Crème fraîche', '', 'Zucker+Vanillezucker'])
    expect(['2 cups of flour', '200 ml coconut milk', 'salt and pepper', '1 large onion, chopped'].map(names)).toEqual(['flour', 'coconut milk', 'salt+pepper', 'onion'])
  })
  it('sind die Zutaten, die er nennt', () => {
    const g = guideIn('## Zutaten\n- 1 Kürbis\n- 2 Zwiebeln\n- 800 ml Gemüsebrühe\n- 200 ml Kokosmilch\n- Salz und Pfeffer\n### Oben drauf\n- 50 g Kürbiskerne\n- 1 EL @{oil|Kürbiskernöl}\n## Zubereitung\n1. Den Kürbis schälen, die Zwiebel würfeln.\n2. Brühe angießen und mit Salz würzen.\n3. **Fertig:** Kerne rösten und mit dem Öl darübergeben.\n4. Essen.', 'recipe'), all = needsIn(g)
    expect(g.parts[0].steps.map((s) => needsOf(s, all).map((n) => n.names[0]))).toEqual([['Kürbis', 'Zwiebeln'], ['Gemüsebrühe', 'Salz'], ['Kürbiskerne', 'Kürbiskernöl'], []])
    expect([all[1].short, all[4].short, all[6].short]).toEqual(['Zwiebeln', 'Salz, Pfeffer', '@{oil|Kürbiskernöl}'])
  })
})

describe('Eine Dauer', () => {
  const of = (s: string) => durationsIn(s).map((d) => [s.slice(d.from, d.to), d.seconds, ...(d.most ? [d.most] : [])])
  it('wird in vielen Schreibweisen erkannt', () => {
    expect(of('20 Minuten kochen, 30 Sek. rühren')).toEqual([['20 Minuten', 1200], ['30 Sek.', 30]])
    expect(of('1 Stunde und 30 Minuten')).toEqual([['1 Stunde und 30 Minuten', 5400]])
    expect(of('1,5 Std. oder 1½ h')).toEqual([['1,5 Std.', 5400], ['1½ h', 5400]])
    expect(of('10–15 Min.')).toEqual([['10–15 Min.', 600, 900]])
    expect(of('10 bis 15 Minuten')).toEqual([['10 bis 15 Minuten', 600, 900]])
    expect(of('eine halbe Stunde, eine Minute, 1:30 Stunden')).toEqual([['eine halbe Stunde', 1800], ['eine Minute', 60], ['1:30 Stunden', 5400]])
    expect(of('Bake for 5 to 7 minutes, rest half an hour')).toEqual([['5 to 7 minutes', 300, 420], ['half an hour', 1800]])
  })
  it('ist keine Uhrzeit, keine Zeitmarke und keine Menge', () => {
    for (const s of ['um 8 Uhr', 'um 18:30', '- 1:12 **Anna:** Hallo', '200 g', '3 Tage haltbar', 'alle Minuten', '2 Stück', 'Minute']) expect(of(s)).toEqual([])
  })
})

describe('Eine Datei im Text', () => {
  it('wird gezeigt, wenn ein ! davor steht', () => {
    const text = 'Danke!@{a} und !@{b|Bild}\n!@{c}'
    expect(mentionsIn(text).map((m) => [m.ids[0], !!m.shown, text.slice(m.from, m.to), text.slice(m.start, m.end)])).toEqual([['a', false, '@{a}', ''], ['b', true, '!@{b|Bild}', 'Bild'], ['c', true, '!@{c}', '']])
    expect(withoutMarks('x !@{b|Bild}')).toBe('x Bild')
  })
})
