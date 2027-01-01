import { describe, expect, it, vi } from 'vitest'
import { sortFacts } from '@/model/factOrder'
import { checkFacts } from '@/model/aiTasks'
import { joinLocal } from '@/model/factLocal'
import { joinReadings, openFacts, toRead } from '@/model/factAi'
import { eventPeople } from '@/model/events'
import { applyReading, askAboutOld, askFacts, createFact, dismissSuggestion, draftOf, factsOf, isOpen, linkWords, liveFacts, moveDraft, newDraft, saveFact, suggestionsOf, type Fact } from '@/model/facts'
import { factSource, readWritten } from '@/model/factText'
import { kinName } from '@/model/kinship'
import { findDates, plainDate, typedDate } from '@/model/factDates'
import { addLink, addProp, displayName, getThing, kindOf, linksBetween, liveThings, removeProp, propsOf, setProp, setVal } from '@/model/ops'
import { createPlace } from '@/model/places'
import type * as Y from 'yjs'
import { numbersOf } from '@/model/factNumbers'
import { sourcesOf } from '@/model/sources'
import { topicFor } from '@/model/topics'
import { coupleCategory, ME, newBook, org, parent, person } from './book'

async function book() {
  const doc = await newBook()
  person(doc, 'Mira Sommer', ME)
  person(doc, 'Anna Berg')
  person(doc, 'Jonas Winter')
  person(doc, 'Ben Klein', 'ben1')
  person(doc, 'Ben Groß', 'ben2')
  org(doc, 'Radwerkstatt Nord')
  return doc
}
type Doc = Awaited<ReturnType<typeof book>>
const add = (doc: Doc, text: string, about?: string[]) => {
  const id = createFact(doc, ME, { text, about })
  return liveFacts(doc).find((f) => f.id === id)!
}
const again = (doc: Doc, f: Fact) => liveFacts(doc).find((x) => x.id === f.id)!
/** "Eltern: vera, uwe", "?" where nobody is sure, nothing after the colon where nobody knows */
const links = (f: Fact) => f.links.map((l) => `${l.words || '-'}: ${l.ids.map((id) => displayName(getThing(f.t.doc!, id))).join(', ')}${l.guess ? ' ?' : ''}`)
const opinions = (doc: Doc, who: string) =>
  liveFacts(doc).filter((f) => f.about.includes(who)).flatMap((f) => f.mentions.filter((m) => m.id && m.words && !f.about.includes(m.id)).map((m) => `${m.stance || f.stance} ${displayName(getThing(doc, m.id))}`))

describe('Fakten lesen ohne AI', () => {
  const sure: [string, string, string[]][] = [
    ['Anna mag Käse, aber hasst Oliven', 'anna', ['like Käse', 'dislike Oliven']],
    ['Marmelade mag Anna gar nicht', 'anna', ['dislike Marmelade']],
    ['Anna trinkt gern Kaffee und mag keinen Tee', 'anna', ['like Kaffee', 'dislike Tee']],
    ['Anna ist allergisch gegen Nüsse', 'anna', ['avoid Nüsse']],
    ['Anna kriegt von Erdbeeren Ausschlag', 'anna', ['avoid Erdbeeren']],
    ['Anna schwärmt von Lissabon', 'anna', ['like Lissabon']],
    ['Anna macht einen Bogen um Clowns', 'anna', ['dislike Clowns']],
    ['Anna geht gern wandern', 'anna', ['like Wandern']],
    ['Ich spiele Klavier', ME, ['can Klavier']],
  ]
  for (const [text, who, expected] of sure)
    it(text, async () => {
      const doc = await book()
      const f = add(doc, text)
      expect(f.about).toEqual([who])
      expect(opinions(doc, who)).toEqual(expected)
    })

  it('nimmt bei gleichen Namen den wahrscheinlichsten und fragt nach', async () => {
    const doc = await book()
    const f = add(doc, 'Ben mag Kuchen')
    expect(f.about).toHaveLength(1)
    expect(isOpen(f)).toBe(true)
    const ben = f.links.find((l) => l.words === 'Ben')!
    saveFact(doc, ME, f, linkWords(draftOf(doc, f), { from: ben.at, to: ben.at + 3 }, ['ben2']))
    expect(opinions(doc, 'ben2')).toEqual(['like Kuchen'])
    expect(opinions(doc, 'ben1')).toEqual([])
    expect(isOpen(again(doc, f))).toBe(false)
  })

  it('beantwortet Fragen und schlägt den Geburtstag vor', async () => {
    const doc = await book()
    add(doc, 'Anna mag Marmelade')
    add(doc, 'Jonas mag keine Marmelade')
    expect(askFacts(doc, 'Wer mag Marmelade?', ME).people).toEqual(['anna'])
    expect(suggestionsOf(doc, add(doc, 'Anna hat am 3. Mai 1990 Geburtstag')).map((s) => s.value)).toEqual(['1990-05-03'])
  })
})

describe('Personen ohne Namen', () => {
  const open: [string, string[]][] = [
    ['Seine Eltern wohnen in Köln', ['Seine: ', 'Eltern: ', 'Köln: ']],
    ['Der Chef mag Kaffee', ['Chef: ', 'Kaffee: Kaffee']],
    ['Annas Nachbarin spielt Klavier', ['Annas: Anna Berg', 'Nachbarin: ', 'Klavier: Klavier']],
    ['Die beste Freundin von Jonas mag Tee', ['Freundin: ', 'Jonas: Jonas Winter', 'Tee: Tee']],
    ['Meine Kollegen mögen Kuchen', ['Kollegen: ', 'Kuchen: Kuchen']],
  ]
  for (const [text, expected] of open)
    it(text, async () => {
      const f = add(await book(), text)
      expect(links(f)).toEqual(expected)
      expect(isOpen(f)).toBe(true)
    })

  it('fragt nicht, wo nur steht, was jemand ist', async () => {
    const doc = await book()
    for (const text of ['Anna arbeitet als Lehrerin in Bonn', 'Jonas ist Arzt', 'Thomas mag Käse', 'Das kann sein, Anna mag Käse']) expect(add(doc, text).links.filter((l) => !l.ids.length || l.guess), text).toEqual([])
  })

  it('kennt Verwandte', async () => {
    const doc = await book()
    person(doc, 'Vera Berg')
    person(doc, 'Uwe Berg')
    parent(doc, { parent: 'vera', child: 'anna' })
    expect(links(add(doc, 'Annas Eltern mögen Wein'))).toEqual(['Annas: Anna Berg', 'Eltern: Vera Berg ?', 'Wein: Wein'])
    parent(doc, { parent: 'uwe', child: 'anna' })
    const f = add(doc, 'Annas Eltern mögen Wein')
    expect(links(f)).toEqual(['Annas: Anna Berg', 'Eltern: Vera Berg, Uwe Berg', 'Wein: Wein'])
    expect([...f.about].sort()).toEqual(['uwe', 'vera'])
    expect(isOpen(f)).toBe(false)
    addLink(doc, ME, 'anna', 'jonas', coupleCategory(doc), 'ab')
    expect(links(add(doc, 'Annas Partner mag Bier'))[1]).toBe('Partner: Jonas Winter')
  })

  it('weiß auf einer Seite, wer mit „sein“ gemeint ist, und danach vermutlich auch', async () => {
    const doc = await book()
    const f = add(doc, 'Seine Lieblingsfarbe ist Blau', ['jonas'])
    expect(links(f)[0]).toBe('Seine: Jonas Winter')
    expect(f.about).toEqual(['jonas'])
    expect(links(add(doc, 'Er mag Käse'))[0]).toBe('Er: Jonas Winter ?')
  })

  it('verbindet Wörter mit mehreren Personen und merkt sich, was keine Verbindung ist', async () => {
    const doc = await book()
    const text = 'Seine Eltern mögen Käse'
    let d = linkWords(newDraft(text), { from: 6, to: 12 }, ['anna', 'jonas'])
    d = linkWords(d, { from: 0, to: 5 }, ['ben1'])
    d = linkWords(d, { from: 19, to: 23 }, [])
    const id = createFact(doc, ME, { draft: d })
    const f = liveFacts(doc).find((x) => x.id === id)!
    expect(links(f)).toEqual(['Seine: Ben Klein', 'Eltern: Anna Berg, Jonas Winter'])
    expect(f.about).toEqual(['anna', 'jonas'])
    // the words move, the rest stays
    const next = `Ich weiß: ${text}`
    saveFact(doc, ME, f, moveDraft(draftOf(doc, f), next, (p) => p + 10))
    expect(links(again(doc, f))).toEqual(['Ich: Mira Sommer', 'Seine: Ben Klein', 'Eltern: Anna Berg, Jonas Winter'])
  })

  it('verbindet einen Satz auch ohne Wörter', async () => {
    const doc = await book()
    const f = add(doc, 'Mal wieder anrufen')
    expect(isOpen(f)).toBe(true)
    saveFact(doc, ME, f, { ...draftOf(doc, f), on: ['anna'] })
    expect(isOpen(again(doc, f))).toBe(false)
    expect(again(doc, f).about).toEqual(['anna'])
  })

  it('fragt bei älteren Fakten einmal nach', async () => {
    const doc = await book()
    const f = add(doc, 'Annas Bruder mag Käse')
    for (const m of f.mentions) if (!m.id) removeProp(doc, ME, f.t, m.propId)
    for (const [id] of propsOf(f.t, 'asks')) removeProp(doc, ME, f.t, id)
    expect(isOpen(again(doc, f))).toBe(false)
    askAboutOld(doc, ME)
    askAboutOld(doc, ME)
    expect(links(again(doc, f))).toEqual(['Annas: Anna Berg', 'Bruder: ', 'Käse: Käse'])
  })
})

describe('Antworten der AI', () => {
  /** What comes of a sentence when a model labels it like that. */
  const labelled = async (doc: Doc, text: string, answer: string) => {
    const f = add(doc, text), [open] = openFacts(doc, ME).filter((o) => o.fact.id === f.id), item = toRead(doc, open)
    const [ai] = checkFacts(`1. ${answer}`, [item], 'x')
    applyReading(doc, ME, f.id, joinReadings(text, open.rules, ai, (id) => ({ anna: 'person', ben1: 'person', jonas: 'person', [ME]: 'person' } as const)[id] ?? 'thing'), 'ai')
    return again(doc, f)
  }
  it('schickt nur Namen mit, die im Satz stehen', async () => {
    const doc = await book()
    add(doc, 'Anna isst lieber Reis als Nudeln')
    const item = toRead(doc, openFacts(doc, ME)[0])
    expect(item.writer).toBe('Mira Sommer')
    expect(item.known.map((k) => k.name).sort()).toEqual(['Anna Berg', 'Nudeln', 'Reis'])
    expect(openFacts(doc, 'anna')).toEqual([])
  })

  it('nimmt Personen von den Regeln und den Rest von den Etiketten', async () => {
    const doc = await book()
    const f = await labelled(doc, 'Ben und Anna essen lieber Reis als Nudeln', '[Ben|person] und [Anna|person] [essen lieber|like] [Reis|thing] als [Nudeln|thing|Nudel]')
    expect(links(f)).toEqual(['Ben: Ben Klein ?', 'Anna: Anna Berg', 'Reis: Reis', 'Nudeln: Nudeln'])
    expect([f.stance, f.about]).toEqual(['like', ['ben1', 'anna']])
  })

  it('fragt nach Personen, die nur die AI erkannt hat', async () => {
    const f = await labelled(await book(), 'Annas liebster Yogalehrer mag Tee', '[Annas|person|1] liebster [Yogalehrer|people] [mag|like] [Tee|thing]')
    expect(links(f)).toEqual(['Annas: Anna Berg', 'Yogalehrer: ', 'Tee: Tee'])
  })

  const said: [string, string, string[]][] = [
    ['Peter ist seit gestern Annas neuer Sohn', '[Peter|person] ist seit [gestern|date|2026-12-25/] [Annas|person|1] neuer [Sohn|child].', ['Neue Person: Peter, Kind von Anna Berg']],
    ['Anna hat jetzt einen Bruder, der heißt Kai Berg', '[Anna|person|1] [hat|has] jetzt einen [Bruder|sibling], der [heißt|does] [Kai Berg|person]', ['Neue Person: Kai Berg, Geschwister von Anna Berg']],
    ['Annas Mutter besucht Jonas', '[Annas|person|1] [Mutter|parent] [besucht|does] [Jonas|person|2]', []],
    ['Jonas schraubt im Velohaus', '[Jonas|person|1] [schraubt|works-at] im [Velohaus|org]', ['Neue Organisation: Velohaus, Jonas Winter: arbeitet bei Velohaus']],
    ['Annas Hund heißt Peter', '[Annas|person|1] [Hund|thing] heißt [Peter|animal]', []],
    ['Anna hat die Nummer 0221 123456', '[Anna|person|1] hat die Nummer [0221 123456|phone]', ['Telefon: 0221 123456']],
  ]
  for (const [text, answer, expected] of said)
    it(text, async () => {
      const doc = await book()
      expect(suggestionsOf(doc, await labelled(doc, text, answer)).map((s) => `${s.label}: ${s.value}`)).toEqual(expected)
    })
})

describe('Vorschläge aus Fakten', () => {
  const now = `${new Date().getFullYear() + 1}`
  const all: [string, string[]][] = [
    ['Anna hat ein Kind namens Peter', ['Neue Person: Peter, Kind von Anna Berg']],
    ['Annas Bruder heißt Kai', ['Neue Person: Kai, Geschwister von Anna Berg']],
    ['Mein Sohn Max mag Käse', ['Neue Person: Max, Kind von Mira Sommer']],
    ['Ich habe eine Schwester namens Eva Sommer', ['Neue Person: Eva Sommer, Geschwister von Mira Sommer']],
    ['Der Sohn von Jonas heißt Tim', ['Neue Person: Tim, Kind von Jonas Winter']],
    ['Anna hat zwei Kinder namens Max und Lea', ['Neue Person: Max, Kind von Anna Berg', 'Neue Person: Lea, Kind von Anna Berg']],
    ['Tim ist der Bruder von Anna', ['Neue Person: Tim, Geschwister von Anna Berg']],
    ['Jonas ist mit Klara verheiratet', ['Neue Person: Klara, zusammen mit Jonas Winter']],
    ['Jonas ist Annas Bruder', ['Verbindung: Jonas Winter: Geschwister von Anna Berg']],
    ['Anna arbeitet bei Velohaus', ['Neue Organisation: Velohaus, Anna Berg: arbeitet bei Velohaus']],
    ['Anna arbeitet bei Radwerkstatt Nord', ['Verbindung: Anna Berg: arbeitet bei Radwerkstatt Nord']],
    ['Anna wohnt in Bonn', ['Neuer Ort: Bonn, Anna Berg: wohnt in Bonn']],
    [`Anna kommt am 3. Mai ${now} zu Besuch`, [`Neuer Termin: Anna kommt zu Besuch, 3. Mai ${now}`]],
    ['Anna hat ein Auto namens Rudi', []],
    ['Annas Bruder ist Arzt', []],
    ['Anna mag Käse seit dem 3. Mai 2020', []],
    ['Anna hat keine Kinder', []],
    ['Annas Mutter mag Käse', []],
  ]
  for (const [text, expected] of all)
    it(text, async () => {
      const doc = await book()
      expect(suggestionsOf(doc, add(doc, text)).map((s) => `${s.label}: ${s.value}`)).toEqual(expected)
    })

  it('legen an, verbinden und nennen den Fakt als Quelle', async () => {
    const doc = await book()
    const f = add(doc, 'Anna hat ein Kind namens Peter'), other = add(doc, 'Annas Sohn Peter mag Käse')
    expect(isOpen(f)).toBe(true)
    suggestionsOf(doc, f)[0].accept(ME)
    const now = again(doc, f), peter = now.links.find((l) => l.words === 'Peter')!.ids[0], t = getThing(doc, peter)!
    expect([displayName(t), isOpen(now), suggestionsOf(doc, now)]).toEqual(['Peter', false, []])
    const [link] = linksBetween(doc, 'anna', peter)
    for (const y of [propsOf(t, 'givenName')[0][1], link.t]) expect(sourcesOf(y).map((s) => s.fact)).toEqual([f.id])
    // on what it says, not on the whole person
    expect(sourcesOf(t)).toEqual([])
    expect(kinName(doc, peter, 'anna')).toBe('Kind')
    // the other one means the same, and does not make a second one
    const [same] = suggestionsOf(doc, again(doc, other))
    expect(`${same.label}: ${same.value}`).toBe('„Peter“ ist: Peter')
    same.accept(ME)
    expect(suggestionsOf(doc, again(doc, other))).toEqual([])
  })

  it('merken sich ein Nein', async () => {
    const doc = await book()
    const f = add(doc, 'Anna hat ein Kind namens Peter')
    dismissSuggestion(doc, ME, suggestionsOf(doc, f)[0])
    expect([suggestionsOf(doc, again(doc, f)), isOpen(again(doc, f)), links(again(doc, f))]).toEqual([[], false, ['Anna: Anna Berg']])
  })

  it('legen einen Termin mit den Personen an', async () => {
    const doc = await book()
    const f = add(doc, `Anna kommt am 3. Mai ${now} zu Besuch`)
    suggestionsOf(doc, f)[0].accept(ME)
    const id = again(doc, f).links.find((l) => !l.words)!.ids[0], e = getThing(doc, id)!
    expect([displayName(e), eventPeople(doc, e, 'guest').map((g) => g.id), sourcesOf(e).map((s) => s.fact)]).toEqual(['Anna kommt zu Besuch', ['anna'], [f.id]])
    expect(suggestionsOf(doc, again(doc, f))).toEqual([])
  })

  it('kommen auch bei Fakten, in denen ein Name früher ein Ding war', async () => {
    const doc = await book()
    const f = add(doc, 'Anna hat ein Kind namens Peter'), peter = f.mentions.find((m) => m.words === 'Peter')!
    setProp(doc, ME, f.t, peter.propId, 'value', topicFor(doc, ME, 'Peter'))
    for (const [id] of propsOf(f.t, 'relation')) removeProp(doc, ME, f.t, id)
    setVal(doc, ME, f.t, 'asks', '1')
    expect(suggestionsOf(doc, again(doc, f))).toEqual([])
    askAboutOld(doc, ME)
    expect(suggestionsOf(doc, again(doc, f))).toHaveLength(1)
  })
})

describe('Das Modell auf dem Gerät', () => {
  const span = (text: string, words: string, kind: 'person' | 'org' | 'place' | 'thing') => ({ kind, from: text.indexOf(words), to: text.indexOf(words) + words.length, sure: 0.9 })
  it('ergänzt, was die Regeln nicht kennen, und ändert sonst nichts', () => {
    const text = 'Annas beste Kletterfreundin zieht mit der Bande nach Bonn'
    const r = joinLocal(
      text,
      { stance: 'does', about: ['anna'], mentions: [{ words: 'Annas', at: 0, id: 'anna' }, { words: 'Bande', at: text.indexOf('Bande'), thing: 'Bande' }, { words: 'Bonn', at: text.indexOf('Bonn'), thing: 'Bonn' }] },
      { spans: [span(text, 'Annas beste Kletterfreundin', 'person'), span(text, 'der Bande', 'person'), span(text, 'Bonn', 'place')], stance: 'like', sure: 0.99 },
      [],
    )
    expect(r.stance).toBe('does')
    expect(r.mentions.map((m) => [m.words, m.id ?? m.thing ?? (m.name ? `Neu: ${m.name}` : '?')])).toEqual([['Annas', 'anna'], ['Kletterfreundin', '?'], ['Bande', '?'], ['Bonn', 'Neu: Bonn']])
  })
})

describe('Fakten und Daten', () => {
  it('merkt sich, wann der Satz geändert wurde, und sortiert danach', async () => {
    vi.useFakeTimers({ now: new Date('2026-05-01T10:00') })
    const doc = await book(), old = add(doc, 'Anna mag Käse')
    vi.setSystemTime(new Date('2026-05-02T10:00'))
    const other = add(doc, 'Jonas mag Tee')
    vi.setSystemTime(new Date('2026-05-03T10:00'))
    applyReading(doc, ME, old.id, { stance: 'like', mentions: [], about: ['anna'] }, 'ai')
    expect(again(doc, old).changed).toBeUndefined()
    saveFact(doc, ME, old, newDraft('Anna mag Käse und Brot'))
    vi.useRealTimers()
    expect(again(doc, old).changed).toEqual({ at: +new Date('2026-05-03T10:00'), by: ME })
    expect(sortFacts(doc, liveFacts(doc), { by: 'changed', desc: true }, ME).map((f) => f.id)).toEqual([old.id, other.id])
  })

  const withDates = async () => {
    const doc = await book()
    addProp(doc, ME, getThing(doc, 'jonas')!, 'date', { label: 'Geburtstag', value: '1995-05-12' })
    addProp(doc, ME, getThing(doc, 'jonas')!, 'date', { label: 'Taufe', value: '1995-08-20' })
    return doc
  }
  const birth = (doc: Doc) => findDates(doc, 'Geburt Jonas')[0].id

  it('speichert auch, was wie eine Frage aussieht', async () => {
    const doc = await withDates()
    expect(add(doc, 'Dann ist Anna in die Gartenstraße 53? umgezogen?').text).toBe('Dann ist Anna in die Gartenstraße 53? umgezogen?')
  })

  it.each([
    ['Anna hat bis zur Geburt von Jonas in Köln gewohnt', '', '1995-05-12'],
    ['Anna hat bis zum Geburtstag von Jonas in Köln gewohnt', '', '1995-05-12'],
    ['Anna wohnt seit Jonas Geburt in Köln', '1995-05-12', ''],
    ['Anna war bei der Taufe von Jonas dabei', '1995-08-20', '1995-08-20'],
    ['Anna backt zum Geburtstag von Jonas einen Kuchen', '', ''],
  ])('%s', async (text, start, end) => {
    const doc = await withDates(), f = add(doc, text)
    expect(f.dates.map((d) => d.who)).toEqual([['jonas']])
    expect([f.start, f.end]).toEqual([start, end])
  })

  it('folgt dem Datum der Person, auch nach dem Bearbeiten', async () => {
    const doc = await withDates(), f = add(doc, 'Anna hat bis zur Geburt von Jonas in Köln gewohnt')
    saveFact(doc, ME, f, draftOf(doc, f))
    const t = getThing(doc, 'jonas')!
    setProp(doc, ME, t, propsOf(t, 'date')[0][0], 'value', '1996-01-02')
    expect(again(doc, f).end).toBe('1996-01-02')
    removeProp(doc, ME, t, propsOf(t, 'date')[0][0])
    expect(again(doc, f)).toMatchObject({ end: '', dates: [] })
  })

  it('schlägt es bei Fakten von früher vor, statt des Dings „Geburt“', async () => {
    const doc = await book(), f = add(doc, 'Anna hat bis zur Geburt von Jonas in Köln gewohnt')
    addProp(doc, ME, getThing(doc, 'jonas')!, 'date', { label: 'Geburtstag', value: '1995-05-12' })
    const s = suggestionsOf(doc, again(doc, f)).find((x) => x.label === '„Geburt“ ist')!
    s.accept(ME)
    expect(again(doc, f).end).toBe('1995-05-12')
    expect(again(doc, f).links.filter((l) => l.words === 'Geburt')).toHaveLength(1)
    expect(suggestionsOf(doc, again(doc, f)).some((x) => x.label === '„Geburt“ ist')).toBe(false)
  })

  it('findet, was am selben Tag war, und nimmt ein Datum von Hand', async () => {
    const doc = await withDates(), f = add(doc, 'Am 12.5.1995 ist Anna umgezogen')
    const s = suggestionsOf(doc, f).find((x) => x.label === 'Am selben Tag')!
    expect(s.value).toBe('Geburt von Jonas Winter')
    s.accept(ME)
    expect(again(doc, f).dates[0].id).toBe(birth(doc))
    const g = add(doc, 'Anna war oft im Garten'), d = draftOf(doc, g)
    saveFact(doc, ME, g, { ...d, on: [plainDate('2001-06', '2001-08')] })
    expect(again(doc, g)).toMatchObject({ start: '2001-06', end: '2001-08', about: ['anna'] })
    expect(typedDate('12.5.1995')?.start).toBe('1995-05-12')
  })
})

describe('Fakten und Orte aus Adressen', () => {
  const lives = async () => {
    const doc = await book()
    addProp(doc, ME, getThing(doc, 'anna')!, 'adr', { label: 'Lived', extra: { street: 'Gartenstraße', houseNumber: '5', locality: 'Köln', country: 'DE' } })
    addProp(doc, ME, getThing(doc, 'jonas')!, 'adr', { value: 'Berlin' })
    addProp(doc, ME, getThing(doc, 'ben1')!, 'adr', { extra: { locality: 'Essen' } })
    return doc
  }
  it.each([
    ['Anna war in Köln', ['adr:locality|DE|Köln']],
    ['Anna besucht Jonas in Berlin', ['adr:locality|DE|Berlin']],
    ['Anna wohnte in der Gartenstraße', ['adr:street|DE|Köln|Gartenstraße']],
    ['Anna wohnte in der Gartenstraße 5 in Köln', ['adr:streetAddress|DE|Köln|Gartenstraße|5', 'adr:locality|DE|Köln']],
    ['Jonas findet Baden-Württemberg schön', ['adr:region|DE|Baden-Württemberg']],
    ['Jonas war in Italien', ['adr:country|IT']],
    ['Jonas war in Essen', ['adr:locality|DE|Essen']],
    ['Jonas mag gutes Essen', []],
  ])('%s', async (text, ids) => {
    const doc = await lives(), f = add(doc, text)
    expect(f.links.flatMap((l) => l.ids).filter((id) => id.startsWith('adr:'))).toEqual(ids)
    expect([isOpen(f), suggestionsOf(doc, f)]).toEqual([false, []])
  })

  // not Berlin: that is a state as well, so it is known without any address
  it('erkennt sie auch in Fakten von früher, ob offen, als Ding oder als leerer Ort', async () => {
    const doc = await book(), open = add(doc, 'Anna wohnt in Bonn'), thing = add(doc, 'Anna mag München'), place = createPlace(doc, ME, { name: 'Bonn' })
    const bare = createFact(doc, ME, { draft: newDraft('Anna war oft dort', [place]) })
    expect([isOpen(open), kindOf(getThing(doc, thing.links[1].ids[0]))]).toEqual([true, 'topic'])
    for (const locality of ['Bonn', 'München']) addProp(doc, ME, getThing(doc, 'jonas')!, 'adr', { extra: { locality } })
    const bonn = 'adr:locality|DE|Bonn'
    expect(again(doc, open).links[1].ids).toEqual([bonn])
    expect(again(doc, thing).links[1].ids).toEqual(['adr:locality|DE|München'])
    expect(factsOf(doc, bonn).map((f) => f.id).sort()).toEqual([open.id, bare].sort())
    // Anna has no address there yet
    const [s] = suggestionsOf(doc, again(doc, open))
    expect(`${s.label}: ${s.value}`).toBe('Adresse: Bonn, Anna Berg')
    s.accept(ME)
    expect(suggestionsOf(doc, again(doc, open))).toEqual([])
  })

  it('legt für einen neuen Wohnort nur die Adresse an', async () => {
    const doc = await book(), f = add(doc, 'Anna wohnt in Bonn')
    suggestionsOf(doc, f)[0].accept(ME)
    expect([liveThings(doc, 'place').length, again(doc, f).links[1].ids, suggestionsOf(doc, again(doc, f))]).toEqual([0, ['adr:locality|DE|Bonn'], []])
  })

  it('bleibt beim Bearbeiten, und ein Haus wird zu seinem Ort, sobald es einer ist', async () => {
    const doc = await lives(), f = add(doc, 'Anna wohnte in der Gartenstraße 5')
    saveFact(doc, ME, f, draftOf(doc, f))
    expect(again(doc, f).links[1].ids).toEqual(['adr:streetAddress|DE|Köln|Gartenstraße|5'])
    const place = createPlace(doc, ME, { parts: { street: 'Gartenstraße', houseNumber: '5', locality: 'Köln', country: 'DE' } })
    expect(again(doc, f).links[1].ids).toEqual([place])
  })
})

describe('Zahlen an Vorschlägen', () => {
  const told = (doc: Y.Doc, f: Fact) => {
    const all = suggestionsOf(doc, f), n = numbersOf(f, all)
    return { words: f.links.flatMap((l) => (n.ofLink(l) ? [`${n.ofLink(l)} ${l.words}`] : [])), rows: all.map((s) => [n.of(s), s.it.name, s.note].filter(Boolean).join(' ')) }
  }
  it('sagen, welche Wörter gemeint sind, und stehen mehrmals, wo es dieselben sind', async () => {
    const doc = await book()
    expect(told(doc, add(doc, 'Anna hat zwei Kinder namens Max und Lea'))).toEqual({
      words: ['1 Max', '2 Lea'],
      rows: ['1 Max Neue Person • Kind von Anna Berg', '2 Lea Neue Person • Kind von Anna Berg'],
    })
    expect(told(doc, add(doc, 'Anna arbeitet bei Velohaus')).rows).toEqual(['1 Velohaus Neue Organisation • Arbeit von Anna Berg'])
    expect(told(doc, add(doc, 'Jonas ist Annas Bruder, sagt Anna'))).toEqual({ words: ['1 Annas', '1 Anna'], rows: ['1 Anna Berg Verbindung • Geschwister von Jonas Winter'] })
    expect(told(doc, add(doc, 'Anna mag Käse')).words).toEqual([])
  })
})

describe('Im Dokument eines Fakts', () => {
  it('wird beim Schreiben gelesen, und jedes Wort findet seine Stelle im Text wieder', async () => {
    const doc = await newBook(), anna = person(doc, 'Anna Berg')
    const f = add(doc, 'Anna Berg mag Oliven'), source = `${factSource(f)} und ihre Eltern auch`
    const { text, reading, place } = readWritten(doc, f, source)
    expect(text).toBe('Anna Berg mag Oliven und ihre Eltern auch')
    const at = text.indexOf('Eltern'), spot = place({ from: at, to: at + 6 })!
    expect(source.slice(spot.from, spot.to)).toBe('Eltern')
    expect(place({ from: 0, to: 9 })).toMatchObject({ from: 0, mention: true })
    expect(reading.mentions.find((m) => m.words === 'Anna Berg')!.id).toBe(anna)
    // nothing of it is kept yet
    expect(again(doc, f).text).toBe('Anna Berg mag Oliven')
  })
})
