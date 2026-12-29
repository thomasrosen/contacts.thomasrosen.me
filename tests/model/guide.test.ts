import { describe, expect, it } from 'vitest'
import { durationsIn, guideIn, guideKind, guideTime, mediaInGuide, sourcesInGuide, withKind } from '@/model/guide'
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
  it('sagt oben, dass es eins ist', () => {
    expect(guideKind(CAKE)).toBe('recipe')
    expect(guideKind('---\ntype: "instructions"\n---')).toBe('howto')
    for (const none of ['', 'Art: Rezept', '---\nArt: Brief\n---\nHallo', '---\n\nText\n\n---\n']) expect(guideKind(none)).toBeUndefined()
  })
  it('hat Angaben, Zutaten und Schritte mit ihren Bildern', () => {
    const g = guideIn(CAKE)!
    expect(g.details.map((d) => d.label)).toEqual(['Portionen', 'Vorbereitung', 'Backen'])
    expect(sourcesInGuide(g).map((m) => m.ids[0])).toEqual(['f1', 'f2'])
    expect([g.cover, g.intro]).toEqual(['cover', [{ t: 'text', text: 'Von Oma.' }]])
    expect(g.needs.map((p) => p.title)).toEqual(['Zutaten', 'Für den Guss'])
    expect(g.parts.map((p) => p.title)).toEqual(['Zubereitung', 'Tipps'])
    expect(g.parts[0].steps).toEqual([
      { n: 1, title: 'Teig kneten', blocks: [{ t: 'text', text: '10 Minuten kneten.\nDann ruhen lassen.' }, { t: 'media', ids: ['a'], words: 'So sieht er aus' }] },
      { n: 2, blocks: [{ t: 'text', text: 'Backen.' }, { t: 'media', ids: ['b'] }] },
      { n: 3, title: 'Abkühlen', blocks: [{ t: 'text', text: 'Etwa 1 Stunde.' }, { t: 'media', ids: ['c'] }] },
    ])
    expect(g.parts[0].after).toEqual([{ t: 'text', text: 'Schmeckt auch kalt.' }])
    expect(mediaInGuide(g)).toEqual(['cover', 'a', 'b', 'c'])
    expect(guideTime(g)).toBe(80 * 60)
  })
  it('geht auch ohne Überschriften, und mit Schritten als Überschriften', () => {
    const g = guideIn('---\nArt: Rezept\n---\n# Toast\n- Brot\n- Käse\n\n1. Rösten\n1. Essen')!
    expect([g.title, g.needs.length, g.parts[0].steps.map((s) => s.n)]).toEqual(['Toast', 1, [1, 2]])
    const h = guideIn('---\nArt: Anleitung\n---\n## Material\n- Dübel\n## Aufbau\n### Schritt 1: Bohren\nLangsam.\n\n- gerade halten\n### Schritt 2: Schrauben\n!@{x}')!
    expect(h.needs.map((p) => p.title)).toEqual(['Material'])
    expect(h.parts.flatMap((p) => p.steps).map((s) => [s.n, s.title, s.blocks.length])).toEqual([[1, 'Bohren', 2], [2, 'Schrauben', 1]])
    // nur Zutaten, noch keine Schritte
    const i = guideIn('---\nArt: Rezept\n---\n## Zutaten\n- Ei\n## Text\nHallo')!
    expect([i.needs.map((p) => p.title), i.parts.map((p) => p.title)]).toEqual([['Zutaten'], ['Text']])
  })
  it('kann aus jedem Text werden und wieder einer', () => {
    const text = 'Nudeln kochen.', is = withKind(text, 'recipe')
    expect(is).toBe('---\nArt: Rezept\n---\n\nNudeln kochen.')
    expect(guideKind(withKind(is, 'howto', true))).toBe('howto')
    expect(withKind(is, null)).toBe(text)
    expect(withKind('---\ntags: a\nArt: Rezept\n---\nX', null)).toBe('---\ntags: a\n---\nX')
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
