import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import * as Y from 'yjs'
import type { Known } from '@/model/searchRules'

/* The app in the languages that came later: labels, dates and the search. The app reads its language once,
 * while it starts, so every one of them gets modules of its own. */

const web = globalThis as { name?: unknown }
const NEW = ['cs-CZ', 'es-ES', 'fr-FR', 'it-IT'] as const
type Locale = (typeof NEW)[number]
/** What `load` reads with the app in this language. */
async function inLanguage<T>(locale: string, load: () => Promise<T>): Promise<T> {
  vi.resetModules()
  web.name = locale
  return load()
}
beforeEach(() => void vi.resetModules())
afterAll(() => {
  delete web.name
  vi.resetModules()
})

describe('names of the app that only exist in English and German', () => {
  it.each(NEW)('%s: are shown in English', (l) =>
    inLanguage(l, async () => {
      const { known } = await import('@/i18n'), { nameOfWord, setTexts, wordText } = await import('@/model/words')
      expect(known('ist verheiratet mit')).toBe('is married to')
      const doc = new Y.Doc()
      const name = setTexts(doc, { 'de-DE': 'segelt mit', 'en-GB': 'sails with' }, 'de-DE')
      expect(wordText(doc, name)).toBe('sails with')
      expect(nameOfWord(doc, 'sails with')).toBe(name)
      // as soon as there is one in the language of the app, that is it
      setTexts(doc, { 'de-DE': 'segelt mit', 'en-GB': 'sails with', [l]: 'x y z' }, 'de-DE')
      expect(wordText(doc, name)).toBe('x y z')
    }))
})

const DATES: Record<Locale, { day: string; first: string; long: string; month: string; short: string; weekday: string; number: string; stretch: string }> = {
  'cs-CZ': { day: '24. 7. 2026', first: '1. května', long: '24. července 2026', month: 'červenec 2026', short: 'červenec 2026', weekday: 'pátek 24. července', number: '24.07.2026', stretch: '3. – 9. května 2026' },
  'es-ES': { day: '24 jul 2026', first: '1 de mayo', long: '24 de julio de 2026', month: 'julio de 2026', short: 'jul 2026', weekday: 'viernes, 24 de julio', number: '24/07/2026', stretch: '3 – 9 de mayo de 2026' },
  'fr-FR': { day: '24 juil. 2026', first: '1er mai', long: '24 juillet 2026', month: 'juillet 2026', short: 'juil. 2026', weekday: 'vendredi 24 juillet', number: '24/07/2026', stretch: '3 – 9 mai 2026' },
  'it-IT': { day: '24 lug 2026', first: '1 maggio', long: '24 luglio 2026', month: 'luglio 2026', short: 'lug 2026', weekday: 'venerdì 24 luglio', number: '24/07/2026', stretch: '3 – 9 maggio 2026' },
}
describe('dates', () => {
  it.each(NEW)('%s: are written the way of the language', (l) =>
    inLanguage(l, async () => {
      const { dateText, dropYear, MONTH_NAMES, monthText, numericDate, weekdayText } = await import('@/i18n/when'), { periodTitle } = await import('@/components/calendarPlace')
      const d = { y: 2026, m: 7, d: 24 }
      expect({
        day: dateText(d), first: dropYear(dateText({ y: 2026, m: 5, d: 1 }, MONTH_NAMES)), long: dateText(d, MONTH_NAMES), month: monthText(2026, 7), short: dateText({ y: 2026, m: 7 }), weekday: weekdayText(new Date(2026, 6, 24)), number: numericDate(d),
        stretch: periodTitle({ span: 'week', from: '2026-05-03', to: '2026-05-09' }),
      }).toEqual(DATES[l])
    }))
})

const PEOPLE = ['anna', 'anna becker', 'ben'], PLACES = ['berlin', 'potsdam', 'stuttgart']
const longest = (all: string[]) => (words: string[]) => {
  for (let n = words.length; n > 0; n--) if (all.includes(words.slice(0, n).join(' '))) return n
  return 0
}
const known: Known = { who: longest(PEOPLE), place: longest(PLACES), label: () => 0, area: () => 0, relations: new Map() }
/** A Sunday. */
const TODAY = new Date(2026, 11, 27, 12)
const reader = async () => {
  const { readSearch } = await import('@/model/searchRules'), { printQuery } = await import('@/model/searchLanguage')
  return (text: string) => {
    const { q } = readSearch(text, known, TODAY)
    return q ? printQuery(q) : ''
  }
}

/** The examples under the search field, and what they look for. */
const EXAMPLES = {
  'search.example-birthday': 'kind:person born:--05',
  'search.example-family': 'family:"Anna"',
  'search.example-name': 'kind:person name:A..G',
  'search.example-size': 'kind:document size:>5MB',
  'search.example-when': 'kind:event date:2024-06..2024-08',
  'search.example-with': 'kind:photo with:"Anna"',
  'search.sign-near-example': 'kind:place near:me<10km',
  'search.sign-or-example': 'kind:photo|video date:2024',
} as const
const SAID: Record<Locale, Record<string, string>> = {
  'cs-CZ': {
    'od 2023': 'date:2023..',
    'minulý týden': 'date:2026-12-14..2026-12-20',
    'minulou středu': 'date:2026-12-23',
    '3. až 9. května': 'date:--05-03..--05-09',
    'fotky v lednu 2024': 'kind:photo date:2024-01',
    'osoby v Berlíně nebo Potsdam': 'kind:person in:"Berlín"|"Potsdam"',
    'fotky s Annou a Benem': 'kind:photo with:"Anna" with:"Ben"',
    'fotky bez Anny': 'kind:photo -Anny',
    'narození před 1990': 'born:..1989',
    'před 3 měsíci': 'date:2026-09',
  },
  'es-ES': {
    'desde 2023': 'date:2023..',
    'la semana pasada': 'date:2026-12-14..2026-12-20',
    'últimos 3 meses': 'date:2026-09-27..2026-12-27',
    'los 3 últimos meses': 'date:2026-09-27..2026-12-27',
    'del 3 al 9 de mayo': 'date:--05-03..--05-09',
    '24 de julio de 2024': 'date:2024-07-24',
    'nacidos antes de 1990': 'born:..1989',
    'hace 3 meses': 'date:2026-09',
    'personas en Berlin o Stuttgart': 'kind:person in:"Berlin"|"Stuttgart"',
    'fotos de Anna y Ben': 'kind:photo about:"Anna" about:"Ben"',
  },
  'fr-FR': {
    'depuis 2023': 'date:2023..',
    'la semaine dernière': 'date:2026-12-14..2026-12-20',
    "l'été 2024": 'date:2024-06..2024-08',
    '3 derniers mois': 'date:2026-09-27..2026-12-27',
    'du 3 au 9 mai': 'date:--05-03..--05-09',
    'le 1er mai 2024': 'date:2024-05-01',
    'nés avant 1990': 'born:..1989',
    'il y a 3 mois': 'date:2026-09',
    'photos d’Anna': 'kind:photo about:"Anna"',
    'personnes à Berlin ou Stuttgart': 'kind:person in:"Berlin"|"Stuttgart"',
  },
  'it-IT': {
    'dal 2023': 'date:2023..',
    'la settimana scorsa': 'date:2026-12-14..2026-12-20',
    "l'anno scorso": 'date:2025',
    'ultimi 3 mesi': 'date:2026-09-27..2026-12-27',
    'dal 3 al 9 maggio': 'date:--05-03..--05-09',
    'nati prima del 1990': 'born:..1989',
    '3 mesi fa': 'date:2026-09',
    'foto di Anna e Ben': 'kind:photo about:"Anna" about:"Ben"',
    'persone a Stuttgart o Potsdam': 'kind:person in:"Stuttgart"|"Potsdam"',
  },
}
/** The same in every language: what the chips say is read as it was meant. */
const FORMAL = ['kind:photo', 'with:"Anna"', 'in:"Berlin"', 'lives:"Berlin"', 'date:2024-05-03', 'date:2024-05', 'date:2024-06..2024-08', 'date:--05', 'date:--05-03', 'date:mon', 'date:wed', 'date:2023..', 'date:2020..2023', 'born:1990', 'died:1990', 'added:2024', 'changed:2024', 'near:"Berlin"<10km', 'age:20..30', 'size:>5MB', 'name:A..G', 'family:"Anna"', 'links:"Anna"', 'made:"Anna"', 'sort:newest', 'sort:changed', '-kind:photo']

const RECIPES: Record<Locale, [string, number[]]> = {
  'cs-CZ': ['Dýňová polévka\n\nDoba: 1 hodina 10 minut\n\nIngredience\n800 g dýně\n2 cibule\n\nPostup\n1. **Osmahnout:** Cibuli smaž 5 minut.\n2. Vař 20 až 25 minut, pak půl hodiny odpočívat.', [300, 1200, 1800]],
  'es-ES': ['Crema de calabaza\n\nDuración: 1 hora 10 minutos\n\nIngredientes\n800 g de calabaza\n2 cebollas\n\nPreparación\n1. **Sofreír:** Sofríe la cebolla 5 minutos.\n2. Cuece de 20 a 25 minutos y deja reposar media hora.', [300, 1200, 1800]],
  'fr-FR': ['Soupe de potiron\n\nDurée : 1 heure 10 minutes\n\nIngrédients\n800 g de potiron\n2 oignons\n\nPréparation\n1. **Revenir :** Fais revenir les oignons 5 minutes.\n2. Laisse cuire 20 à 25 minutes, puis reposer une demi-heure.', [300, 1200, 1800]],
  'it-IT': ['Vellutata di zucca\n\nDurata: 1 ora 10 minuti\n\nIngredienti\n800 g di zucca\n2 cipolle\n\nPreparazione\n1. **Soffriggere:** Soffriggi le cipolle per 5 minuti.\n2. Cuoci da 20 a 25 minuti, poi fai riposare mezz’ora.', [300, 1200, 1800]],
}
describe('recipes', () => {
  it.each(NEW)('%s: are read in the language of the app', async (l) => {
    const { durationsIn, guideIn, guideTime, needsIn } = await import('@/model/guide')
    const g = guideIn(RECIPES[l][0], 'recipe'), steps = g.parts.flatMap((p) => p.steps)
    expect([guideTime(g), needsIn(g).length, steps.length, steps[0].title?.replace(/[\s:]+$/, '')]).toEqual([4200, 2, 2, /\*\*([^:*]+?)\s?:/.exec(RECIPES[l][0])![1]])
    expect(durationsIn(RECIPES[l][0].split('\n').slice(-2).join('\n')).map((d) => d.seconds)).toEqual(RECIPES[l][1])
  })
})

describe('the search', () => {
  it.each(NEW)('%s: reads the examples of the app', (l) =>
    inLanguage(l, async () => {
      const read = await reader(), { tr } = await import('@/i18n')
      expect(Object.fromEntries(Object.keys(EXAMPLES).map((k) => [k, read(tr(k as keyof typeof EXAMPLES))]))).toEqual(EXAMPLES)
    }))
  it.each(NEW)('%s: reads whole sentences', (l) =>
    inLanguage(l, async () => {
      const read = await reader()
      expect(Object.fromEntries(Object.keys(SAID[l]).map((x) => [x, read(x)]))).toEqual(SAID[l])
    }))
  it.each(NEW)('%s: still understands English and German', (l) =>
    inLanguage(l, async () => {
      const read = await reader()
      expect(['photos with Anna 2024', 'Fotos mit Anna 2024', 'last week', 'letzte Woche'].map(read)).toEqual(['kind:photo with:"Anna" date:2024', 'kind:photo with:"Anna" date:2024', 'date:2026-12-14..2026-12-20', 'date:2026-12-14..2026-12-20'])
    }))
  it.each(NEW)('%s: reads its own chips again', (l) =>
    inLanguage(l, async () => {
      const read = await reader(), { describe: say } = await import('@/model/searchSays')
      expect(Object.fromEntries(FORMAL.map((f) => [f, `${say(undefined, f)} → ${read(say(undefined, f))}`]))).toEqual(Object.fromEntries(FORMAL.map((f) => [f, `${say(undefined, f)} → ${f}`])))
    }))
})
